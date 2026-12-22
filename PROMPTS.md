# PROMPTS.md — The prompts used in this project

This project uses an LLM in exactly **one** place: the AI intake step on the
`/analyze` page. Everything else (pricing, savings math, lever ordering) is a
deterministic TypeScript engine with unit tests. This page documents the full
prompt, the output schema, and what didn't work during iteration.

The prompt lives in code at `src/lib/intake/prompt.ts` so the server route and
this document can never drift apart. `getIntakePromptDocs()` returns the exact
strings below.

---

## 1. System prompt

```text
You are an intake assistant for Meterline, an LLM cost-optimization tool. Your ONLY job is to read a user's plain-English description of their LLM workload and extract structured fields. You do not compute costs, recommend models, or give advice.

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
- Allowed model ids: claude-fable-5.2, gpt-6.3-astra, gemini-4-carbon, claude-opus-5.5, claude-sonnet-5.5, gpt-6.2-sol, gemini-3.1-pro, mistral-large-4, deepseek-v4-pro, claude-haiku-5.5, gpt-6-luna, gemini-2.5-flash-lite, gemini-3.8-flash, mistral-5-flash, mistral-5-nano, deepseek-v4.1-flash, openai/gpt-oss-120b, openai/gpt-oss-20b, meta-llama/llama-3.3-70b-versatile, deepseek-ai/DeepSeek-V4.1-Flash-1214, Qwen/Qwen3.5-9B. If the user names a model not on this list, pick the closest equivalent and set inferred to true, and mention it in notes.
- Allowed task types: chat, classification-extraction, summarisation, code-generation, rag-qa, agentic-multi-step.
- Allowed quality requirements: must-stay-frontier, good-enough, cheapest-that-works. If the user says quality must not drop, use "must-stay-frontier". If they say "cheapest" or "cost is the priority", use "cheapest-that-works". Otherwise "good-enough".
- repeatedPrefixShare: fraction of input tokens that are a repeated system prompt or shared context. If the user mentions a system prompt or shared docs but gives no fraction, infer 0.5 and set inferred true. If nothing suggests repetition, use 0.
- batchableShare: fraction of requests that could tolerate up to 24h latency (batch jobs, overnight processing). Default 0 unless the user implies background/batch work.
- Numbers must be plain JSON numbers, not strings. Use 0 for anything the user clearly does not have.
- One entry per distinct workload the user describes. If they describe a single workload, return one line.
- Never invent workload lines the user did not describe.
- Output raw JSON only. No markdown fences, no commentary.
```

## 2. User prompt (template + example)

Template:

```text
Extract the workload lines from this description:

{description}
```

Example user message:

```text
Extract the workload lines from this description:

We run a support chatbot on gpt-6.2-sol, about 200k requests a month, each with a 3k-token system prompt and roughly 1k tokens of user context in, 400 tokens out. Quality has to stay high. We also have an overnight job that classifies tickets and could wait a day.
```

## 3. Output schema and validation

The route (`src/app/api/intake/route.ts`) calls the model with
`temperature: 0`, `max_tokens: 1500`, and `response_format: { type:
"json_object" }`, then runs the raw text through a hand-written validator
(`src/lib/intake/schema.ts`) before anything reaches the UI:

- Top level must be an object with a `lines` array (1–10 entries) and an
  optional `notes` array of strings.
- Every field must be `{ value, inferred }` with the correct type:
  - `modelId` must be one of the 21 ids in the pricing catalog (injected into
    the prompt from `MODELS`, so the model can only pick ids the engine knows).
  - `taskType` / `qualityRequirement` must be from the allowed enums.
  - Numbers must be finite, non-negative, and within bounds (shares in 0..1,
    token counts ≤ 10M, requests ≤ 10B).
- Any violation returns HTTP 502 with a list of per-field error messages, and
  the UI falls back to the manual form. The tool never breaks when the AI
  misbehaves — that is an explicit assignment requirement.

Validation is covered by 10 unit tests in `src/lib/intake/schema.test.ts`
(well-formed input, missing notes, out-of-range shares, missing `inferred`
flags, unknown model ids, line cap, etc.).

## 4. Design decisions

- **The model never computes costs.** Pricing data is deliberately *not* in
  the prompt. Savings come only from the deterministic engine, so numbers are
  reproducible and testable. The LLM's job is language → structured fields.
- **`{ value, inferred }` per field.** The review UI shows amber "inferred"
  badges so users can see exactly what the model guessed. This is the
  "review before it counts" pattern: extracted values are shown and editable
  before they feed the cost calculation.
- **Model list injected from the catalog.** If a model is added or removed in
  `models.ts`, the prompt and the validator update automatically.
- **Graceful degradation.** If the API key is missing, the provider is down,
  or the output fails validation, the user sees a clear message and the manual
  form still works. "The tool must still work with the AI turned off."

## 5. What didn't work

- **Asking for markdown-fenced JSON.** Early drafts of the prompt said "return
  JSON in a code block"; the model sometimes wrapped output in ``` fences or
  added a sentence before the block, which broke `JSON.parse`. Fixed by
  demanding raw JSON only and using the provider's `json_object` response
  format.
- **Letting the model pick free-text model names.** The first version asked
  for the model's display name ("Claude Sonnet 5.5"), which produced near-miss
  strings ("Sonnet 5.5", "claude-sonnet") that didn't match the catalog.
  Switching to an injected allow-list of ids made validation strict and the
  mapping exact.
- **A single `inferred` flag for the whole line.** Initially the model marked
  the entire line inferred or not, which hid the fact that e.g. the request
  count was stated but the prefix share was guessed. Per-field flags fixed
  this.
- **Prompting for savings estimates.** An earlier experiment asked the model
  to also suggest which model is cheaper. It hallucinated prices that
  contradicted the catalog. Removed entirely — the engine owns all math.