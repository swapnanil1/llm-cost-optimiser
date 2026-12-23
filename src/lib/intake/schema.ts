/**
 * Schema validation for LLM intake output.
 *
 * The server expands compact provider output to `IntakeLine`. This module
 * validates the raw parsed JSON against that schema *in code* (assignment
 * requirement: "structured output validated against a schema in code").
 *
 * Hand-rolled instead of zod to keep the dependency surface small — the schema
 * is tiny and the error messages here are user-facing, so we control them.
 *
 * Every field is tagged with whether it was inferred by the LLM or stated by
 * the user, so the review UI can mark inferred values (assignment requirement).
 */

import {
  MAX_WORKLOAD_LINES,
  QUALITY_REQUIREMENTS,
  REQUESTS_PER_MONTH_MAX,
  TASK_TYPES,
  TOKENS_MAX,
  type QualityRequirement,
  type TaskType,
} from "@/lib/workload";
import { MODELS } from "@/lib/pricing/models";

/** A field the LLM filled in, tagged with provenance. */
export interface IntakeField<T> {
  value: T;
  /** True when the LLM guessed this value rather than the user stating it. */
  inferred: boolean;
}

/** One workload line as extracted by the LLM, before user review. */
export interface IntakeLine {
  modelId: IntakeField<string>;
  taskType: IntakeField<TaskType>;
  qualityRequirement: IntakeField<QualityRequirement>;
  requestsPerMonth: IntakeField<number>;
  avgInputTokens: IntakeField<number>;
  avgOutputTokens: IntakeField<number>;
  repeatedPrefixShare: IntakeField<number>;
  batchableShare: IntakeField<number>;
}

export interface IntakeResult {
  lines: IntakeLine[];
  /** Free-text notes the LLM wants the user to double-check. */
  notes: string[];
}

/** Hard limits enforced before we ever call the LLM (cost safety). */
export const MAX_INTAKE_INPUT_LENGTH = 4_000;
/** Aliased to the shared workload cap so intake, form and report validation
 *  enforce one number (review issue 3). */
export const MAX_INTAKE_LINES = MAX_WORKLOAD_LINES;

/** Numeric bounds for extracted numbers — shared with report validation
 *  (review issue 3: the old private literals here could drift apart). */
const NUMBER_BOUNDS: Record<string, { min: number; max: number }> = {
  requestsPerMonth: { min: 0, max: REQUESTS_PER_MONTH_MAX },
  avgInputTokens: { min: 0, max: TOKENS_MAX },
  avgOutputTokens: { min: 0, max: TOKENS_MAX },
};

const VALID_MODEL_IDS = new Set(MODELS.map((m) => m.id));

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isOneOf<T extends string>(v: unknown, options: readonly T[]): v is T {
  return typeof v === "string" && (options as readonly string[]).includes(v);
}

type FieldCheck<T> = (v: unknown) => v is T;

/**
 * Validates one `{ value, inferred }` field object.
 * Returns the cleaned field, or an error string.
 */
function validateField<T>(
  raw: unknown,
  name: string,
  check: FieldCheck<T>,
): { ok: true; field: IntakeField<T> } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: `${name}: expected an object with value/inferred` };
  }
  if (typeof raw.inferred !== "boolean") {
    return { ok: false, error: `${name}: inferred must be a boolean` };
  }
  if (!check(raw.value)) {
    return {
      ok: false,
      error: `${name}: invalid value ${JSON.stringify(raw.value)}`,
    };
  }
  return { ok: true, field: { value: raw.value, inferred: raw.inferred } };
}

function validateNumberField(
  raw: unknown,
  name: string,
): { ok: true; field: IntakeField<number> } | { ok: false; error: string } {
  const bounds = NUMBER_BOUNDS[name];
  return validateField(
    raw,
    name,
    (v): v is number =>
      typeof v === "number" &&
      Number.isSafeInteger(v) &&
      v >= bounds.min &&
      v <= bounds.max,
  );
}

function validateShareField(
  raw: unknown,
  name: string,
): { ok: true; field: IntakeField<number> } | { ok: false; error: string } {
  return validateField(
    raw,
    name,
    (v): v is number =>
      typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1,
  );
}

/** Validates a single raw line object into a typed IntakeLine. */
function validateLine(
  raw: unknown,
  index: number,
): { ok: true; line: IntakeLine } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: [`lines[${index}]: expected an object`] };
  }

  const modelId = validateField(raw.modelId, "modelId", (v): v is string =>
    isOneOf(v, [...VALID_MODEL_IDS]),
  );
  if (!modelId.ok) {
    errors.push(`lines[${index}].${modelId.error}`);
    return { ok: false, errors };
  }

  const taskType = validateField(raw.taskType, "taskType", (v): v is TaskType =>
    isOneOf(v, TASK_TYPES),
  );
  if (!taskType.ok) {
    errors.push(`lines[${index}].${taskType.error}`);
    return { ok: false, errors };
  }

  const quality = validateField(
    raw.qualityRequirement,
    "qualityRequirement",
    (v): v is QualityRequirement => isOneOf(v, QUALITY_REQUIREMENTS),
  );
  if (!quality.ok) {
    errors.push(`lines[${index}].${quality.error}`);
    return { ok: false, errors };
  }

  const requests = validateNumberField(raw.requestsPerMonth, "requestsPerMonth");
  if (!requests.ok) {
    errors.push(`lines[${index}].${requests.error}`);
    return { ok: false, errors };
  }

  const inputTokens = validateNumberField(raw.avgInputTokens, "avgInputTokens");
  if (!inputTokens.ok) {
    errors.push(`lines[${index}].${inputTokens.error}`);
    return { ok: false, errors };
  }

  const outputTokens = validateNumberField(raw.avgOutputTokens, "avgOutputTokens");
  if (!outputTokens.ok) {
    errors.push(`lines[${index}].${outputTokens.error}`);
    return { ok: false, errors };
  }

  const prefixShare = validateShareField(raw.repeatedPrefixShare, "repeatedPrefixShare");
  if (!prefixShare.ok) {
    errors.push(`lines[${index}].${prefixShare.error}`);
    return { ok: false, errors };
  }

  const batchShare = validateShareField(raw.batchableShare, "batchableShare");
  if (!batchShare.ok) {
    errors.push(`lines[${index}].${batchShare.error}`);
    return { ok: false, errors };
  }

  return {
    ok: true,
    line: {
      modelId: modelId.field,
      taskType: taskType.field,
      qualityRequirement: quality.field,
      requestsPerMonth: requests.field,
      avgInputTokens: inputTokens.field,
      avgOutputTokens: outputTokens.field,
      repeatedPrefixShare: prefixShare.field,
      batchableShare: batchShare.field,
    },
  };
}

/**
 * Validates the full LLM response. Returns the cleaned IntakeResult or a list
 * of human-readable errors. The caller falls back to the manual form when this
 * fails (assignment requirement).
 */
export function validateIntakeResponse(
  raw: unknown,
): { ok: true; result: IntakeResult } | { ok: false; errors: string[] } {
  if (!isRecord(raw)) {
    return { ok: false, errors: ["response: expected a JSON object"] };
  }
  if (!Array.isArray(raw.lines) || raw.lines.length === 0) {
    return { ok: false, errors: ["lines: expected a non-empty array"] };
  }
  if (raw.lines.length > MAX_INTAKE_LINES) {
    return {
      ok: false,
      errors: [`lines: at most ${MAX_INTAKE_LINES} lines allowed`],
    };
  }

  const errors: string[] = [];
  const lines: IntakeLine[] = [];
  raw.lines.forEach((rawLine, i) => {
    const res = validateLine(rawLine, i);
    if (res.ok) {
      lines.push(res.line);
    } else {
      errors.push(...res.errors);
    }
  });

  if (errors.length > 0) return { ok: false, errors };

  // notes are optional; tolerate missing or malformed notes.
  const notes = Array.isArray(raw.notes)
    ? raw.notes.filter((n): n is string => typeof n === "string").slice(0, 5)
    : [];

  return { ok: true, result: { lines, notes } };
}

const fields = [
  "modelId", "taskType", "qualityRequirement", "requestsPerMonth",
  "avgInputTokens", "avgOutputTokens", "repeatedPrefixShare", "batchableShare",
] as const satisfies readonly (keyof IntakeLine)[];

/** Expand the compact wire format without losing per-field provenance. */
export function parseExtraction(content: unknown): IntakeResult | null {
  if (typeof content !== "string") return null;
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.lines) || raw.lines.length > MAX_INTAKE_LINES) {
    return null;
  }
  const lines = [];
  for (const line of raw.lines) {
    if (!isRecord(line)) return null;
    const inferred = line.inferred;
    if (!Array.isArray(inferred) || !inferred.every(key => isOneOf(key, fields))) {
      return null;
    }
    lines.push(Object.fromEntries(fields.map(key => [
      key, { value: line[key], inferred: inferred.includes(key) },
    ])));
  }
  const checked = validateIntakeResponse({ lines, notes: raw.notes });
  return checked.ok ? checked.result : null;
}
