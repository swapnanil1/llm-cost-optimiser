/**
 * Report creation: the single code path shared by the local preview and
 * (from Phase 2) server-side report creation.
 *
 * `toEngineLines` used to live in ResultsView.tsx, which meant the server
 * could not reuse the exact conversion the preview uses. Moving it here
 * makes "preview and server produce identical numbers" a structural
 * guarantee, not a testing aspiration.
 *
 * `buildReportSnapshot` freezes every rendered number plus the calculation
 * date and pricing version, so a stored snapshot renders as-is even after
 * the pricing catalog changes (assignment: saved reports must be stable).
 *
 * `validateReportRequest` is the server-side gate for untrusted request
 * bodies: known ids only, bounded integer counts, finite shares, internally
 * generated line ids. Client-supplied totals, labels and prompts are never
 * read, so a forged body cannot influence the report.
 *
 * Pure module: no next/* imports, no side effects, safe in tests and on
 * the server. The LLM stays out of all of it (assignment requirement).
 */

import {
  compareTopOptions,
  optimizeWorkload,
  type LeverContribution,
  type WorkloadLineInput,
} from "@/lib/cost-engine/engine";
import {
  CHECKED_AT,
  MODELS,
  type ModelPricing,
  type ModelTier,
} from "@/lib/pricing/models";
import {
  MAX_WORKLOAD_LINES,
  QUALITY_REQUIREMENTS,
  REQUESTS_PER_MONTH_MAX,
  TASK_TYPES,
  TOKENS_MAX,
  effectiveTierFor,
  type QualityRequirement,
  type TaskType,
  type WorkloadLineForm,
} from "@/lib/workload";

/** Bump when the snapshot shape changes; stored reports record their version. */
export const REPORT_SCHEMA_VERSION = 1;

/** Version of the pricing catalog the snapshot was computed against. */
export const PRICING_VERSION = CHECKED_AT;

/** Aliased to the shared cap — one source of truth for form, intake and
 *  report (review issue 3: the old private literals here could drift from
 *  MAX_INTAKE_LINES / NUMBER_BOUNDS). */
export const MAX_REPORT_LINES = MAX_WORKLOAD_LINES;

// Numeric bounds (requestsPerMonth, token caps) are imported from
// src/lib/workload.ts so intake and report validation can never drift apart.

const VALID_MODEL_IDS: ReadonlySet<string> = new Set(MODELS.map((m) => m.id));

/**
 * Converts form lines into engine inputs — the only such conversion in the
 * app. The quality floor is combined with the task-type floor from
 * MODEL_TIERS.md via effectiveTierFor, so an agentic line can never be
 * downgraded below frontier tier no matter what the user asked for.
 */
export function toEngineLines(
  lines: readonly WorkloadLineForm[],
): WorkloadLineInput[] {
  return lines.map((l) => ({
    modelId: l.modelId,
    requiredTier: effectiveTierFor(l.taskType, l.qualityRequirement),
    requestsPerMonth: l.requestsPerMonth,
    avgInputTokens: l.avgInputTokens,
    avgOutputTokens: l.avgOutputTokens,
    repeatedPrefixTokens: Math.round(l.avgInputTokens * l.repeatedPrefixShare),
    batchableShare: l.batchableShare,
  }));
}

// ── Versioned report snapshot ────────────────────────────────────────────

/** Public model fields the results presentation renders. Nothing more. */
export interface SnapshotModel {
  id: string;
  name: string;
  provider: string;
  tier: ModelTier;
}

export interface SnapshotLineOption {
  model: SnapshotModel;
  monthlyCost: number;
  monthlySavingsVsCurrent: number;
  tradeOff: string;
}

export interface SnapshotLine {
  taskType: TaskType;
  qualityRequirement: QualityRequirement;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  repeatedPrefixTokens: number;
  batchableShare: number;
  currentModel: SnapshotModel;
  recommendedModel: SnapshotModel;
  baselineMonthlyCost: number;
  optimizedMonthlyCost: number;
  totalMonthlySavings: number;
  annualSavings: number;
  /** Ordered lever contributions; renders the "where savings come from" chart. */
  leverContributions: LeverContribution[];
  topOptions: SnapshotLineOption[];
}

export interface ReportSnapshot {
  schemaVersion: number;
  /** ISO 8601 timestamp of the calculation. */
  computedAt: string;
  /** Pricing catalog version (date last verified) the numbers came from. */
  pricingVersion: string;
  totals: {
    baselineMonthly: number;
    optimizedMonthly: number;
    monthlySavings: number;
    annualSavings: number;
    meterlineDiscountMonthly: number;
  };
  lines: SnapshotLine[];
}

function snapshotModel(m: ModelPricing): SnapshotModel {
  return { id: m.id, name: m.name, provider: m.provider, tier: m.tier };
}

/**
 * Build the versioned, JSON-serializable report snapshot. Used by the local
 * preview (ResultsView) and, from Phase 2, by server-side report creation,
 * so the two can never disagree. `now` is injectable for deterministic tests.
 */
export function buildReportSnapshot(
  lines: readonly WorkloadLineForm[],
  now: Date = new Date(),
): ReportSnapshot {
  const engineLines = toEngineLines(lines);
  const result = optimizeWorkload(engineLines);

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    computedAt: now.toISOString(),
    pricingVersion: PRICING_VERSION,
    totals: {
      baselineMonthly: result.totalBaselineMonthly,
      optimizedMonthly: result.totalOptimizedMonthly,
      monthlySavings: result.totalMonthlySavings,
      annualSavings: result.totalAnnualSavings,
      meterlineDiscountMonthly: result.meterlineDiscountMonthly,
    },
    lines: result.lines.map((line, i) => ({
      taskType: lines[i].taskType,
      qualityRequirement: lines[i].qualityRequirement,
      requestsPerMonth: line.input.requestsPerMonth,
      avgInputTokens: line.input.avgInputTokens,
      avgOutputTokens: line.input.avgOutputTokens,
      repeatedPrefixTokens: line.input.repeatedPrefixTokens,
      batchableShare: line.input.batchableShare,
      currentModel: snapshotModel(line.currentModel),
      recommendedModel: snapshotModel(line.recommendedModel),
      baselineMonthlyCost: line.baselineMonthlyCost,
      optimizedMonthlyCost: line.optimizedMonthlyCost,
      totalMonthlySavings: line.totalMonthlySavings,
      annualSavings: line.annualSavings,
      leverContributions: line.leverContributions,
      topOptions: compareTopOptions(line.input).map((opt) => ({
        model: snapshotModel(opt.model),
        monthlyCost: opt.monthlyCost,
        monthlySavingsVsCurrent: opt.monthlySavingsVsCurrent,
        tradeOff: opt.tradeOff,
      })),
    })),
  };
}

// ── Server-side request validation ───────────────────────────────────────

export type ReportRequestValidation =
  | { ok: true; lines: WorkloadLineForm[] }
  | { ok: false; errors: string[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isOneOf<T extends string>(v: unknown, options: readonly T[]): v is T {
  return typeof v === "string" && (options as readonly string[]).includes(v);
}

function isBoundedInteger(v: unknown, min: number, max: number): v is number {
  return (
    typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
  );
}

function isShare(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
}

/**
 * Validate an untrusted request body into trusted workload lines.
 *
 * - Only known model ids, task types and quality requirements pass.
 * - Counts must be integers within bounds; shares finite in [0, 1].
 * - 1..MAX_REPORT_LINES lines; empty or oversized requests are rejected.
 * - Line ids are generated internally; any client-supplied id is ignored.
 * - Unknown keys (client totals, labels, notes, prompts, emails) are never
 *   read, so a forged body cannot influence the report.
 */
export function validateReportRequest(raw: unknown): ReportRequestValidation {
  if (!isRecord(raw)) {
    return { ok: false, errors: ["request: expected a JSON object"] };
  }
  if (!Array.isArray(raw.lines)) {
    return { ok: false, errors: ["lines: expected an array"] };
  }
  if (raw.lines.length === 0) {
    return {
      ok: false,
      errors: ["lines: at least one workload line is required"],
    };
  }
  if (raw.lines.length > MAX_REPORT_LINES) {
    return {
      ok: false,
      errors: [`lines: at most ${MAX_REPORT_LINES} lines allowed`],
    };
  }

  const errors: string[] = [];
  const lines: WorkloadLineForm[] = [];

  raw.lines.forEach((rawLine, index) => {
    if (!isRecord(rawLine)) {
      errors.push(`lines[${index}]: expected an object`);
      return;
    }

    const lineErrors: string[] = [];
    const prefix = `lines[${index}]`;

    const modelId = rawLine.modelId;
    if (!isOneOf(modelId, [...VALID_MODEL_IDS])) {
      // Echo the offending id (JSON-quoted, data is JSON-sourced) so the UI
      // can point the user at the exact value to fix (review follow-up 3).
      lineErrors.push(
        `${prefix}.modelId: unknown model id ${JSON.stringify(modelId)}`,
      );
    }
    if (!isOneOf(rawLine.taskType, TASK_TYPES)) {
      lineErrors.push(`${prefix}.taskType: unknown task type`);
    }
    if (!isOneOf(rawLine.qualityRequirement, QUALITY_REQUIREMENTS)) {
      lineErrors.push(`${prefix}.qualityRequirement: unknown quality requirement`);
    }

    const requestsPerMonth = rawLine.requestsPerMonth;
    if (!isBoundedInteger(requestsPerMonth, 0, REQUESTS_PER_MONTH_MAX)) {
      lineErrors.push(
        `${prefix}.requestsPerMonth: expected an integer from 0 to ${REQUESTS_PER_MONTH_MAX}`,
      );
    }
    const avgInputTokens = rawLine.avgInputTokens;
    if (!isBoundedInteger(avgInputTokens, 0, TOKENS_MAX)) {
      lineErrors.push(
        `${prefix}.avgInputTokens: expected an integer from 0 to ${TOKENS_MAX}`,
      );
    }
    const avgOutputTokens = rawLine.avgOutputTokens;
    if (!isBoundedInteger(avgOutputTokens, 0, TOKENS_MAX)) {
      lineErrors.push(
        `${prefix}.avgOutputTokens: expected an integer from 0 to ${TOKENS_MAX}`,
      );
    }

    const repeatedPrefixShare = rawLine.repeatedPrefixShare;
    if (!isShare(repeatedPrefixShare)) {
      lineErrors.push(`${prefix}.repeatedPrefixShare: expected a number between 0 and 1`);
    }
    const batchableShare = rawLine.batchableShare;
    if (!isShare(batchableShare)) {
      lineErrors.push(`${prefix}.batchableShare: expected a number between 0 and 1`);
    }

    if (lineErrors.length > 0) {
      errors.push(...lineErrors);
      return;
    }

    // Fully valid: push with an internally generated id (client ids
    // ignored). Every field was checked above; the casts record that for
    // TypeScript, which can't see that an empty lineErrors implies valid
    // fields (same convention as src/lib/intake/schema.ts).
    lines.push({
      id: `line-${index}`,
      modelId: modelId as string,
      taskType: rawLine.taskType as TaskType,
      qualityRequirement:
        rawLine.qualityRequirement as QualityRequirement,
      requestsPerMonth: requestsPerMonth as number,
      avgInputTokens: avgInputTokens as number,
      avgOutputTokens: avgOutputTokens as number,
      repeatedPrefixShare: repeatedPrefixShare as number,
      batchableShare: batchableShare as number,
    });
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, lines };
}

/**
 * Outcome of validating a workload BEFORE any cost math runs on it (review
 * follow-up 3). Previously persisted (localStorage) lines may be oversized,
 * tampered with, or written by an older app version — feeding those straight
 * into `buildReportSnapshot` would throw mid-render (unknown model ids,
 * non-finite numbers). The local preview gates on this result first.
 */
export type WorkloadPreviewValidation =
  | { status: "ok"; lines: WorkloadLineForm[] }
  | { status: "oversized"; lineCount: number; maxLines: number }
  | { status: "invalid"; errors: string[] };

/**
 * Validate a persisted workload before the preview computes (review
 * follow-up 3), using the SAME shared rules as the server-side request gate
 * (`validateReportRequest`), so the preview and the stored report can never
 * disagree about what is valid. Client-supplied line ids are ignored and
 * regenerated, exactly as on the server.
 *
 * Oversized workloads are reported, never truncated: silently deleting a
 * user's saved lines would be data loss. The caller renders the specific
 * status and leaves localStorage untouched until the user edits the lines.
 */
export function validateWorkloadForPreview(
  raw: unknown,
): WorkloadPreviewValidation {
  if (!Array.isArray(raw)) {
    return {
      status: "invalid",
      errors: ["workload: expected a list of workload lines"],
    };
  }
  if (raw.length === 0) {
    return {
      status: "invalid",
      errors: ["workload: at least one workload line is required"],
    };
  }
  if (raw.length > MAX_REPORT_LINES) {
    return {
      status: "oversized",
      lineCount: raw.length,
      maxLines: MAX_REPORT_LINES,
    };
  }
  const result = validateReportRequest({ lines: raw });
  if (!result.ok) {
    return { status: "invalid", errors: result.errors };
  }
  return { status: "ok", lines: result.lines };
}

// ── Stable React keys for rendered lines ─────────────────────────────────────────

/**
 * Content-derived React keys for rendered snapshot lines (review issue 4).
 *
 * Snapshot lines carry no id (client ids never enter the snapshot), and
 * duplicate lines — same model, same numbers — would produce identical keys
 * under any content hash, triggering React's duplicate-key warning. So keys
 * are built from the full line identity, and when two lines still collide
 * (truly identical content), an occurrence counter disambiguates them.
 *
 * Keys are deterministic for a given snapshot and contain no client-supplied
 * ids, so they cannot smuggle data into a report.
 */
export function buildLineKeys(lines: readonly SnapshotLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const base = [
      line.currentModel.id,
      line.recommendedModel.id,
      line.taskType,
      line.qualityRequirement,
      line.requestsPerMonth,
      line.avgInputTokens,
      line.avgOutputTokens,
      line.repeatedPrefixTokens,
      line.batchableShare,
    ].join("|");
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence === 0 ? base : `${base}#${occurrence}`;
  });
}