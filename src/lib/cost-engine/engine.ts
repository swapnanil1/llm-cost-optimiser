/**
 * Deterministic cost engine for the Meterline LLM Cost Optimizer.
 *
 * NO LLM calls here — cost calculation and recommendations are pure code
 * (assignment requirement). The LLM is only used for intake parsing.
 *
 * ── Reading order ──────────────────────────────────────────────────────────
 * 1. optimizeWorkload()   — the entry point: optimizes every line, sums totals.
 * 2. optimizeLine()       — the story: applies the five levers in order.
 * 3. compareTopOptions()  — the results page's top-3 comparison table, priced
 *                           on the same basis as the downgrade lever so the
 *                           table never disagrees with the report.
 * 4. monthlyCost()        — the math: what one line costs per month.
 * 5. helpers              — pricesForPromptSize, findCheapestModelAtOrAboveTier,
 *                           findCheapestOpenWeightModel, tradeOffFor,
 *                           validateLine, sum.
 * 6. types                — the shapes of inputs and outputs.
 *
 * ── Lever order (and why) ─────────────────────────────────────────────────
 * Levers are applied in a fixed order, each measured against the cumulative
 * state after the previous lever. A lever's contribution is therefore
 *   cost(state before lever) − cost(state after lever)
 * which makes double-counting impossible by construction:
 *
 *   1. Model selection — move to the cheapest model whose quality tier still
 *      meets the user's requirement. If the current model sits BELOW that
 *      floor (e.g. a budget model on an agentic line, where TASK_TYPE_MIN_TIER
 *      demands frontier), the engine upgrades to the cheapest compliant model
 *      and reports the extra cost as a NEGATIVE saving — an under-provisioned
 *      recommendation is never presented as compliant, and no savings are
 *      invented for a cost-increasing fix. Applied first because every later
 *      lever is priced on the *recommended* model, so caching savings are
 *      never claimed on a model we replaced.
 *   2. Caching    — price the repeated prefix at the recommended model's real
 *                   cached-input rate. Cache-write surcharges are ignored
 *                   (this can overestimate savings).
 *   3. Batch      — 50% off eligible batch traffic outside DeepSeek,
 *                   applied on top of caching (batch discounts the remaining
 *                   per-request cost, so the two compose without overlap).
 *   4. Routing    — route EASY_SHARE of requests to the cheapest open-weight
 *                   model; the rest stay on the current model. Skipped when
 *                   the line's floor is frontier (agentic/multi-step work or
 *                   must-stay-frontier): routing "easy" traffic to a small
 *                   model would contradict the floor (MODEL_TIERS.md decision
 *                   #2). Applied after model selection so we never route
 *                   traffic to a model we already replaced.
 *   5. Committed  — Meterline's flat 20% off the final optimized cost.
 *                   Applied last so the discount is never compounded with
 *                   lever savings on the same dollars twice.
 *
 * Assumptions (see PRICING_SOURCES.md and MODEL_TIERS.md):
 *   - EASY_SHARE = 0.7: scenario assumption, not a measured share of
 *     short, templated requests.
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

// ── Entry point ─────────────────────────────────────────────────────────────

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

/**
 * Honest phrasing for the model-selection lever's cost delta (review
 * follow-up 1). `delta` is (compliant cost − current cost) in $/month:
 * positive = the upgrade costs more, negative = it costs less, zero = no
 * change. The magnitude is always rendered absolute — the direction lives in
 * the words, never inside a signed number like "costs $-106/mo more".
 */
function describeUpgradeDelta(delta: number): string {
  const amount = `$${Math.abs(Math.round(delta)).toLocaleString("en-US")}`;
  if (delta > 0) return `costs ${amount}/mo more than your current model`;
  if (delta < 0) return `costs ${amount}/mo less than your current model`;
  return "costs the same as your current model";
}

function optimizeLine(line: WorkloadLineInput): LineResult {
  const currentModel = getModel(line.modelId);
  validateLine(line);

  // ── State 0: baseline ────────────────────────────────────────────────────
  let stateCost = monthlyCost(currentModel, line);
  const baselineCost = stateCost;
  const contributions: LeverContribution[] = [];

  // ── Lever 1: model selection — honest downgrade, or quality upgrade ───────
  // The recommendation must always meet the line's quality floor. When the
  // current model sits BELOW it (review issue 1: e.g. a budget or mid model on
  // an agentic line, where TASK_TYPE_MIN_TIER demands frontier), the honest
  // answer is an upgrade. It is usually cost-increasing (a negative saving),
  // but not always — surcharges can make the compliant model cheaper — so the
  // delta is reported as-is, in whichever direction it falls, and never hidden
  // or netted against other savings.
  let recommended = currentModel;
  const cheaper = findCheapestModelAtOrAboveTier(line.requiredTier, line);
  const floorRank = tierQualityRank[line.requiredTier];
  const currentRank = tierQualityRank[currentModel.tier];

  if (cheaper && currentRank < floorRank) {
    // Under-provisioned: upgrade to the cheapest compliant model. The cost
    // delta can fall either way (review follow-up 1): a budget model paying
    // a long-context surcharge can cost MORE than the cheapest compliant
    // mid-tier model — or LESS. The signed saving below stays as-is (the UI
    // decides how to render it); the detail states the direction in words
    // with an always-positive magnitude via describeUpgradeDelta.
    const compliantCost = monthlyCost(cheaper, line);
    const extraCost = compliantCost - stateCost;
    recommended = cheaper;
    contributions.push({
      lever: "upgrade",
      monthlySavings: -extraCost,
      detail: `${currentModel.name} sits below the ${line.requiredTier} tier this line requires; ${cheaper.name} is the cheapest compliant option and ${describeUpgradeDelta(extraCost)}.`,
    });
    stateCost = compliantCost;
  } else if (cheaper && cheaper.id !== currentModel.id) {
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
        detail: `Cache ${line.repeatedPrefixTokens.toLocaleString()} repeated input tokens per request at ${recommended.name}'s cached rate ($${cachePrice(recommended, line.avgInputTokens)}/1M).`,
      });
      stateCost = cachedCost;
    }
  }

  // ── Lever 3: batch ───────────────────────────────────────────────────────
  if (line.batchableShare > 0 && recommended.provider !== "DeepSeek") {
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
  // Routing is legitimate when the line's floor tolerates a smaller model
  // (MODEL_TIERS.md decision #2: the "easy" 70% is short, templated,
  // low-reasoning traffic), but it directly contradicts a FRONTIER floor
  // (review issue 2): an agentic/multi-step line or a must-stay-frontier line
  // has no traffic that may run on a small model. Skip the lever there.
  const floorIsFrontier =
    tierQualityRank[line.requiredTier] >= tierQualityRank.frontier;
  const routeTarget = floorIsFrontier ? null : findCheapestOpenWeightModel(line);
  if (routeTarget && routeTarget.id !== recommended.id) {
    // Easy share goes to the small model; the rest stays on `recommended`.
    const routedCost =
      EASY_SHARE * monthlyCost(routeTarget, line) +
      (1 - EASY_SHARE) * stateCost;
    if (routedCost < stateCost) {
      contributions.push({
        lever: "routing",
        monthlySavings: stateCost - routedCost,
        detail: `Route ${Math.round(EASY_SHARE * 100)}% of easy requests to ${routeTarget.name}; the rest stay on ${recommended.name}. (Assumes 70% of requests are short and templated. Validate this against your traffic.)`,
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

// ── Top-3 comparison for the results page ───────────────────────────────────

/**
 * The `count` cheapest models that still meet the line's quality floor, at
 * list prices for the line's actual volume. Priced with the same function and
 * tie-break as the downgrade lever (stable sort on cost = first-catalog-wins
 * on ties), so option #1 always equals the report's recommendation — the
 * table and the report can never disagree.
 *
 * Deliberately simple: list price only. Caching, batch and committed-capacity
 * discounts apply on top of whichever model the user picks; folding them in
 * here would make the table disagree with the lever chart.
 */
export function compareTopOptions(
  line: WorkloadLineInput,
  count = 3,
): LineOption[] {
  validateLine(line);
  const currentModel = getModel(line.modelId);
  const currentCost = monthlyCost(currentModel, line);
  const minRank = tierQualityRank[line.requiredTier];

  return MODELS.filter((model) => tierQualityRank[model.tier] >= minRank)
    .map((model) => ({ model, cost: monthlyCost(model, line) }))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, count)
    .map(({ model, cost }, index) => ({
      model,
      monthlyCost: cost,
      monthlySavingsVsCurrent: currentCost - cost,
      tradeOff: tradeOffFor(model, line, index === 0),
    }));
}

// ── The math: what one line costs per month ─────────────────────────────────

/** Monthly cost of one workload line on a given model, with optional levers. */
function monthlyCost(
  model: ModelPricing,
  line: WorkloadLineInput,
  opts: CostOptions = {},
): number {
  const { input, output } = pricesForPromptSize(model, line.avgInputTokens);
  const cached = Math.min(opts.cachedPrefixTokens ?? 0, line.avgInputTokens);
  const freshInput = line.avgInputTokens - cached;
  const cachedRate = cachePrice(model, line.avgInputTokens) ?? input;

  let perRequest =
    (freshInput * input + cached * cachedRate + line.avgOutputTokens * output) /
    1_000_000;

  const share = opts.batchableShare ?? 0;
  if (share > 0) {
    perRequest *= 1 - share * (1 - BATCH_DISCOUNT);
  }

  return perRequest * line.requestsPerMonth;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function cachePrice(model: ModelPricing, tokens: number) {
  const long = model.longContext;
  return long && tokens > long.aboveInputTokens
    ? long.cachedInputPrice ?? model.cachedInputPrice
    : model.cachedInputPrice;
}

/** Per-1M prices that actually apply for a model at this prompt size. */
function pricesForPromptSize(
  model: ModelPricing,
  avgInputTokens: number,
): { input: number; output: number } {
  const lc = model.longContext;
  if (lc && avgInputTokens > lc.aboveInputTokens) {
    return { input: lc.inputPrice, output: lc.outputPrice };
  }
  return { input: model.inputPrice, output: model.outputPrice };
}

/** Cheapest model whose quality tier is at or above the required tier. */
function findCheapestModelAtOrAboveTier(
  requiredTier: ModelTier,
  line: WorkloadLineInput,
): ModelPricing | null {
  const minRank = tierQualityRank[requiredTier];
  let best: ModelPricing | null = null;
  let bestCost = Infinity;
  for (const model of MODELS) {
    if (tierQualityRank[model.tier] < minRank) continue;
    const cost = monthlyCost(model, line);
    if (cost < bestCost) {
      bestCost = cost;
      best = model;
    }
  }
  return best;
}

/** Cheapest open-weight model (the routing target). */
function findCheapestOpenWeightModel(
  line: WorkloadLineInput,
): ModelPricing | null {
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

/** Quality-tier ordering: higher rank = higher quality. */
const tierQualityRank: Record<ModelTier, number> = {
  frontier: 3,
  mid: 2,
  budget: 1,
  "open-weight": 0,
};

/**
 * One honest sentence for a top-3 row: where the model sits relative to the
 * quality floor, what its caching support means at list price, and whether
 * the long-context surcharge applies at this line's prompt size.
 */
function tradeOffFor(
  model: ModelPricing,
  line: WorkloadLineInput,
  isCheapest: boolean,
): string {
  const bits: string[] = [];
  const modelRank = tierQualityRank[model.tier];
  const floorRank = tierQualityRank[line.requiredTier];

  if (isCheapest) {
    bits.push("Cheapest list-price option that still meets your quality floor");
  } else if (modelRank > floorRank) {
    bits.push("Above your quality floor — headroom you may not need");
  } else {
    bits.push("Meets your quality floor at list price");
  }

  if (model.caching === "none") {
    bits.push("no prompt caching — repeated prefixes bill at full input price");
  } else if (model.caching === "explicit") {
    bits.push("caching needs explicit cache writes (cheap reads, surcharged writes)");
  } else {
    bits.push("caching applied automatically");
  }

  if (
    model.longContext &&
    line.avgInputTokens > model.longContext.aboveInputTokens
  ) {
    bits.push("long-context surcharge applies at your prompt size");
  }

  return `${bits.join("; ")}.`;
}

/** Reject nonsense inputs (negative counts, shares outside 0..1) early. */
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

// ── Types: the shapes of inputs and outputs ─────────────────────────────────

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
  | "upgrade"
  | "downgrade"
  | "caching"
  | "batch"
  | "routing"
  | "committed-capacity";

/** How much one lever contributed to the savings, in dollars per month. */
export interface LeverContribution {
  lever: LeverName;
  /** Monthly USD saved by this lever, measured against the previous state. */
  monthlySavings: number;
  /** Human-readable explanation shown in the UI. */
  detail: string;
}

/** One row of the results page's top-3 comparison table. */
export interface LineOption {
  model: ModelPricing;
  /** List-price monthly cost for this line's volume (no caching/batch discounts). */
  monthlyCost: number;
  /** Positive means this option is cheaper than the user's current model. */
  monthlySavingsVsCurrent: number;
  tradeOff: string;
}

/** Everything the UI needs to show for one workload line. */
export interface LineResult {
  input: WorkloadLineInput;
  currentModel: ModelPricing;
  /** Model recommended after the model-selection lever (=== current if none
   *  applies — including under-provisioned lines, where it is the current
   *  model only because nothing compliant exists in the catalog). */
  recommendedModel: ModelPricing;
  baselineMonthlyCost: number;
  optimizedMonthlyCost: number;
  totalMonthlySavings: number;
  annualSavings: number;
  /** Ordered lever contributions; they sum to totalMonthlySavings exactly. */
  leverContributions: LeverContribution[];
}

/** Totals across all lines, plus the committed-capacity share of savings. */
export interface EngineResult {
  lines: LineResult[];
  totalBaselineMonthly: number;
  totalOptimizedMonthly: number;
  totalMonthlySavings: number;
  totalAnnualSavings: number;
  /** The committed-capacity lever's share of total savings. */
  meterlineDiscountMonthly: number;
}

/** Optional levers applied when pricing a line (see monthlyCost). */
interface CostOptions {
  /** Tokens of the repeated prefix billed at the cached rate. */
  cachedPrefixTokens?: number;
  /** Share of traffic (0..1) eligible for the batch discount. */
  batchableShare?: number;
}