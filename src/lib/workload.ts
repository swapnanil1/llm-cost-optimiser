/**
 * Shared workload types used by the form, the AI intake, and the cost engine.
 * Kept separate from the engine so client components can import types without
 * pulling in engine logic.
 */

import type { ModelTier } from "@/lib/pricing/models";

/** Task types from the assignment spec. */
export const TASK_TYPES = [
  "chat",
  "classification-extraction",
  "summarisation",
  "code-generation",
  "rag-qa",
  "agentic-multi-step",
] as const;

export type TaskType = (typeof TASK_TYPES)[number];

/** Quality requirement options from the assignment spec. */
export const QUALITY_REQUIREMENTS = [
  "must-stay-frontier",
  "good-enough",
  "cheapest-that-works",
] as const;

export type QualityRequirement = (typeof QUALITY_REQUIREMENTS)[number];

/** Maps the user's quality requirement to the minimum tier the engine enforces. */
export function requiredTierFor(
  requirement: QualityRequirement,
): ModelTier {
  switch (requirement) {
    case "must-stay-frontier":
      return "frontier";
    case "good-enough":
      return "mid";
    case "cheapest-that-works":
      return "budget";
  }
}

/**
 * Minimum tier each task type may be downgraded to, sourced from
 * MODEL_TIERS.md "Tier placements per task type": every task type except
 * agentic/multi-step lists budget-tier options ("fine for classification /
 * extraction and easy chat", budget rows for summarisation, code generation
 * and RAG/Q&A). Agentic/multi-step is frontier-only because public agentic
 * benchmarks (Terminal-Bench, FrontierCode) show a clear gap between
 * frontier models and everything else on multi-step tool use —
 * MODEL_TIERS.md decision #1: "the engine only recommends frontier models
 * for this task type".
 */
export const TASK_TYPE_MIN_TIER: Record<TaskType, ModelTier> = {
  chat: "budget",
  "classification-extraction": "budget",
  summarisation: "budget",
  "code-generation": "budget",
  "rag-qa": "budget",
  "agentic-multi-step": "frontier",
};

/** Tier strictness used only to pick the stricter of two tiers. Mirrors the engine's ordering. */
const TIER_STRICTNESS: Record<ModelTier, number> = {
  frontier: 3,
  mid: 2,
  budget: 1,
  "open-weight": 0,
};

// ── Shared validation limits ────────────────────────────────────────────────────
// One source of truth for the caps the form, the AI intake and the report
// validator all enforce (review issue 3). src/lib/intake/schema.ts and
// src/lib/report.ts alias these instead of carrying their own literals, so
// the caps can never drift apart again.

/** Maximum number of workload lines a user may enter (or an intake may return). */
export const MAX_WORKLOAD_LINES = 10;

/** Upper bound for `requestsPerMonth` — guards against absurd/DoS numbers. */
export const REQUESTS_PER_MONTH_MAX = 1_000_000_000;

/** Upper bound for any per-request token field (input or output). */
export const TOKENS_MAX = 10_000_000;

/**
 * The tier the engine must respect for a line: the stricter of the user's
 * quality requirement and the task-type floor from MODEL_TIERS.md.
 *
 * Without this, "cheapest that works" on an agentic line would recommend
 * budget models that public benchmarks place outside the top band — the
 * quality answer alone can't express "this task type needs frontier".
 * The results page shows the frontier requirement on agentic lines so the
 * floor is never silent (MODEL_TIERS.md decision #1).
 */
export function effectiveTierFor(
  taskType: TaskType,
  requirement: QualityRequirement,
): ModelTier {
  const floor = TASK_TYPE_MIN_TIER[taskType];
  const fromQuality = requiredTierFor(requirement);
  return TIER_STRICTNESS[floor] >= TIER_STRICTNESS[fromQuality]
    ? floor
    : fromQuality;
}

/** One workload line as held in form state (persisted to localStorage). */
export interface WorkloadLineForm {
  id: string;
  modelId: string;
  taskType: TaskType;
  qualityRequirement: QualityRequirement;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  /** Share of input tokens that is a repeated prefix (0..1). */
  repeatedPrefixShare: number;
  /** Share of requests that can wait up to 24h (0..1). */
  batchableShare: number;
}

/** Creates a blank line with sensible defaults. */
export function emptyLine(id: string): WorkloadLineForm {
  return {
    id,
    modelId: "claude-fable-5.2",
    taskType: "chat",
    qualityRequirement: "good-enough",
    requestsPerMonth: 10_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    repeatedPrefixShare: 0.5,
    batchableShare: 0,
  };
}

/** localStorage key for form persistence (assignment: state survives reloads). */
export const WORKLOAD_STORAGE_KEY = "meterline.workload.v1";

/** Result of sanitizing a persisted workload (review follow-up 4). */
export interface PersistedWorkloadSanitization {
  /** Entries the form can still render, in their original order. */
  lines: WorkloadLineForm[];
  /** How many array entries were dropped as unrecoverable (non-objects). */
  droppedCount: number;
}

/**
 * Sanitize a parsed localStorage payload before it reaches the form.
 *
 * The form renders BEFORE the analyze gate can validate anything, so a
 * malformed persisted array must not be able to crash the page. We drop only
 * what is truly unrecoverable — entries that are not plain objects (null,
 * numbers, strings, booleans, arrays) — and count them so the caller can
 * tell the user. Every object entry is preserved, including ones with
 * unknown model ids or missing fields: the form renders those with explicit
 * unknown-model markers instead of throwing. Object entries missing a usable
 * `id` get a stable placeholder so React keys stay unique; all their other
 * fields are kept.
 *
 * Returns null when the input is not an array at all, letting the caller
 * treat it as unreadable.
 */
export function sanitizePersistedWorkload(
  parsed: unknown,
): PersistedWorkloadSanitization | null {
  if (!Array.isArray(parsed)) return null;

  const lines: WorkloadLineForm[] = [];
  let droppedCount = 0;
  parsed.forEach((entry, index) => {
    if (
      typeof entry !== "object" ||
      entry === null ||
      Array.isArray(entry)
    ) {
      droppedCount += 1;
      return;
    }
    const line = entry as Partial<WorkloadLineForm>;
    if (typeof line.id === "string" && line.id.length > 0) {
      lines.push(line as WorkloadLineForm);
    } else {
      lines.push({ ...line, id: `line-restored-${index}` } as WorkloadLineForm);
    }
  });

  return { lines, droppedCount };
}