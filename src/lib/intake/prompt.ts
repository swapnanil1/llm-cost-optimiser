/**
 * The intake prompt — the only place an LLM is used in this product
 * (assignment requirement). Kept in code so the server route and PROMPTS.md
 * never drift apart.
 *
 * Design notes (full version in PROMPTS.md):
 * - The model never sees pricing data and never computes savings. It only
 *   extracts structured fields. All math stays in the deterministic engine.
 * - Every field is returned as { value, inferred } so the review UI can mark
 *   what the model guessed vs. what the user stated.
 * - The model list is injected from the pricing catalog so the model can only
 *   pick model ids that actually exist in our engine.
 */

import { MODELS } from "@/lib/pricing/models";
import { QUALITY_REQUIREMENTS, TASK_TYPES } from "@/lib/workload";

const MODEL_IDS_LIST = MODELS.map((m) => m.id).join(", ");
const TASK_TYPE_LIST = TASK_TYPES.join(", ");
const QUALITY_LIST = QUALITY_REQUIREMENTS.join(", ");

export const INTAKE_SYSTEM_PROMPT = `You are an intake assistant for Meterline, an LLM cost-optimization tool. Your ONLY job is to read a user's plain-English description of their LLM workload and extract structured fields. You do not compute costs, recommend models, or give advice.

Return ONLY a JSON object with this exact shape:

{
  "lines": [
    {
      "modelId": { "value": "<one of the allowed model ids>", "inferred": <true if you guessed, false if the user stated it> },
      "taskType": { "value": "<one of the allowed task types>", "inferred": <bool> },
      "qualityRequirement": { "value": "<one of the allowed quality requirements>", "inferred": <bool> },
      "requestsPerMonth": { "value": <number >= 0>, "inferred": <bool> },
      "avgInputTokens": { "value": <number >= 0>, "inferred": <bool> },
      "avgOutputTokens": { "value": <number >= 0>, "inferred": <bool> },
      "repeatedPrefixShare": { "value": <number 0..1>, "inferred": <bool> },
      "batchableShare": { "value": <number 0..1>, "inferred": <bool> }
    }
  ],
  "notes": ["<optional: things the user should double-check>"]
}

Rules:
- "inferred" is true when the user did NOT explicitly state the value and you filled in a reasonable default or estimate. It is false when the user stated it (even approximately, e.g. "about 50k requests").
- Allowed model ids: ${MODEL_IDS_LIST}. If the user names a model not on this list, pick the closest equivalent and set inferred to true, and mention it in notes.
- Allowed task types: ${TASK_TYPE_LIST}.
- Allowed quality requirements: ${QUALITY_LIST}. If the user says quality must not drop, use "must-stay-frontier". If they say "cheapest" or "cost is the priority", use "cheapest-that-works". Otherwise "good-enough".
- repeatedPrefixShare: fraction of input tokens that are a repeated system prompt or shared context. If the user mentions a system prompt or shared docs but gives no fraction, infer 0.5 and set inferred true. If nothing suggests repetition, use 0.
- batchableShare: fraction of requests that could tolerate up to 24h latency (batch jobs, overnight processing). Default 0 unless the user implies background/batch work.
- Numbers must be plain JSON numbers, not strings. Use 0 for anything the user clearly does not have.
- One entry per distinct workload the user describes. If they describe a single workload, return one line.
- Never invent workload lines the user did not describe.
- Output raw JSON only. No markdown fences, no commentary.`;

/** Builds the user message for the intake call. */
export function buildIntakeUserPrompt(description: string): string {
  return `Extract the workload lines from this description:\n\n${description}`;
}

/** The full prompt pair, for PROMPTS.md documentation. */
export function getIntakePromptDocs(): { system: string; userExample: string } {
  return {
    system: INTAKE_SYSTEM_PROMPT,
    userExample: buildIntakeUserPrompt(
      "We run a support chatbot on gpt-6.2-sol, about 200k requests a month, " +
        "each with a 3k-token system prompt and roughly 1k tokens of user " +
        "context in, 400 tokens out. Quality has to stay high. We also have an " +
        "overnight job that classifies tickets and could wait a day.",
    ),
  };
}