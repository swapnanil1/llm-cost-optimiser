# LLM Cost Optimizer

[Try the live calculator](https://llm-cost-optimiser-one.vercel.app/analyze) · [Watch the captioned demo](docs/demo.mp4) · [Architecture](ARCHITECTURE.md) · [Tests](TESTS.md)

I built this for developers and founders who look at their monthly LLM bill and wonder how much of it they could realistically cut. You can split the bill by task, compare models and send your team a link showing how much each change would save.

The [59-second walkthrough](docs/demo.mp4) runs through a real Gemini extraction on my local production build. It's captioned. If GitHub doesn't preview the video, download the MP4.

## What the calculator covers

I use a mix of local and hosted models myself. This calculator covers metered API calls. If you pay for a coding subscription as well, leave that fixed fee out when you compare the result to your statement.

## Try the support chatbot

1. [Open the calculator](https://llm-cost-optimiser-one.vercel.app/analyze) and pick **Support chatbot**. If the AI request fails, you can still load the sample without AI.
2. Check the fields, choose **Replace form with these values** and edit anything you want to change.
3. Click **Analyze my workload**. You can get to the report without an account or an email address.

![The three presets and the form for 80,000 monthly chats](docs/screenshots/workload.png)

Here's how I'd check the first number on the screen. Each of those 80,000 chats averages 2,000 tokens in and 400 out. At the sample model's rates I get $1,280 for input (160 million tokens at $8 per million) and another $1,280 for output (32 million at $40). That's **$2,560 a month**.

![The support estimate and the options to share a link or request a call](docs/screenshots/savings.png)

So how does it get down to $48? Most of the difference comes from switching models. The cheapest eligible option comes to about $169 at list price. Caching and routing bring that down to about $60. The last $12 comes from Meterline's assumed 20% discount. There's no batch saving because the person waiting for a reply needs it now.

![A breakdown of savings and three model options at the same volume](docs/screenshots/options.png)

I'd try the cheaper model on some of the hardest tickets before making a switch. The [tiers](MODEL_TIERS.md) are my judgement calls. You can also check the [prices](PRICING_SOURCES.md) and [prompts](PROMPTS.md).

### Sharing a report

**Create public link** saves a copy anyone with the URL can open. It shows models, traffic and costs. Your original description and contact details stay out of it.

I'm using a [Resend test sender](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), so automatic delivery is limited to my account. Use **Copy link** or **Open in email app** to send the link yourself. I added that option after recording the video. The sharing screenshot shows the updated local build. I captured the editor and comparison on the live site.

### Check a flat-fee client contract

A developer I spoke to charges schools a fixed monthly fee and covers the AI bill himself. If that's how you work, try entering just one client's traffic. Make a note of the monthly cost, double the request count and run it again.

Say the client pays $200 and their API calls cost $45. You've got $155 left before hosting and other expenses. Double the calls at the same rates and you're down to $110. You can do this without entering the client's name or any of their messages.

## Quick start

Use Node.js 22 and npm, matching CI. From a fresh checkout run

```sh
npm ci
cp -n .env.example .env.local
npm run dev
```

Open [the local editor](http://localhost:3000/analyze). The copy command preserves any existing local environment file. Manual editing, local persistence and cost calculations work with blank credentials.

### Environment and deployment

For the full flow, create a Supabase project. Run [the initial migration](supabase/migrations/20261219000000_init.sql) followed by [delivery and usage limits](supabase/migrations/20261222000000_delivery_limits.sql) in its SQL editor. AI intake also needs this database for rate and budget checks.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public key for the Supabase client and session helpers |
| `SUPABASE_SECRET_KEY` | Server-only database writes, reads and usage reservations |
| `APP_URL` | Canonical origin for report links, e.g. `http://localhost:3000` locally |
| `GEMINI_API_KEY` | Primary text extraction |
| `INTAKE_LLM_API_KEY` | OpenAI fallback, also works alone |
| `RESEND_API_KEY` | Transactional report email |
| `EMAIL_FROM` | Sender on a [verified domain](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) for external delivery |

### Deploy on Vercel

1. Import the GitHub repo, use the Next.js preset and leave the project root at the top of the repository.
2. Add the production values from the table above. Keep the secret keys on the server. For email to external recipients, use a sender on a domain you've verified in Resend.
3. Deploy `main`. Check that `APP_URL` matches the final HTTPS origin. Rebuild after changing the domain or sender configuration.
4. Run a sample and open the saved URL in a private window. If you've set up delivery, check that the link in your inbox opens the same report.

I use the same checks locally as CI.

```sh
npm run lint && npm run typecheck && npm run build && npm test
```

After a build, `npm start` runs the production server locally.

## Decisions

1. **Where to use AI.** I find it useful for turning a couple of sentences into form fields. I wanted to be able to check the bill with a calculator, so I wrote the maths in TypeScript. The downside is keeping the prices up to date.
2. **One extra click.** A guess of 400 output tokens looks perfectly valid even if all you return is a two-word label. I let you correct guesses before calculating.
3. **Why calculate twice?** You can work through a manual estimate entirely in your browser. When you save, the server spends a little time doing the maths again so nobody can sneak a made-up total into a shared report.
4. **What to save.** I wanted a link you send today to show the same figures next month. I store the result with its pricing version. You'll have to run it again for new prices.
5. **How to pay for retries.** Each AI attempt reserves part of a shared daily allowance before the request goes out. A timeout can use up some of it even if the provider never bills me. I accepted that trade-off to keep concurrent requests within the allowance.

## More about the project

- [How the app works](ARCHITECTURE.md), [test coverage](TESTS.md) and [what I built each day](BUILD_LOG.md)
- [What I learnt](RETRO.md) and [what people told me about their bills](CUSTOMER_CONVERSATIONS.md)
- [Finding the first 100 users](GTM.md), [what a customer might be worth](UNIT_ECONOMICS.md), [what I'd measure](METRICS.md) and [landing page copy](LANDING_COPY.md)
