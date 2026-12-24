# Where I got the prices

When I check a result I start with the number of input and output tokens per request. I multiply each by the monthly request count, divide by a million and apply the two prices below. For the support sample, the input alone works out to 80,000 × 2,000 ÷ 1,000,000 × $8 = $1,280.

I've listed the USD rates per million tokens I used in the [catalog](src/lib/pricing/models.ts) and when I checked them. The rates for filling in the form are listed separately under OpenAI and Google. Those calls count towards the app's own budget.

## Anthropic

- Claude Fable 5.2: input $8 / output $40 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-22
- Claude Opus 5.5: input $4 / output $20 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-22
- Claude Sonnet 5.5: input $2 / output $10 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-22
- Claude Haiku 5.5: input $0.10 / output $0.50 per 1M tokens (prompts ≤100K; $0.50/$2.50 above) — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-22

For a five-minute cache write I found 1.25x the input rate. For an hour it was 2x. I used 0.1x for Haiku reads, 0.05x for Opus and Sonnet 5.5, and 0.025x for Fable 5.2. The batch discount is 50%.

## OpenAI

- GPT-6.3 Astra: input $8 / output $40 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked 2026-12-22
- GPT-6.2 Sol: input $2 / output $10 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked 2026-12-22
- GPT-6 Luna: input $0.10 / output $0.50 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked 2026-12-22

For a request over 272,000 input tokens I use the long prompt columns below. I checked the [standard prices](https://developers.openai.com/api/docs/pricing) on 2026-12-22.

| Model | Cached ≤272K | Input >272K | Output >272K | Cached >272K |
|---|---:|---:|---:|---:|
| Astra | 0.40 | 16 | 60 | 0.80 |
| Sol | 0.10 | 4 | 15 | 0.20 |
| Luna | 0.01 | 0.20 | 0.75 | 0.02 |

The intake fallback uses [GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini) at $0.15 input and $0.60 output per million standard text tokens. Checked 2026-12-23.

## Google Gemini

The primary intake model is [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite). Standard text costs $0.25 per million input tokens and $1.50 per million output tokens including thinking. Checked 2026-12-23.

- Gemini Carbon: input $4 / output $20 per 1M tokens — https://aistudio.google.com/docs/pricing — checked 2026-12-22
- Gemini 3.1 Pro: input $2 / output $12 per 1M tokens (prompts ≤200K; $4/$18 above 200K) — https://aistudio.google.com/docs/pricing — checked 2026-12-22
- Gemini 2.5 Flash-Lite: input $0.10 / output $0.40 per 1M tokens — https://aistudio.google.com/docs/pricing — checked 2026-12-22
- Gemini 3.8 Flash: input $0.75 / output $3.75 per 1M tokens (introductory price through 2026-12-31; $1.50/$7.50 from 2027-01-01) — https://aistudio.google.com/docs/pricing — checked 2026-12-22

For cached input I used $0.20 for Carbon, $0.20 or $0.40 for 3.1 Pro depending on prompt length, $0.01 for 2.5 Flash-Lite and $0.075 for 3.8 Flash. Batch jobs get 50% off.

## Mistral

- Mistral Large 4: input $0.70 / output $2.10 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked 2026-12-22
- Mistral 5 Flash: input $0.21 / output $0.60 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked 2026-12-22
- Mistral 5 Nano: input $0.105 / output $0.30 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked 2026-12-22

I priced cached input at $0.07 for Large 4, $0.025 for 5 Flash and $0.0125 for 5 Nano. I used 50% off for batch jobs.

## DeepSeek

- DeepSeek V4 Pro: input $0.66 / output $1.98 per 1M tokens (off-peak cache-miss; peak hours are 2x) — https://api-docs.deepseek.com/quick_start/pricing/ — checked 2026-12-22
- DeepSeek V4.1 Flash: input $0.15 / output $0.60 per 1M tokens (off-peak cache-miss; peak is 2x) — https://api-docs.deepseek.com/quick_start/pricing/ — checked 2026-12-22

For off-peak cache hits I used $0.022 for Pro and $0.003 for Flash. Peak hours run from 01:00 to 04:00 and 06:00 to 10:00 UTC on weekdays. I went with the API documentation because it separates peak and off-peak traffic. The platform page showed slightly different flat rates.

## Open-weight hosts

- GPT OSS 120B (Groq): input $0.33 / output $0.71 per 1M tokens — https://console.groq.com/docs/models — checked 2026-12-22
- GPT OSS 20B (Groq): input $0.17 / output $0.36 per 1M tokens — https://console.groq.com/docs/models — checked 2026-12-22
- Llama 3.3 70B (Groq): input $0.59 / output $0.79 per 1M tokens — https://home.cloud.groq.io/pricing — checked 2026-12-22
- DeepSeek V4.1 Flash 1214 (Together): input $0.24 / output $0.96 per 1M tokens — https://www.together.ai/pricing — checked 2026-12-22
- Qwen3.5 9B (Together): input $0.17 / output $0.25 per 1M tokens — https://www.together.ai/pricing — checked 2026-12-22

[Groq cache reads](https://console.groq.com/docs/prompt-caching) are half the text input rate for supported models, giving $0.165 and $0.085 per million for GPT OSS 120B and 20B. [Together](https://www.together.ai/pricing) lists $0.0048 per million cache hits for DeepSeek V4.1 Flash 1214. Checked 2026-12-22.

## Where my estimate can be off

- **Groq.** When I checked the model catalog it listed Llama 3.1 8B and 3.3 70B as enterprise options with no public per-token rate. For 3.3 70B I used the older [on-demand price](https://home.cloud.groq.io/pricing) of $0.59 in and $0.79 out. Treat that as an indication until you've checked your own rate.
- **DeepSeek.** I use off-peak pricing for the whole month. If you run jobs during peak hours, those rates can be twice as high. I don't add a second batch saving to the off-peak price.
- **Gemini 3.8 Flash.** I used the introductory rate through 2026-12-31. The published rate from 2027-01-01 is $1.50 in and $7.50 out. Check the catalog before relying on a later estimate.
- **Caching.** I count reads on the repeated part of the prompt. I leave out storage and the cost of writing the cache. That can make the saving look too good if you change the prefix frequently. The write multipliers in my notes were 1.25x and 2x for Anthropic and 1.25x and 2.5x for OpenAI.
- **Batching.** I use 50% off for the eligible share on models that support it. A live chat that needs a reply straight away gets no batch saving.
