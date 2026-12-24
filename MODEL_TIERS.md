# How I decide which models to show

If I ask for the cheapest model for a coding task, there's a fairly big difference between completing a line of code and letting an agent make changes across a repo. I ran into that distinction working on this project. I wanted the calculator to take it into account even if somebody picked the cheapest setting.

I give each model a tier in the [catalog](src/lib/pricing/models.ts). Then I take the stricter of the quality level you chose and the minimum for the task. The calculator compares the monthly cost of the models that qualify at your actual mix of input and output tokens.

## What qualifies for each task

| Task | Cheapest that works | Good enough | Must stay frontier | What to check before switching |
|---|---|---|---|---|
| Chat | Budget | Mid | Frontier | Resolution rate, escalation and tone |
| Classification or extraction | Budget | Mid | Frontier | Exact match, schema validity and rare classes |
| Summarisation | Budget | Mid | Frontier | Omitted facts and invented statements |
| Code generation | Budget | Mid | Frontier | Passing tests and changes outside the request |
| RAG or Q&A | Budget | Mid | Frontier | Support for each answer in retrieved text |
| Agentic or multi-step | Frontier | Frontier | Frontier | Successful completion and correct tool calls |

For the first five rows, I'd rather let you decide how demanding your workload is. A short classification request might be tagging a support ticket or deciding which cases need urgent human review. The label alone doesn't tell me the cost of getting it wrong.

For a multi-step agent I keep the minimum at frontier. Get the first tool call wrong and every step after that can be working with the wrong information. [Terminal-Bench](https://www.tbench.ai/leaderboard/terminal-bench/2.0) is a useful example of measuring whether an agent finishes a task. The scores depend on the whole setup. Using frontier as the cutoff is my judgement.

## Where I put each model

I reviewed these sources on 2026-12-22. I've used the providers' descriptions to make a shortlist. I haven't run these models against your own requests.

| Provider | Placement and rationale |
|---|---|
| Anthropic | [Claude model descriptions and pricing](https://platform.claude.com/docs/en/about-claude/pricing) position Fable 5.2 for demanding reasoning and long-running agents (frontier) and Haiku 5.5 for high-throughput classification (budget). Opus 5.5 and Sonnet 5.5 are older general-purpose options. Grouping both as mid is a conservative choice for a cost comparison. |
| OpenAI | [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) is the flagship (frontier). [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) balances price and performance (mid). [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) targets focused high-volume work (budget). |
| Google | [Gemini Carbon](https://aistudio.google.com/docs/pricing#gemini-4-carbon) targets complex reasoning and autonomous work (frontier). [3.1 Pro](https://aistudio.google.com/docs/pricing#gemini-3.1-pro-preview) is the older reasoning option (mid). [3.8 Flash](https://aistudio.google.com/docs/pricing#gemini-3.8-flash) and [2.5 Flash-Lite](https://aistudio.google.com/docs/pricing#gemini-2.5-flash-lite) are throughput-oriented choices (budget). Carbon replaces Argon in new estimates. Saved snapshots retain their original model names. |
| Mistral | The [model catalog](https://docs.mistral.ai/getting-started/models) and [rates](https://docs.mistral.ai/inference/pricing) inform the placement of Large 4 as a general-purpose mid option and 5 Nano and 5 Flash as budget options. Flash may perform above that tier on coding tasks. |
| DeepSeek | [DeepSeek's API catalog](https://api-docs.deepseek.com/quick_start/pricing/) lists Pro and Flash. V4 Pro is the mid option and V4.1 Flash the budget option. The distinction is a working assumption based on their product roles. The calculation uses off-peak rates. |
| Hosted open weights | [Groq](https://console.groq.com/docs/models) hosts GPT OSS 120B and 20B, and [lists Llama 3.3 70B](https://home.cloud.groq.io/pricing). [Together](https://www.together.ai/pricing) hosts DeepSeek V4.1 Flash 1214 and Qwen3.5 9B. They form a separate routing pool. Hosting and model size alone do not establish equivalent quality. |

## Where the 70% comes from

I picked 70% to show what might happen if most of a team's requests were short and repetitive. Imagine 70 routine tickets and 30 that need more judgement. The routing step prices the first 70 on the cheapest open-weight option and keeps the other 30 on the selected model. It skips frontier-only workloads and only counts a saving if the combined bill falls.

I don't know what percentage of your traffic is actually easy. I'd label a sample, compare both models on those requests and include the cost of deciding where each request goes before using this figure in a budget.

## How an upgrade can save money

Sometimes the current model falls below the required tier. I still compare the cheapest qualifying option with today's bill. A long prompt surcharge can make a lower-tier model more expensive. That's why the report shows the direction of the price change separately from the word "upgrade".
