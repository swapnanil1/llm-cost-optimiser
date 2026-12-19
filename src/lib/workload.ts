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