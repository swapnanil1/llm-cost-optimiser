# What happens when you click Analyze?

I wanted to be able to check a bill even if I ran out of API credits. If you enter the numbers yourself, your browser has everything it needs. The server comes into the picture when you ask it to fill in the form, save a report or take your contact details.

```mermaid
flowchart TD
  A[Description] --> B[POST /api/intake]
  B --> C[Validate AI output]
  C --> D[Review and edit workload]
  M[Manual input] --> D
  D <--> L[Browser localStorage]
  D --> E[Calculate in browser]
  E --> F[Private preview]
  F -->|Create link or email| G[POST /api/reports]
  G --> H[Validate and recompute on server]
  H --> I[(reports)]
  I --> J[Read-only report and preview image]
  F -->|Call or alert signup| K[POST /api/leads]
  G -->|Email requested with report ID| K
  K --> N[(leads)]
  N --> O[(report_deliveries)]
  I --> O
  O -->|Report email only| P[Resend]
```

## From a description to a bill

Say you run a chatbot during the day and tag the day's tickets overnight. You can describe both in the same text box. The [intake route](src/app/api/intake/route.ts) asks for separate lines. It checks the answer against the schema and passes the estimated fields back to the form. If the model guessed how many tokens a tag takes, you can correct it before calculating.

The [editor](src/app/analyze/page.tsx) keeps your draft in local storage. It took me a couple of goes to get the distinction between editing and calculating right. Accepting the suggestions fills in the form. Analyze calculates the bill. Change a field afterwards and the old result disappears.

[The report code](src/lib/report.ts) checks each line and works out the minimum model tier from the task and quality requirement. The [cost engine](src/lib/cost-engine/engine.ts) then does the following for each line.

1. Price the workload on the model you're using today.
2. Find the cheapest model that meets the minimum. This can mean paying more.
3. Price repeated input at the selected model's cache rate. Apply eligible batch pricing to the share that can wait. In this example that might be all the tags and none of the replies.
4. Try routing the assumed easy share to a smaller model if the quality requirement allows it. Keep the change only when it saves money.
5. Apply Meterline's assumed 20% discount to what's left.

I keep the difference at each step so you can check the chart against the total.

## Why I used Next.js and Supabase

I needed the same calculation in two places. React uses it to give you an immediate preview. A Next.js route runs it again when you save, so somebody editing a request in their browser can't choose the total that goes into a public link. Both import the same TypeScript functions. Next.js also handles the report page and its social image. I used Tailwind to keep the layout rules close to the components.

I chose PostgreSQL because I needed to handle things like two requests trying to spend the last few cents at once. Supabase hosts it and lets me use database constraints and functions for that. The [database client](src/lib/db/server.ts) with the secret key runs on the server. Browser roles have no direct access to these tables.

## How a link keeps showing the original amount

The [share panel](src/components/ShareReport.tsx) sends the workload and a random request ID to the reports route. If the network drops after a save, retrying with the same ID gets the existing link back. I store the computed figures, calculation date and pricing version together in `reports`. Opening the link reads that copy, even after I change the price list.

Anybody with the URL can see the models, volumes and costs. The page asks search engines to skip it, but the URL itself gives access. The original description and contact details stay out of the snapshot.

For [signups](src/app/api/leads/route.ts), I use the email address and the kind of request together to identify a lead. A person can ask for a call and also request a report. A call or price alert signup records interest only. The `report_deliveries` table links a lead to each report they want emailed.

## What happens if the email takes too long?

I save the association before contacting Resend. The server builds the link from `APP_URL` and the saved ID. If you leave the origin set to localhost, the link will point at the recipient's own machine.

After eight seconds I stop waiting for Resend. A timeout leaves me with a question. Did the email go out? I reuse the same [idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys) for that lead and report on retry. Once I've recorded acceptance I skip further sends. The database stops retries after 23 hours for an uncertain delivery, inside the provider's 24-hour window. A receipt confirms acceptance. I checked my inbox separately.

The [setup instructions](README.md#environment-and-deployment) cover both migrations. The second adds delivery tracking and shared counters. The build exposes the email mode to the browser. With the test sender, visitors see a notice and a collapsed owner form. With no credentials the form is hidden. Visitors can still copy a saved link or open a draft in their own mail app. That draft contains a subject and the URL and creates no lead.

## How I limit requests and spend

| Endpoint | Maximum JSON body | Shared ten-minute limit |
|---|---:|---:|
| AI extraction | 24 KiB and 4,000 description characters | 5 per IP |
| Save report | 32 KiB and 10 lines | 20 per IP |
| Lead capture | 4 KiB | 10 per IP and 3 per recipient for report emails |

I count bytes as the body arrives. On Vercel I use its [forwarding header](https://vercel.com/docs/headers/request-headers). Elsewhere requests share a local bucket. PostgreSQL stores hashed identifiers and checks a fixed window against database time. Requests can bunch up on either side of a boundary. Lead capture has an extra sliding window in the server process. If the shared checks fail, the API returns 503. You can still calculate manually.

I count an intake submission once against its IP limit. With both keys available the description goes to Gemini first. A timeout, throttle, recognised key error, server error or invalid extraction can send the same description to OpenAI. Each provider gets one attempt of up to ten seconds. I skip missing keys. After a throttle or recognised credential error that server instance skips the provider for a minute.

The spending check runs before **each** attempt. The database reserves the amount against a shared $5 allowance per UTC day. I round this estimate up to whole millionths of a dollar.

```text
input rate × (serialized UTF-8 request bytes + 1,024) + output rate × 1,500
```

The extra input allowance covers message framing. The output limit is 1,500 tokens. The [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) rates are $0.25 input and $1.50 output including thinking. The [GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini) rates are $0.15 and $0.60. Endpoints, models and rates are fixed in `src/lib/intake/guard.ts`. Even a timed-out attempt keeps its reservation.

I use a dedicated budget for this app. Other software using the same key can still run up charges outside that counter. Changing providers means checking the prices again.

## What I'd change at 10,000 reports a day

I'd start by timing the slowest saves and checking database connections, lock waits on the budget counter and how often we turn down AI requests. At $5 a day I'd expect quite a few people to need the manual form.

I'd cache the read-only pages and social cards by report ID, then move email into a queue with limited retries and delivery webhooks. I'd also expire old counters, decide how long to keep leads and reports, and give people a way to revoke a link and clear its cached copies. Before raising any limits I'd test a burst of requests arriving together.
