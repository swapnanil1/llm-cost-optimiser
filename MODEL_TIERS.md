# Model quality tiers

The calculator uses a single catalog tier for each model. A task can raise the minimum tier. The user can raise it further. The model picker compares list costs only after applying that minimum. The tiers are estimates based on provider positioning and intended use. No model has been evaluated on a visitor's own requests.

## How tasks change eligibility

| Task | Cheapest that works | Good enough | Must stay frontier | What to check before switching |
|---|---|---|---|---|
| Chat | Budget | Mid | Frontier | Resolution rate, escalation and tone |
| Classification or extraction | Budget | Mid | Frontier | Exact match, schema validity and rare classes |
| Summarisation | Budget | Mid | Frontier | Omitted facts and invented statements |
| Code generation | Budget | Mid | Frontier | Passing tests and changes outside the request |
| RAG or Q&A | Budget | Mid | Frontier | Support for each answer in retrieved text |
| Agentic or multi-step | Frontier | Frontier | Frontier | Successful completion and correct tool calls |

The first five tasks share the same minimum because task labels alone do not measure difficulty. The table gives the lowest eligible tier. Higher tiers also qualify. A mid-tier model can win on cost if its input and output mix is cheaper.

For multi-step work, an incorrect tool call can change every subsequent step. I chose a frontier floor as a precaution. [Terminal-Bench](https://www.tbench.ai/leaderboard/terminal-bench/2.0) illustrates why complete task outcomes matter. It measures agent configurations, so a score cannot establish a universal cutoff for a standalone model.

## Model placements

Sources reviewed on 2026-12-22. Each row applies to the tasks above where that tier is eligible.

| Provider | Placement and rationale |
|---|---|
| Anthropic | [Claude model descriptions and pricing](https://platform.claude.com/docs/en/about-claude/pricing) position Fable 5.2 for demanding reasoning and long-running agents (frontier) and Haiku 5.5 for high-throughput classification (budget). Opus 5.5 and Sonnet 5.5 are older general-purpose options. Grouping both as mid is a conservative choice for a cost comparison. |
| OpenAI | [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) is the flagship (frontier). [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) balances price and performance (mid). [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) targets focused high-volume work (budget). |
| Google | [Gemini Carbon](https://aistudio.google.com/docs/pricing#gemini-4-carbon) targets complex reasoning and autonomous work (frontier). [3.1 Pro](https://aistudio.google.com/docs/pricing#gemini-3.1-pro-preview) is the older reasoning option (mid). [3.8 Flash](https://aistudio.google.com/docs/pricing#gemini-3.8-flash) and [2.5 Flash-Lite](https://aistudio.google.com/docs/pricing#gemini-2.5-flash-lite) are throughput-oriented choices (budget). Carbon replaces Argon in new estimates. Saved snapshots retain their original model names. |
| Mistral | The [model catalog](https://docs.mistral.ai/getting-started/models) and [rates](https://docs.mistral.ai/inference/pricing) inform the placement of Large 4 as a general-purpose mid option and 5 Nano and 5 Flash as budget options. Flash may perform above that tier on coding tasks. |
| DeepSeek | [DeepSeek's API catalog](https://api-docs.deepseek.com/quick_start/pricing/) lists Pro and Flash. V4 Pro is the mid option and V4.1 Flash the budget option. The distinction is a working assumption based on their product roles. The calculation uses off-peak rates. |
| Hosted open weights | [Groq](https://console.groq.com/docs/models) hosts GPT OSS 120B and 20B, and [lists Llama 3.3 70B](https://home.cloud.groq.io/pricing). [Together](https://www.together.ai/pricing) hosts DeepSeek V4.1 Flash 1214 and Qwen3.5 9B. They form a separate routing pool. Hosting and model size alone do not establish equivalent quality. |

## Routing and upgrades

The routing scenario assumes 70% of requests are short, repetitive tasks and keeps 30% on the selected model for harder work. This illustrative split makes the impact of routing visible for a mixed workload. It is unmeasured and may overstate savings. Validate it with a labeled sample and include the cost of classification before acting. All frontier-only lines skip routing.

When the current model falls below the minimum, the engine selects the least expensive eligible model. A quality upgrade may cost more or less. The report counts the difference once and labels net increases as extra cost.
