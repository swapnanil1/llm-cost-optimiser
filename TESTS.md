# TESTS.md

**Run them:** `npm test` (Vitest). The CI workflow runs the exact same command on every push.

**Why these tests exist:** the cost engine *is* the product's promise — "we will show you
what you could be paying, and we won't lie to you about the savings." The tests are the
evidence that the promise is kept. The assignment requires at least 8 tests (≥5 engine
tests including a proof of no double-counting, ≥2 tests for LLM-output validation).
This repo has **171**, across fourteen files.

| File | Tests | Covers |
|---|---|---|
| `src/components/IntakePanel.test.tsx` | 5 | Each of three sample buttons sends only the sample, preserves the draft and offers valid fallback data. Review requires confirmation. Custom extraction blocks duplicate submissions. |
| `src/lib/email.test.ts` | 4 | Missing configuration, accepted and expired requests, timeout retry, provider and database failures |
| `src/app/api/intake/route.test.ts` | 26 | Body limits, UTF-8, proxy trust, fixed endpoints, Gemini priority, cooldown, key errors, failover, per-attempt budget, IP denial, provenance and invalid output |
| `src/lib/cost-engine/engine.test.ts` | 27 | baseline math, all optimization levers (incl. the honest quality upgrade and its sign-aware wording), no-double-counting proof, determinism, top-3 comparison table, quality-floor enforcement (review issues 1 & 2), input rejection |
| `src/lib/report.test.ts` | 35 | the task-type tier floor, the shared form→engine conversion, versioned snapshot freezing, the server-side report request gate, the preview-validation gate for persisted workloads, and review-fix regressions (upgrades in snapshots, routing floors, unique keys, shared limits) |
| `src/lib/intake/schema.test.ts` | 11 | rejecting malformed / hallucinated LLM output before it reaches the engine |
| `src/lib/leads.test.ts` | 8 | email validation (incl. the `report-request` kind and optional company/role/spend-band fields), per-IP rate limiting |
| `src/lib/workload.test.ts` | 7 | repair semantics for malformed persisted workloads: what is dropped, what is repaired, what is preserved (review follow-up 4) |
| `src/components/WorkloadForm.test.tsx` | 3 | jsdom component tests for the exact reviewer crash scenarios: null entries and unknown-model lines in persisted storage |
| `src/lib/db/server.test.ts` | 13 | the server-only Supabase adapter against a fake client: exact query shapes, retry-safe request-id lookups, unique-violation fallbacks, idempotent lead/report linking, and the "unconfigured = StorageUnavailableError, never a client" rule |
| `src/app/api/reports/route.test.ts` | 9 | POST /api/reports: server-side recomputation (forged totals/emails dropped), APP_URL-built links, fail-fast on missing APP_URL, 503-never-success on write failure, retry→same URL |
| `src/app/report/[id]/page.test.ts` | 3 | Absolute social preview links and extra-cost wording, missing reports, and database outages. |
| `src/components/ShareReport.test.tsx` | 7 | Explicit creation, retry, copy and reset on workload changes. Read-only reports use saved figures and hide forms. |
| `src/app/api/leads/route.test.ts` | 13 | POST /api/leads: durable writes, duplicate answers identically (no email-existence leak), 503-never-success, 400 on junk, per-IP 429 |

---

## Cost engine — `engine.test.ts` (27 tests)

| # | Test | What it proves |
|---|---|---|
| 1 | computes the baseline cost from published per-token prices | Baseline math matches the cited price list exactly ($8/$40 per 1M tokens → $160k/month for the reference workload). No hidden multipliers. |
| 2 | applies the long-context surcharge when prompts exceed the threshold | Provider quirks are modeled, not averaged away: GPT-6.3 Astra prompts >272K tokens are priced at the 2× long-context rate, as the provider docs state. |
| 3 | recommends a cheaper model when a lower tier meets the requirement | The downgrade lever fires when quality requirements allow it (frontier model → mid-tier recommendation). |
| 4 | keeps the current model when it already meets the requirement at the cheapest price | The engine doesn't recommend change for change's sake — if you're already on the cheapest model that meets your quality bar, it says so. |
| 5 | never recommends a model below the required tier | Quality is a hard floor. A "cheapest that works" user still can't be routed under their stated requirement. |
| 6 | **PROVES levers are not double-counted** | **The core requirement.** For four different workload shapes, the ordered lever contributions must sum *exactly* to `baseline − optimized` (to 9 decimal places), and totals must reconcile. If any lever claimed savings on cost another lever already removed (e.g. caching savings priced on a model the downgrade replaced), this identity breaks. |
| 7 | applies caching on the RECOMMENDED model, not the replaced one | Caching savings are priced at the recommended model's cached rate — the detail string must name the recommended model and never the replaced one. |
| 8 | applies the batch discount only to the batchable share | Batch savings = 50% of traffic × 50% discount, computed on the cost *after* prior levers — order matters and is asserted. |
| 9 | routes EASY_SHARE of traffic to the cheapest open-weight model | The routing lever's split is visible in its detail string and priced at open-weight rates. |
| 10 | applies Meterline's flat 20% discount last, on the optimized cost | The committed-capacity discount applies to the fully-optimized cost (20% of everything before it) and is provably the **last** lever applied — so it never discounts savings that belong to other levers. |
| 11 | is deterministic: same input → identical output | Two runs on the same workload return equal objects. The engine contains no randomness — a reviewer can reproduce every number. |
| 12 | rejects invalid inputs | Out-of-range shares, negative request counts, and unknown model ids throw immediately instead of producing plausible-looking garbage. |
| 13 | handles multiple lines and aggregates totals | Per-line results sum correctly into portfolio totals; annual savings = 12 × monthly. |
| 14 | getModel throws for unknown ids (fail fast) | The pricing catalog is the single source of truth; asking it for a model it doesn't contain is an error, never a silent zero. |
| 15 | top-3 comparison: three options, cheapest first, deterministic | The results page's per-line table comes from `compareTopOptions`, which returns exactly three options in ascending cost, identical on repeated runs (no randomness, stable tie-breaks), and every option carries a non-empty trade-off sentence. |
| 16 | top-3 comparison never offers a model below the quality floor | With `requiredTier: "frontier"`, all three options are frontier models. The table can't tempt a user under their stated quality bar any more than the recommendation can. |
| 17 | option #1 is always the report's recommended model | The cheapest qualifying option and the downgrade lever's recommendation are the same model — the table and the headline recommendation can never contradict each other. Verified both when a downgrade fires and when the current model is already the cheapest. |
| 18 | top-3 prices on the same basis as the report | The top option's savings equal the `downgrade` lever's contribution exactly (to 9 decimals), and its monthly cost equals `baseline − that`. The table is list-price-only by design so it agrees with the lever chart instead of quietly folding in discounts the chart attributes elsewhere. |
| 19 | top-3 comparison rejects invalid inputs | Bad shares and unknown model ids throw the same errors as the rest of the engine — the table can't be fed garbage the recommendation would refuse. |
| 20 | upgrades a model that sits below its floor, and prices the upgrade honestly | Review issue 1: a budget model on a frontier-floor line (agentic) gets an `upgrade` lever as the *first* contribution, and its saving is negative — the engine never presents a noncompliant model as compliant, and never hides the cost of the fix. |
| 21 | leaves the plain downgrade path untouched when the current model is at or above the floor | The new lever is additive: ordinary downgrades fire exactly as before, and no `upgrade` row appears when the floor is already met. |
| 22 | does not route easy traffic when the floor is frontier (review issue 2) | A frontier-floor line (agentic or must-stay-frontier) has no routing lever — the report can't claim frontier quality and route 70% of traffic to a small model in the same breath. |
| 23 | still routes easy traffic when the floor tolerates a smaller model | Routing isn't removed wholesale: mid/budget-floor lines keep the lever, so savings are only skipped where the floor genuinely forbids them. |
| 24 | keeps top option #1 === recommendation for under-provisioned lines, priced honestly | `compareTopOptions()[0].model.id === recommendedModel.id` even when the recommendation is a cost-increasing upgrade, and its `monthlySavingsVsCurrent` is negative — the table and the headline can never contradict each other. |
| 25 | describes a cheaper upgrade as money saved, never as a signed "costs $-X/mo more" | Review follow-up 1: the upgrade lever's cost delta can fall either way (surcharges can make the cheapest compliant model *cheaper*), and the detail text now states the direction in words with an always-positive magnitude — "costs $160/mo less", "costs $X/mo more", or "costs the same". The signed `monthlySavings` stays in the engine; only the wording is sign-aware. No detail string ever contains a signed `$-…` number. |

### The no-double-counting proof (test 6) in one paragraph

Every savings claim in the report is attributed to an ordered lever: upgrade
(or downgrade — never both on one line) → caching → batch → routing → Meterline
committed-capacity discount. Each lever computes its
savings on the cost *remaining after the previous levers*, and the final Meterline
discount applies last to the fully-optimized cost. Test 6 asserts the accounting
identity `Σ lever contributions = baseline − optimized` across four workload shapes at
9-decimal precision. Double-counting is not "unlikely" — it is arithmetically impossible
without breaking a passing test.

---

## Report module — `report.test.ts` (35 tests)

`src/lib/report.ts` is the shared spine between the results-page preview and the
Phase-2 stored report: one conversion (`toEngineLines`), one snapshot builder
(`buildReportSnapshot`), one validation gate (`validateReportRequest`) for
bodies the server will one day receive over HTTP, and a second gate
(`validateWorkloadForPreview`) that validates *persisted* workloads before the
local preview computes — same shared rules, so preview and server can never
drift. The module is pure — no `next/*` imports, no side effects — so these
tests run identically on server and in CI.

| # | Test | What it proves |
|---|---|---|
| 1 | agentic lines stay at frontier even for "cheapest that works" | The task-type floor of MODEL_TIERS.md decision #1 is enforced in code (`effectiveTierFor`), not just documented. |
| 2 | the floor is stricter than "good enough" for agentic lines | Even a mid-quality request can't drop an agentic line below frontier. |
| 3 | the floor is a no-op when frontier is already required | `must-stay-frontier` passes through unchanged. |
| 4 | other task types are not floored | Chat, classification, summarisation, code-gen and RAG lines may go to budget tier when the user asks for it. |
| 5 | the quality requirement wins when it is stricter | The floor raises, never lowers: `must-stay-frontier` chat stays frontier; `good-enough` RAG stays mid. |
| 6 | `toEngineLines` maps fields exactly and drops client ids | The one conversion is deterministic; form-only fields (ids, shares-as-percentages) can't leak into engine input. Rounding of `repeatedPrefixTokens` is asserted. |
| 7 | `toEngineLines` applies the effective tier | An agentic "cheapest that works" line arrives at the engine with `requiredTier: "frontier"`. |
| 8 | snapshot totals equal engine totals | The preview's headline numbers are the engine's numbers — same code path, no drift. |
| 9 | the snapshot stamps schema/version/date | `schemaVersion`, `computedAt` (injected clock) and `pricingVersion` are frozen, so a stored report renders identically after the price catalog changes. |
| 10 | an agentic "cheapest that works" line lands on a frontier model end to end | The floor survives the whole pipeline, and every option in its top-3 table respects it too. |
| 11 | lever order is preserved and contributions sum to line savings | The lever chart renders in engine order, and the no-double-counting identity holds inside every snapshot line. |
| 12 | top-3 comparison is embedded, recommended first, with trade-offs | The table the results page shows is part of the frozen snapshot, not recomputed at view time. |
| 13 | the snapshot survives a JSON round trip | Stored reports are plain JSON — renderable without recomputation. |
| 14 | valid requests pass and get internal line ids | Client-supplied ids are replaced with generated `line-N` ids. |
| 15 | malformed bodies are rejected | Non-objects, missing/non-array `lines`, and empty arrays fail cleanly. |
| 16 | oversized bodies are rejected | More than `MAX_REPORT_LINES` lines is refused — same cap the intake schema enforces. |
| 17 | unknown models/task types/quality requirements are rejected | Hallucinated or forged enum values never reach the engine. |
| 18 | non-integer, negative and over-bound counts are rejected | Including NaN/Infinity; bounds match the intake schema's `NUMBER_BOUNDS`. |
| 19 | shares outside 0..1 are rejected | Physically impossible inputs fail at the gate. |
| 20 | boundary values are accepted | Zero counts, 0/1 shares and the maximum counts pass — the gate rejects nonsense, not edge cases. |
| 21 | errors are collected across lines | One response lists every bad line, matching the intake schema's UX contract. |
| 22 | forged totals, labels and emails never reach a snapshot | A body carrying `email`, `totalMonthlySavings: 999999`, `label` and `notes` is accepted only for its `lines`; the forged fields appear nowhere in the resulting snapshot, and totals come from the engine. |
| 23 | preview and server paths produce identical snapshots | `buildReportSnapshot(formLines)` deep-equals `buildReportSnapshot(validated.lines)` — the Phase-2 stored report cannot disagree with the preview the user just saw. |
| 24 | snapshots an under-provisioned agentic line as an honest upgrade | The stored snapshot shows the `upgrade` lever and a negative line saving — a stored report can't disagree with the honesty rule the preview follows (review issue 1). |
| 25 | drops routing from frontier-floor lines in the snapshot | The snapshot's lever chart for an agentic line contains no routing contribution (review issue 2). |
| 26 | generates unique, deterministic, id-free keys even for identical lines | Review issue 4: `buildLineKeys` gives two byte-identical lines distinct keys (occurrence-disambiguated), is stable across runs, and contains no client-supplied ids (no `form-line`; distinct lines carry no `#` suffix). |
| 27 | shares the line cap across the form, intake and report validation | Review issue 3: `MAX_INTAKE_LINES === MAX_WORKLOAD_LINES === MAX_REPORT_LINES === 10` — one constant in `src/lib/workload.ts`, three consumers; 10 lines are accepted and 11 refused by both validators. |
| 28 | enforces the same numeric bounds at intake and report validation | `REQUESTS_PER_MONTH_MAX` / `TOKENS_MAX` also come from the shared module; intake and report refuse the same over-bound values, so the caps can't drift apart again. |
| 29 | accepts a valid persisted workload and regenerates internal ids | Review follow-up 3: `validateWorkloadForPreview` passes clean persisted lines through the same rules as the server gate, ignores client-supplied ids, and regenerates `line-N` ids exactly like `validateReportRequest`. |
| 30 | accepts exactly the maximum number of lines | The cap boundary is inclusive on both gates: 10 lines pass, matching the form/intake/report contract. |
| 31 | flags oversized workloads without deleting any line data | Review follow-up 3: an 11-line persisted workload (e.g. written by an older app version) is reported as `oversized` with its true line count — never truncated. Silently dropping saved user lines would be data loss. |
| 32 | rejects unknown model ids instead of letting `buildReportSnapshot` throw | Tampered or legacy persisted data is caught by the shared rules *before* any cost math — otherwise the snapshot builder would throw mid-render on an unknown model id. The error echoes the offending id so the UI can point at it. |
| 33 | rejects non-finite or out-of-range numbers in persisted lines | NaN, over-bound token counts, and shares outside 0..1 in persisted data are refused at the preview gate, exactly as over HTTP. |
| 34 | rejects empty, non-array, and malformed payloads | Corrupt localStorage values (strings, null, junk objects) fail cleanly at the gate instead of throwing inside React. |
| 35 | carries a cheaper-but-compliant upgrade through the snapshot honestly | End-to-end review follow-up 1: a haiku-5.5 line with a long-context surcharge costs more than the cheapest compliant mid-tier model — the snapshot's first lever is `upgrade` with a *positive* saving, its detail says "less" and never contains `$-`, and the line total saving is positive. |

---

## LLM intake validation — `schema.test.ts` (11 tests)

The intake form lets an LLM translate plain English into a workload. **The LLM's output
is treated as untrusted input** — exactly like user form data — and every field is
validated before the engine ever sees it.

| # | Test | What it proves |
|---|---|---|
| 1 | accepts a well-formed response | The happy path works; valid responses pass through with provenance (`inferred` flags) intact. |
| 2 | tolerates a missing notes field | Minor LLM omissions don't crash intake — notes default to empty. Resilience where it's safe. |
| 3 | rejects an unknown model id | A hallucinated model name (`gpt-99-ultra`) is refused, not priced at $0 or guessed. |
| 4 | rejects an unknown task type | Values outside the allowed set (`"vibes"`) are refused with a field-level error. |
| 5 | rejects shares outside 0..1 | `repeatedPrefixShare: 1.5` is physically impossible and is caught. |
| 6 | rejects negative request counts | Nonsensical quantities never reach the cost math. |
| 7 | rejects a missing inferred flag | Provenance is mandatory: every value must say whether the user stated it or the LLM guessed it, because the UI shows guesses differently. |
| 8 | rejects more lines than the cap | Input-size limits (10 lines) are enforced at the schema layer, protecting the $5/day spend cap from oversized prompts. |
| 9 | rejects non-object input | Strings, null, and wrong shapes fail cleanly instead of throwing mid-parse. |
| 10 | collects multiple errors across lines | The user gets *all* the problems at once, not one-per-retry — better UX, fewer LLM re-calls (each re-call costs money against the daily cap). |

---

## Lead capture — `leads.test.ts` (8 tests)

The results page has email CTAs (Meterline capture plan over $1,000/month of
savings; price-drop alerts under $50/month; save-my-report requests). They POST
to `/api/leads`, whose validation/rate-limit logic lives in a dependency-free
module so it is testable without a Next.js runtime. Phase 2 moved durable writes
to the Supabase adapter — dedupe now lives in the database (`unique (email, kind)`),
covered by the adapter tests below.

| # | Test | What it proves |
|---|---|---|
| 1 | accepts valid emails and all three kinds, normalising the email | `"  Alice@Example.com "` becomes `alice@example.com` before storage; `meterline`, `price-drop` and the Phase-2 `report-request` kind are accepted. |
| 2 | rejects missing or malformed emails | `undefined`, blank strings, `not-an-email` and `a@b` are refused — junk never enters the list. |
| 3 | rejects unknown signup kinds | `"newsletter"` is not a thing we offer, so it's refused rather than silently stored. |
| 4 | accepts and trims the optional company, role and spend band | Phase-2 profile fields are validated and normalised before storage. |
| 5 | treats blank optional fields as absent | Empty strings become `null`, not empty rows in the database. |
| 6 | rejects non-string or oversized optional fields | `{company: 42}`, `{role: {}}` and over-length values are refused — the DB never sees junk. |
| 7 | allows up to 10 submissions per IP per 10-minute window, then blocks | Abuse protection for the endpoint, with time injected so the window is tested exactly. |
| 8 | unblocks once the window passes and tracks IPs separately | The limiter recovers on its own and one noisy IP can't lock out the rest of the world. |

---

## Persisted workload repair — `workload.test.ts` (7 tests)

Review follow-up 4: the form renders *before* the analyze gate can validate
anything, so a malformed localStorage payload could crash the page. The
sanitizer is pure and lives in `src/lib/workload.ts`; it decides what is
recoverable, counts what is not, and never mutates or deletes user data
silently.

| # | Test | Why |
|---|---|---|
| 1 | rejects non-array input so callers can treat it as unreadable | A JSON blob that isn't an array (e.g. `{"lines": …}`) is not a workload; the hook swaps in a fresh line and says so. |
| 2 | passes a clean array through untouched | Healthy storage must round-trip with zero interference — no notice, no reordering. |
| 3 | drops non-object entries (null, numbers, strings, booleans, arrays) and counts them | Only truly unrecoverable entries are dropped, and the count is reported to the user instead of vanishing. |
| 4 | repairs object entries with missing or non-string ids without touching their other fields | An entry with data but no usable `id` still renders: it gets a stable placeholder id so React keys stay unique, and every other field survives. |
| 5 | keeps entries in their original order | Repair must not shuffle the user's workload. |
| 6 | preserves an unknown-model line with repeatedPrefixShare > 0 — the form guards its render | The reviewer's case 1: an old model id must survive sanitization; the *form* is responsible for rendering it safely. |
| 7 | handles an all-garbage array by dropping everything | Worst case is still bounded: everything dropped, count reported, caller starts fresh. |

## WorkloadForm component — `WorkloadForm.test.tsx` (3 tests)

jsdom tests (Vitest + Testing Library) for the reviewer's two crash scenarios
against the real component and the real persistence hook:

| # | Test | Why |
|---|---|---|
| 1 | renders when a persisted entry is null, keeping the valid line and reporting the repair (reviewer case 2) | `[null, validLine]` used to throw `Cannot read properties of null (reading 'id')`; now the valid line renders and a `role="status"` banner reports "1 saved entry was unreadable and removed … nothing else was changed". |
| 2 | renders a persisted line with an unknown model and prefix share > 0 without throwing (reviewer case 1) | `getModel("gpt-9-turbo")` used to throw `Unknown model id`; now the line renders with an explicit "Unknown model — not in our price list" option and a hint that the saved model isn't recognised. |
| 3 | renders clean persisted data without a repair notice | The repair machinery must stay invisible for healthy storage. |

**Environment note:** Node ≥ 22 defines an experimental `localStorage` global
that evaluates to `undefined` unless `--localstorage-file` is passed, and it
shadows jsdom's storage inside vitest's VM. `vitest.setup.ts` installs an
in-memory polyfill when the host global is inert; these are the first
`.tsx`/jsdom tests in the repo.

---

## Server-only Supabase adapter — `db/server.test.ts` (13 tests)

Phase 2 persistence. The adapter (`src/lib/db/server.ts`) is `server-only` and
holds the sole copy of the privileged Supabase credentials; these tests run it
against a fake Supabase client that records every query, so the exact queries the
adapter would run are asserted offline. See the hosted Supabase smoke test below
for the separate live verification.

| # | Test | What it proves |
|---|---|---|
| 1 | `saveReport` inserts the snapshot with schema version + request id and returns the new report id | The reports row carries exactly the versioned public snapshot — nothing else. |
| 2 | a request-id conflict returns the existing report without a second row (retry-safe) | Double-clicks and network retries resolve to one report: insert → 23505 → lookup by `request_id`. |
| 3 | a non-conflict write failure throws `StorageUnavailableError` | Timeouts and connection failures surface as errors the route turns into 503 — never silent success. |
| 4 | `getReportById` returns null for malformed ids without touching the database | Injection-shaped and truncated ids never reach Postgres. |
| 5 | `getReportById` returns the stored snapshot for a known id | The only read path: lookup by public report id. |
| 6 | `getReportById` returns null for unknown ids | Missing reports are "not found", not errors, for the Phase-3 page. |
| 7 | `upsertLead` inserts a new lead with optional fields and returns its id | Contact data + company/role/spend band persist in one row. |
| 8 | a duplicate (email, kind) returns the existing lead id | Signup dedupe is the DB unique constraint, not app-side memory. |
| 9 | missing optional fields are stored as null | The DB never holds empty strings where null means "not provided". |
| 10 | `linkLeadToReport` records the association idempotently | `report_deliveries` upsert with `onConflict + ignoreDuplicates`: one lead may link many reports, the same pair links once. |
| 11 | a failed association write throws `StorageUnavailableError` | Broken links (e.g. FK violations) are errors, not swallowed. |
| 12 | unconfigured Supabase throws and never creates a client | Without env vars there is no half-initialised client and no crash at import time. |
| 13 | the client is created once and reused | One connection per process; env changes only take effect after the test reset hook. |

---

## API routes — `api/reports/route.test.ts` (9) + `api/leads/route.test.ts` (13)

Route-level tests with the Supabase adapter mocked (offline). They pin the two
contracts the assignment cares about most: **a forged body can't fabricate a
report**, and **a failed database write never returns success**.

| # | Test | What it proves |
|---|---|---|
| R1 | valid workload → 200 with `reportId` + URL built from `APP_URL` | The share link comes from the trusted env, never the request origin. |
| R2 | forged `email`/`company`/`totals` keys never reach the snapshot | `validateReportRequest` drops unknown keys; totals are recomputed server-side. |
| R3 | malformed JSON → 400, nothing written | Bad bodies fail before any persistence. |
| R4 | invalid line (unknown model) → 400 naming the field | The same validation gate the preview uses guards the stored report. |
| R5 | missing/malformed `requestId` → 400 | Idempotency keys are validated before they can become DB values. |
| R6 | DB write failure → 503 with an error, no `reportUrl` | **A failed save is never presented as success.** |
| R7 | missing `APP_URL` → 503 without writing an orphan report | Fail fast: an unusable link helps nobody. |
| R8 | retry with the same request id → same report URL | The once-per-request-id contract holds at the HTTP layer too. |
| L1 | valid signup → 200 `{ok:true}`, adapter called with normalised email | Happy path through the durable store. |
| L2 | optional company/role/spend band passed through | Phase-2 profile fields reach the DB. |
| L3 | duplicate signup answered identically — no `duplicate` key | **The API never reveals whether an email was already on file.** |
| L4 | DB write failure → 503, no `ok` | Same never-success rule as reports. |
| L5 | invalid email → 400, adapter never called | Junk stops at the edge. |
| L6 | 11th submission from one IP → 429 | Per-IP rate limiting still guards the endpoint after the storage swap. |
| L7 | Missing, invalid or unknown report | Reject before saving a lead. |
| L8 | Multiple reports and a repeated request | Associate each requested report with the existing lead. |
| L9 | Lookup unavailable | Return 503 before saving contact details. |
| L10 | Association fails then succeeds | Return 503 until the retry completes. |

---

## Hosted Supabase smoke test — 2026-12-21

The local production build saved a synthetic report to hosted Supabase. Retrying the request returned the same ID. Two identical report signups produced one lead and one association. After an app restart, the public page showed the saved annual figure and returned a PNG preview. The HTML omitted the test email and request ID. Direct reads with the publishable key failed on all three tables. The synthetic lead and report were removed after the check. This manual test is separate from the offline suite.

## Local production checks — 2026-12-22

- Engine tests 26–27 verify long-context output rates and exclude duplicate off-peak and batch savings. Intake schema test 11 rejects fractional counts.
- ShareReport tests 3–6 cover monthly savings of $49, $50, $1,000 and $1,001. Test 7 preserves the link and optional profile on retry. Reports R9 rejects oversized bodies. Leads L11–L13 cover recipient limits, association before send, and no report mail for other signup kinds.
- Email tests use a fake Resend endpoint. They check a canonical URL, matching retry keys, provider acceptance, rejection, timeout and failed status recording. The intake tests mock the database and model provider. See ARCHITECTURE.md for the reservation calculation.
- Local PostgreSQL accepted exactly five of 50 concurrent 1,000-microdollar requests with 5,000 microdollars remaining across 20 connections. Moving the counter to the previous UTC day renewed the budget. All four ten-minute limits held. An isolated PGlite run also checked denied anonymous access and expired and accepted delivery states.
- A Chromium run at 320px used the production build with a local database adapter and simulated OpenAI and Resend responses. It checked keyboard submission, invalid output, manual fallback, editable AI suggestions, two lines, reload, signup visibility, email failure, retry, one report and a private-contact-free public page.
- Local mobile Lighthouse on / and /analyze scored 100 for performance, accessibility and best practices in this run. Public hosting and physical devices remain untested.

## Hosted migration checks — 2026-12-22

The production build saved and reopened a synthetic report against hosted Supabase. The server could read the usage counters and delivery columns. Public requests were denied on both tables. The budget function refused a reservation larger than $5. A synthetic delivery went from pending to failed, allowed retry, then suppressed another attempt after simulated acceptance. The temporary report and lead were removed. This check did not send an email.

A separate live Resend test returned a provider receipt and recorded acceptance in Supabase. The saved report opened on localhost.

## Public deployment checks — 2026-12-23

The [home page](https://llm-cost-optimiser-one.vercel.app/) and [workload editor](https://llm-cost-optimiser-one.vercel.app/analyze) both returned HTTP 200. Mobile Lighthouse measured 100 for performance, accessibility and best practices on each in this run, before the sample buttons were deployed. A synthetic report saved successfully, opened on the production domain and returned a PNG social preview. The test report was removed.

## Known gaps (honest list)

- Test Gemini and OpenAI failover live once keys have usable quota. The new route tests simulate both providers. A sample request returned HTTP 502 in production. The local provider reported exhausted credits.
- Confirm inbox delivery and check that the link opens from a different device after deployment.
- Repeat the sample flow and mobile Lighthouse checks on the final deployment.
