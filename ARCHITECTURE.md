# How a workload becomes a report

A visitor can calculate a bill without an account, a database connection, or an AI key. The browser sends data to the server only when the visitor requests extraction, sharing or a signup.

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

## Code walkthrough

1. `src/app/analyze/page.tsx` connects the intake and manual forms. The visitor can replace the draft with suggested values, edit them, then click Analyze. Changing the draft hides stale results.
2. `src/lib/report.ts` validates each line and converts its quality and task into a minimum tier. `src/lib/cost-engine/engine.ts` prices the original workload, selects an eligible model and applies caching, eligible batch pricing, routing and the 20% commitment discount in sequence. Each contribution measures the change from the previous step.
3. `src/components/ShareReport.tsx` creates one link for either sharing or emailing. A retry reuses the same random request ID. Only the validated workload goes to the reports endpoint. The server recomputes the figures using the shared TypeScript code. It ignores submitted totals and contact details.
4. `src/lib/db/server.ts` uses a server-only Supabase client. The reports table stores a dated snapshot and the pricing version. The report page reads that snapshot so a future price change cannot rewrite an old estimate. Anyone who receives the URL can see models, volumes and costs. A no-index tag discourages indexing but does not restrict access.
5. `src/app/api/leads/route.ts` validates the email and optional profile. The unique pair of email and signup kind keeps call requests, price alerts and report delivery separate. A report email also requires an existing report ID. Each lead can have many reports, joined by `report_deliveries`. The two other signup types record interest only.

## Why this stack

Next.js keeps the React form, metadata routes and server APIs in one TypeScript repository. Shared calculation code prevents drift between a preview and a saved report. Tailwind keeps the layout close to the components. PostgreSQL provides unique constraints and atomic counters across processes. Supabase hosts it so this app does not need to run a separate database service. Direct table access is denied to browser roles.

## Database setup and email retries

Apply the SQL in `supabase/migrations` in filename order. An existing Phase 2 database needs only `20261222000000_delivery_limits.sql`. Configure the environment using `.env.example`. Keep privileged keys server-side. Restart the local server when settings change.

The second migration adds delivery status and timestamps to the existing join table, plus a usage counter table. A new email request starts pending. The app saves the report and association before it calls Resend. The server builds the URL from APP_URL and the report ID. A localhost URL will only work on a machine running the app.

The email request times out after eight seconds. A receipt from Resend means accepted for delivery. Inbox arrival needs a separate check. A failed attempt leaves the link available to copy. An explicit retry reuses the same [Resend idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys) for the lead and report. A recorded acceptance suppresses later sends. The database stops ambiguous retries after 23 hours, before the provider's 24-hour window expires.

## Limits and failure behavior

| Endpoint | Maximum JSON body | Shared ten-minute limit |
|---|---:|---:|
| AI extraction | 24 KiB and 4,000 description characters | 5 per IP |
| Save report | 32 KiB and 10 lines | 20 per IP |
| Lead capture | 4 KiB | 10 per IP and 3 per recipient for report emails |

The server counts bytes while reading the stream. For Vercel it uses the [platform forwarding header](https://vercel.com/docs/headers/request-headers). Other environments share one local bucket until a trusted proxy is configured. The SQL function stores hashed subjects and uses database time in fixed windows. Boundary bursts are possible. Lead capture also checks a process-local sliding window. If shared checks cannot run, protected requests return 503 and manual calculations remain available.

AI intake checks the IP once per submission. With both keys configured the server sends the description to Gemini first. It can send the same description to OpenAI after a provider timeout, quota or credential failure, server error or invalid extraction. Each provider gets at most one attempt with a ten-second timeout. Missing keys are skipped. A warm server instance skips a provider for 60 seconds after a throttle or recognized credential error. This cooldown is local to that instance. Manual entry always works.

Before each attempt the database atomically reserves whole microdollars against one $5 UTC-day limit. A failed budget or database check stops the request immediately. The reservation rounds up the following estimate using standard text prices in USD per million tokens.

```text
input rate × (serialized UTF-8 request bytes + 1,024) + output rate × 1,500
```

The extra input allowance covers message framing. The output limit is 1,500 tokens. The [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) rates are $0.25 input and $1.50 output including thinking. The [GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini) rates are $0.15 and $0.60. Endpoints, models and rates are fixed in `src/lib/intake/guard.ts`. Even a timed-out attempt keeps its reservation.

This is an application reservation limit at the documented rates. Use a dedicated key, verify provider-side restrictions separately and update rates before changing models. Other applications using the same key are outside this counter.

## Scaling to 10,000 reports a day

Keep immutable report reads and social images cacheable by report ID. Move email work to a durable queue with bounded retries and delivery webhooks. Monitor p95 save latency, mail failures, database connection usage, counter contention and AI budget denials. Partition or expire old counters on a schedule. Set a retention policy for reports and leads, and add revocation for shared links. Load-test bursts before increasing limits. A fixed $5 AI budget may require a larger share of manual entry at that volume.
