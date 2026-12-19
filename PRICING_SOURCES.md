# Pricing Sources

All prices are per 1M tokens (input / output) in USD. Every entry cites the
official source and the date it was checked. Prices change frequently — this
list is the single source of truth for `src/lib/pricing/models.ts`.

Format: `- <model>: input $X / output $Y per 1M tokens — <URL> — checked YYYY-MM-DD`

## Anthropic

- Claude Fable 5.2: input $8 / output $40 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-19
- Claude Opus 5.5: input $4 / output $20 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-19
- Claude Sonnet 5.5: input $2 / output $10 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-19
- Claude Haiku 5.5: input $0.10 / output $0.50 per 1M tokens (prompts ≤100K; $0.50/$2.50 above) — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-19

Caching: 5m cache write 1.25x, 1h write 2x, read 0.1x (0.05x for Opus/Sonnet 5.5, 0.025x for Fable 5.2). Batch API: 50% off.

## OpenAI

- GPT-6.3 Astra: input $8 / output $40 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked 2026-12-19
- GPT-6.2 Sol: input $2 / output $10 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked 2026-12-19
- GPT-6 Luna: input $0.10 / output $0.50 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked 2026-12-19

Caching: cached input ≈10% of input price; 30m write 1.25x; 12h write 2.5x. Batch: 50% off. GPT-6 family: prompts >272K input tokens pay "Long" rates (2x).

## Google Gemini

- Gemini 4 Argon: input $4 / output $20 per 1M tokens (rates doubled from $2/$10 on 2026-12-01) — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-19
- Gemini 3.1 Pro: input $2 / output $12 per 1M tokens (prompts ≤200K; $4/$18 above 200K) — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-19
- Gemini 2.5 Flash-Lite: input $0.10 / output $0.40 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-19
- Gemini 3.8 Flash: input $0.75 / output $3.75 per 1M tokens (introductory price through 2026-12-31; $1.50/$7.50 from 2027-01-01) — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-19

Caching: implicit caching only (no explicit cache writes); cached input ≈5% of input. Batch API: 50% off.

## Mistral

- Mistral Large 4: input $0.70 / output $2.10 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked 2026-12-19
- Mistral 5 Flash: input $0.21 / output $0.60 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked 2026-12-19
- Mistral 5 Nano: input $0.105 / output $0.30 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked 2026-12-19

Cached input: $0.07 / $0.025 / $0.0125 respectively. Batch: 50% off.

## DeepSeek

- DeepSeek V4 Pro: input $0.66 / output $1.98 per 1M tokens (off-peak cache-miss; peak hours are 2x) — https://api-docs.deepseek.com/quick_start/pricing/ — checked 2026-12-19
- DeepSeek V4.1 Flash: input $0.15 / output $0.60 per 1M tokens (off-peak cache-miss; peak is 2x) — https://api-docs.deepseek.com/quick_start/pricing/ — checked 2026-12-19

Cache-hit input: $0.022 (Pro) / $0.003 (Flash) off-peak. Peak hours: 01:00–04:00 and 06:00–10:00 UTC, Mon–Fri. Note: deepseek.com/en/platform shows slightly different flat rates; the API docs page is treated as authoritative.

## Open-weight hosts

- GPT OSS 120B (Groq): input $0.33 / output $0.71 per 1M tokens — https://console.groq.com/docs/models — checked 2026-12-19
- GPT OSS 20B (Groq): input $0.17 / output $0.36 per 1M tokens — https://console.groq.com/docs/models — checked 2026-12-19
- Llama 3.3 70B (Groq): input $0.59 / output $0.79 per 1M tokens — https://home.cloud.groq.io/pricing — checked 2026-12-19
- DeepSeek V4.1 Flash 1214 (Together): input $0.24 / output $0.96 per 1M tokens — https://www.together.ai/pricing — checked 2026-12-19
- Qwen3.5 9B (Together): input $0.17 / output $0.25 per 1M tokens — https://www.together.ai/pricing — checked 2026-12-19

## Caveats & assumptions

- **Groq Llama pricing**: console.groq.com/docs/models now tags Llama 3.1 8B and 3.3 70B as "Enterprise — Contact Sales" with no public per-token price. The $0.59/$0.79 figure comes from Groq's older on-demand pricing page (home.cloud.groq.io/pricing). Treated as indicative; flagged in the UI-adjacent docs.
- **DeepSeek peak/off-peak**: the engine uses off-peak rates and notes the 2x peak multiplier rather than modeling time-of-day scheduling.
- **Gemini 3.8 Flash intro price**: valid through 2026-12-31 only. If the app is used after that date the rate doubles to $1.50/$7.50.
- **Cache-write surcharges** (Anthropic 1.25x/2x, OpenAI 1.25x/2.5x) are NOT modeled in the baseline savings estimate; only cache-read savings are counted, which is conservative for short-lived workloads and optimistic for cache-heavy ones. Documented in BUILD_LOG.md.
- **Batch discount** is applied uniformly at 50% because all five major providers publish the same rate.