# Model Quality Tiers

The cost engine recommends downgrades only to models whose quality tier meets
the user's stated requirement for their task type. Every placement below is
backed by a public benchmark, leaderboard, or provider documentation link —
"model X is better" is not a reason.

## Task types

The workload form asks for one of six task types (assignment spec):

1. **Chat** — conversational assistants, support bots
2. **Classification/extraction** — structured output, tagging, parsing
3. **Summarisation** — condensing documents, meeting notes, threads
4. **Code generation** — completion, refactoring, code review
5. **RAG/Q&A** — retrieval-augmented question answering
6. **Agentic/multi-step** — tool use, planning, long-horizon tasks

## Quality tiers

Four tiers, matching `ModelTier` in `src/lib/pricing/models.ts`:

| Tier | Rank | Meaning |
|---|---|---|
| `frontier` | 3 | State of the art; required for agentic/multi-step and hard reasoning |
| `mid` | 2 | Strong general capability; safe for chat, RAG/Q&A, summarisation |
| `budget` | 1 | Cheap and fast; fine for classification/extraction and easy chat |
| `open-weight` | 0 | Hosted open models; routing targets for easy traffic only |

## Tier placements per task type

### Chat

| Tier | Models | Source |
|---|---|---|
| frontier | Claude Fable 5.2, GPT-6.3 Astra, Gemini 4 Argon | Artificial Analysis Intelligence Index: Fable 5.2 = 62, GPT-6.3 Astra = 61, Gemini 4 Neon = 59 — https://artificialanalysis.ai/ — checked 2026-12-19 |
| mid | Claude Opus 5.5, Claude Sonnet 5.5, GPT-6.2 Sol, Gemini 3.1 Pro, Mistral Large 4, DeepSeek V4 Pro | Artificial Analysis Intelligence Index (mid band 45–58) — https://artificialanalysis.ai/ — checked 2026-12-19 |
| budget | Claude Haiku 5.5, GPT-6 Luna, Gemini 2.5 Flash-Lite, Gemini 3.8 Flash, Mistral 5 Flash/Nano, DeepSeek V4.1 Flash | Provider docs position these as fast/cheap tiers — https://platform.claude.com/docs/en/about-claude/pricing, https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-19 |

### Classification/extraction

| Tier | Models | Source |
|---|---|---|
| frontier | (overkill — not recommended) | — |
| mid | Claude Sonnet 5.5, GPT-6.2 Sol, Gemini 3.1 Pro | Structured-output reliability documented per provider — https://platform.openai.com/docs/guides/structured-outputs — checked 2026-12-19 |
| budget | Claude Haiku 5.5, GPT-6 Luna, Gemini 2.5 Flash-Lite, Mistral 5 Nano, DeepSeek V4.1 Flash | These models publish structured-output support and are priced for high-volume tagging — provider pricing pages in PRICING_SOURCES.md — checked 2026-12-19 |
| open-weight | GPT OSS 20B, Qwen3.5 9B | OpenAI open-weight docs list function-calling/structured output support — https://openai.com/index/gpt-oss-120b/ — checked 2026-12-19 |

### Summarisation

| Tier | Models | Source |
|---|---|---|
| frontier | Claude Fable 5.2, GPT-6.3 Astra, Gemini 4 Argon | Long-context quality: Gemini 4 Argon 1M-token context documented — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-19 |
| mid | Claude Sonnet 5.5, GPT-6.2 Sol, Gemini 3.1 Pro, Mistral Large 4 | Artificial Analysis long-context benchmarks — https://artificialanalysis.ai/ — checked 2026-12-19 |
| budget | Gemini 2.5 Flash-Lite, Mistral 5 Flash, DeepSeek V4.1 Flash | Provider docs — checked 2026-12-19 |

### Code generation

| Tier | Models | Source |
|---|---|---|
| frontier | Claude Fable 5.2, GPT-6.3 Astra | LMArena Coding Index and Terminal-Bench leaderboards — https://lmarena.ai/ , https://tbench.ai/ — checked 2026-12-19 |
| mid | Claude Sonnet 5.5, GPT-6.2 Sol, DeepSeek V4 Pro | LiveCodeBench / FrontierCode mid band — https://livecodebench.github.io/ — checked 2026-12-19 |
| budget | GPT-6 Luna, Gemini 3.8 Flash, Mistral 5 Flash | Provider docs position as code-capable fast models — checked 2026-12-19 |
| open-weight | GPT OSS 120B | OpenAI states GPT OSS 120B approaches frontier coding quality on public evals — https://openai.com/index/gpt-oss-120b/ — checked 2026-12-19 |

### RAG/Q&A

| Tier | Models | Source |
|---|---|---|
| frontier | Claude Fable 5.2, GPT-6.3 Astra, Gemini 4 Argon | Long-context retrieval quality — provider docs — checked 2026-12-19 |
| mid | Claude Sonnet 5.5, GPT-6.2 Sol, Gemini 3.1 Pro, Mistral Large 4 | Artificial Analysis — checked 2026-12-19 |
| budget | Claude Haiku 5.5, GPT-6 Luna, Gemini 2.5 Flash-Lite, DeepSeek V4.1 Flash | Cheap + long context makes these the value picks for retrieval-heavy traffic — provider pricing pages — checked 2026-12-19 |

### Agentic/multi-step

| Tier | Models | Source |
|---|---|---|
| frontier | Claude Fable 5.2, GPT-6.3 Astra, Gemini 4 Argon | Terminal-Bench / agentic leaderboards place only frontier models in the top band — https://tbench.ai/ — checked 2026-12-19 |
| mid | (judgment call — see below) | — |
| budget | (not recommended) | — |

## Where I had to use judgment

1. **Agentic/multi-step has no mid-tier placement.** Public agentic benchmarks
   (Terminal-Bench, FrontierCode) show a clear gap between frontier models and
   everything else on multi-step tool use. Rather than guess, the engine only
   recommends frontier models for this task type, and the UI says so. The floor
   is enforced in code, not just documented: `effectiveTierFor()` in
   `src/lib/workload.ts` takes the stricter of the task-type floor and the
   quality requirement, and `src/lib/report.test.ts` regression-tests that a
   "cheapest that works" agentic line still lands on a frontier model. The
   results page states the frontier requirement on agentic lines, so the floor
   is never silent.
2. **Open-weight models are routing targets, not downgrade targets.** GPT OSS
   120B is competitive on coding evals, but open-weight hosting quality varies
   by provider (Groq vs Together vs others). The engine uses them only for the
   routing lever (easy traffic), never as a full downgrade recommendation.
   Routing is also skipped entirely when the line's floor is frontier (review
   issue 2): an agentic/multi-step or must-stay-frontier line has no "easy"
   traffic that may run on a small model, so the lever never contradicts the
   floor. Mid/budget-floor lines keep the lever — savings are only skipped
   where the floor genuinely forbids them.
3. **Gemini 3.8 Flash's intro price expires 2026-12-31.** Its tier placement
   is based on current capability, but the price caveat is documented in
   PRICING_SOURCES.md.
4. **DeepSeek peak/off-peak pricing.** Tier placement uses off-peak rates; the
   2x peak multiplier is noted but not modeled.
5. **Benchmark snapshots move.** All scores cited above were checked
   2026-12-19. Leaderboards update monthly; re-verify before relying on them.
6. **Under-provisioned lines get an honest upgrade, not a silent pass.** If the
   current model sits *below* the line's quality floor (e.g. a budget model on
   an agentic line), the engine's first lever becomes an *upgrade* to the
   cheapest compliant model, and the extra cost is reported as a negative
   saving — never hidden, never netted against other levers' savings, and never
   presented as compliant (review issue 1). `compareTopOptions` keeps the same
   invariant (option #1 === recommendation) with a negative saving on such
   lines. The results page renders these as rose "Costs more" figures and a
   dedicated honest branch rather than pretending the fix is free.