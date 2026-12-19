/**
 * Deterministic cost engine for the Meterline LLM Cost Optimizer.
 *
 * NO LLM calls here — cost calculation and recommendations are pure code
 * (assignment requirement). The LLM is only used for intake parsing.
 *
 * ── Lever order (and why) ─────────────────────────────────────────────────
 * Levers are applied in a fixed order, each measured against the cumulative
 * state after the previous lever. A lever's contribution is therefore
 *   cost(state before lever) − cost(state after lever)
 * which makes double-counting impossible by construction:
 *
 *   1. Downgrade  — move to the cheapest model whose quality tier still meets
 *                   the user's requirement. Applied first because every later
 *                   lever is priced on the *recommended* model, so caching
 *                   savings are never claimed on a model we replaced.
 *   2. Caching    — price the repeated prefix at the recommended model's real
 *                   cached-input rate. Cache-write surcharges are ignored
 *                   (conservative for short-lived workloads; documented).
 *   3. Batch      — 50% off the user-declared batchable share of traffic,
 *                   applied on top of caching (batch discounts the remaining
 *                   per-request cost, so the two compose without overlap).
 *   4. Routing    — route EASY_SHARE of requests to the cheapest open-weight
 *                   model; the rest stay on the current model. Applied after
 *                   downgrade so we never route traffic to a model we already
 *                   replaced (contribution is 0 in that case).
 *   5. Committed  — Meterline's flat 20% off the final optimized cost.
 *                   Applied last so the discount is never compounded with
 *                   lever savings on the same dollars twice.
 *
 * Assumptions (documented in BUILD_LOG.md / MODEL_TIERS.md):
 *   - EASY_SHARE = 0.7: industry routing gateways typically report 60–80% of
 *     production traffic is "easy" (short, templated, low-reasoning) requests.
 *   - Cache-write surcharges (Anthropic 1.25x/2x, OpenAI 1.25x/2.5x) are not
 *     modeled; only cache-read savings are counted.
 *   - DeepSeek prices are off-peak; peak hours (2x) are noted, not scheduled.
 */

import {
  BATCH_DISCOUNT,
  METERLINE_DISCOUNT,
  MODELS,
  getModel,
  type ModelPricing,
  type ModelTier,
} from "@/lib/pricing/models";

/** Share of traffic assumed to be "easy" enough to route to a small model. */
export const EASY_SHARE = 0.7;

/** Quality-tier ordering: higher rank = higher quality. */
const TIER_RANK: Record<ModelTier, number> = {
  frontier: 3,
  mid: 2,
  budget: 1,
  "open-weight": 0,
};

/** One workload line as entered by the user (or extracted by the AI intake). */
export interface WorkloadLineInput {
  /** Id of the model the user is currently paying for. */
  modelId: string;
  /** Minimum quality tier the user requires for this workload. */
  requiredTier: ModelTier;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  /** Tokens of repeated prefix per request that could be cached (0 = none). */
  repeatedPrefixTokens: number;
  /** Share of traffic (0..1) that can tolerate batch latency. */
  batchableShare: number;
}

export type LeverName =
  | "downgrade"
  | "caching"
  | "batch"
  | "routing"
  | "committed-capacity";

export interface LeverContribution {
  lever: LeverName;
  /** Monthly USD saved by this lever, measured against the previous state. */
  monthlySavings: number;
  /** Human-readable explanation shown in the UI. */
  detail: string;
}

export interface LineResult {
  input: WorkloadLineInput;
  currentModel: ModelPricing;
  /** Model recommended after the downgrade lever (=== current if none). */
  recommendedModel: ModelPricing;
  baselineMonthlyCost: number;
  optimizedMonthlyCost: number;
  totalMonthlySavings: number;
  annualSavings: number;
  /** Ordered lever contributions; they sum to totalMonthlySavings exactly. */
  leverContributions: LeverContribution[];
}

export interface EngineResult {
  lines: LineResult[];
  totalBaselineMonthly: number;
  totalOptimizedMonthly: number;
  totalMonthlySavings: number;
  totalAnnualSavings: number;
  /** The committed-capacity lever's share of total savings. */
  meterlineDiscountMonthly: number;
}

/** Effective per-1M prices for a model given the average prompt size. */
function effectivePrices(
  model: ModelPricing,
  avgInputTokens: number,
): { input: number; output: number } {
  const lc = model.longContext;
  if (lc && avgInputTokens > lc.aboveInputTokens) {
    return { input: lc.inputPrice, output: lc.outputPrice };
  }
  return { input: model.inputPrice, output: model.outputPrice };
}

interface CostOptions {
  /** Tokens of the repeated prefix billed at the cached rate. */
  cachedPrefixTokens?: number;
  /** Share of traffic (0..1) eligible for the batch discount. */
  batchableShare?: number;
}

/** Monthly cost of one workload line on a given model, with optional levers. */
function monthlyCost(
  model: ModelPricing,
  line: WorkloadLineInput,
  opts: CostOptions = {},
): number {
  const { input, output } = effectivePrices(model, line.avgInputTokens);
  const cached = Math.min(opts.cachedPrefixTokens ?? 0, line.avgInputTokens);
  const freshInput = line.avgInputTokens - cached;
  const cachedRate = model.cachedInputPrice ?? input;

  let perRequest =
    (freshInput * input + cached * cachedRate + line.avgOutputTokens * output) /
    1_000_000;

  const share = opts.batchableShare ?? 0;
  if (share > 0) {
    perRequest *= 1 - share * (1 - BATCH_DISCOUNT);
  }

  return perRequest * line.requestsPerMonth;
}

/** Cheapest model whose tier rank is >= the required tier's rank. */
function cheapestModelMeeting(
  requiredTier: ModelTier,
  line: WorkloadLineInput,
): ModelPricing | null {
  const minRank = TIER_RANK[requiredTier];
  let best: ModelPricing | null = null;
  let bestCost = Infinity;
  for (const model of MODELS) {
    if (TIER_RANK[model.tier] < minRank) continue;
    const cost = monthlyCost(model, line);
    if (cost < bestCost) {
      bestCost = cost;
      best = model;
    }
  }
  return best;
}

/** Cheapest open-weight model (routing target). */
function cheapestOpenWeight(line: WorkloadLineInput): ModelPricing | null {
  let best: ModelPricing | null = null;
  let bestCost = Infinity;
  for (const model of MODELS) {
    if (model.tier !== "open-weight") continue;
    const cost = monthlyCost(model, line);
    if (cost < bestCost) {
      bestCost = cost;
      best = model;
    }
  }
  return best;
}

/**
 * Run the full optimization for a set of workload lines. Pure function:
 * same input always produces the same output, no side effects, no network.
 */
export function optimizeWorkload(lines: readonly WorkloadLineInput[]): EngineResult {
  const lineResults = lines.map((line) => optimizeLine(line));

  const totalBaselineMonthly = sum(lineResults, (r) => r.baselineMonthlyCost);
  const totalOptimizedMonthly = sum(lineResults, (r) => r.optimizedMonthlyCost);
  const meterlineDiscountMonthly = sum(
    lineResults,
    (r) =>
      r.leverContributions.find((c) => c.lever === "committed-capacity")
        ?.monthlySavings ?? 0,
  );

  return {
    lines: lineResults,
    totalBaselineMonthly,
    totalOptimizedMonthly,
    totalMonthlySavings: totalBaselineMonthly - totalOptimizedMonthly,
    totalAnnualSavings: (totalBaselineMonthly - totalOptimizedMonthly) * 12,
    meterlineDiscountMonthly,
  };
}

function optimizeLine(line: WorkloadLineInput): LineResult {
  const currentModel = getModel(line.modelId);
  validateLine(line);

  // ── State 0: baseline ────────────────────────────────────────────────────
  let stateCost = monthlyCost(currentModel, line);
  const baselineCost = stateCost;
  const contributions: LeverContribution[] = [];

  // ── Lever 1: downgrade ───────────────────────────────────────────────────
  let recommended = currentModel;
  const cheaper = cheapestModelMeeting(line.requiredTier, line);
  if (cheaper && cheaper.id !== currentModel.id) {
    const cheaperCost = monthlyCost(cheaper, line);
    if (cheaperCost < stateCost) {
      recommended = cheaper;
      contributions.push({
        lever: "downgrade",
        monthlySavings: stateCost - cheaperCost,
        detail: `Move from ${currentModel.name} to ${cheaper.name} (${cheaper.tier} tier, meets your ${line.requiredTier} requirement).`,
      });
      stateCost = cheaperCost;
    }
  }

  // ── Lever 2: caching (on the recommended model) ──────────────────────────
  if (
    recommended.caching !== "none" &&
    recommended.cachedInputPrice !== null &&
    line.repeatedPrefixTokens > 0
  ) {
    const cachedCost = monthlyCost(recommended, line, {
      cachedPrefixTokens: line.repeatedPrefixTokens,
    });
    if (cachedCost < stateCost) {
      contributions.push({
        lever: "caching",
        monthlySavings: stateCost - cachedCost,
        detail: `Cache ${line.repeatedPrefixTokens.toLocaleString()} repeated input tokens per request at ${recommended.name}'s cached rate ($${recommended.cachedInputPrice}/1M).`,
      });
      stateCost = cachedCost;
    }
  }

  // ── Lever 3: batch ───────────────────────────────────────────────────────
  if (line.batchableShare > 0) {
    const batchedCost = monthlyCost(recommended, line, {
      cachedPrefixTokens: line.repeatedPrefixTokens,
      batchableShare: line.batchableShare,
    });
    if (batchedCost < stateCost) {
      contributions.push({
        lever: "batch",
        monthlySavings: stateCost - batchedCost,
        detail: `Run ${(line.batchableShare * 100).toFixed(0)}% of traffic through batch APIs at ${Math.round((1 - BATCH_DISCOUNT) * 100)}% off.`,
      });
      stateCost = batchedCost;
    }
  }

  // ── Lever 4: routing ─────────────────────────────────────────────────────
  const routeTarget = cheapestOpenWeight(line);
  if (routeTarget && routeTarget.id !== recommended.id) {
    // Easy share goes to the small model; the rest stays on `recommended`.
    const routedCost =
      EASY_SHARE * monthlyCost(routeTarget, line) +
      (1 - EASY_SHARE) * stateCost;
    if (routedCost < stateCost) {
      contributions.push({
        lever: "routing",
        monthlySavings: stateCost - routedCost,
        detail: `Route ${Math.round(EASY_SHARE * 100)}% of easy requests to ${routeTarget.name}; the rest stay on ${recommended.name}. (Assumed split: 70/30 — most production traffic is short, templated requests.)`,
      });
      stateCost = routedCost;
    }
  }

  // ── Lever 5: committed capacity (flat 20% off the optimized cost) ────────
  const committedSavings = stateCost * METERLINE_DISCOUNT;
  if (committedSavings > 0) {
    contributions.push({
      lever: "committed-capacity",
      monthlySavings: committedSavings,
      detail: `Meterline committed-use capacity: flat ${Math.round(METERLINE_DISCOUNT * 100)}% off list price on the optimized workload.`,
    });
    stateCost -= committedSavings;
  }

  const totalMonthlySavings = baselineCost - stateCost;
  return {
    input: line,
    currentModel,
    recommendedModel: recommended,
    baselineMonthlyCost: baselineCost,
    optimizedMonthlyCost: stateCost,
    totalMonthlySavings,
    annualSavings: totalMonthlySavings * 12,
    leverContributions: contributions,
  };
}

function validateLine(line: WorkloadLineInput): void {
  if (line.requestsPerMonth < 0) throw new Error("requestsPerMonth must be >= 0");
  if (line.avgInputTokens < 0) throw new Error("avgInputTokens must be >= 0");
  if (line.avgOutputTokens < 0) throw new Error("avgOutputTokens must be >= 0");
  if (line.repeatedPrefixTokens < 0) {
    throw new Error("repeatedPrefixTokens must be >= 0");
  }
  if (
    line.batchableShare < 0 ||
    line.batchableShare > 1 ||
    Number.isNaN(line.batchableShare)
  ) {
    throw new Error("batchableShare must be between 0 and 1");
  }
}

function sum<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((acc, item) => acc + pick(item), 0);
}