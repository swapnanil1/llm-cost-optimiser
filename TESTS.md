# How I checked the calculator

Run `npm test` from the project root. There are **173 tests across 14 files**. You can run them without API keys. I use simulated database and provider responses in the suite and keep the [live checks](#what-i-checked-outside-vitest) separate.

To run just the calculation tests I use

```sh
npm test -- src/lib/cost-engine/engine.test.ts
```

You can substitute any of the paths below. GitHub Actions also runs the full suite on pushes and pull requests to `main`.

## How I check that savings aren't counted twice

If I move a workload to a cheaper model, I can't also claim what I'd have saved by caching the same traffic on the old one. I start with the original bill, make one change at a time and record the difference after each step.

In test 6 of the cost engine I add those differences back up. I check the following for each of four workloads, then check that the totals across all four agree to nine decimal places.

```text
sum of the individual savings = original cost - final cost
```

One example has no cacheable input or batch traffic. Another can batch everything. A third has to stay on a frontier model. The fourth mixes several changes. A cost increase counts as a negative saving.

The totals alone could still agree if I'd used the wrong price in both places. That's why the next test checks which model's cache rate I actually used.

## Automated tests by file

### `src/lib/cost-engine/engine.test.ts` (27)

This is the file I'd start with. It works out what a workload costs and checks each part of the recommendation, including what happens when meeting the quality requirement costs more.

1. Computes the baseline cost from published per-token prices
2. Applies the long-context surcharge when prompts exceed the threshold
3. Recommends a cheaper model when a lower tier meets the requirement
4. Keeps the current model when it already meets the requirement at the cheapest price
5. Never recommends a model below the required tier
6. Checks that the individual savings add up to the total on all four workloads
7. Applies cache pricing to the model selected in the previous step
8. Applies the batch discount only to the batchable share
9. Routes EASY_SHARE of traffic to the cheapest open-weight model
10. Applies Meterline's flat 20% discount last, on the optimized cost
11. Produces the same output every time given the same input
12. Rejects invalid inputs
13. Handles multiple lines and aggregates totals
14. Checks that `getModel` throws for unknown IDs
15. Returns three options, cheapest first, deterministically
16. Never offers a model below the required quality tier
17. Option #1 is always the report's recommended model
18. Prices the top option on the same basis as the report
19. Rejects invalid inputs like the rest of the engine
20. Upgrades a model that sits below its floor, and prices the upgrade honestly
21. Describes the cheaper upgrade as "$160/mo less"
22. Leaves the plain downgrade path untouched when the current model is at or above the floor
23. Does not route easy traffic when the floor is frontier
24. Still routes easy traffic when the floor tolerates a smaller model
25. Keeps the top option and the recommendation consistent when an upgrade is required
26. Switches all three GPT models to long rates above 272k input tokens
27. Does not stack an unsupported batch discount on DeepSeek off-peak prices

### `src/lib/report.test.ts` (35)

I want a link I open tomorrow to agree with the preview I saw today. These tests check what gets saved, how the quality requirement gets applied and what happens to a damaged draft.

1. Holds agentic lines at frontier even for 'cheapest that works'
2. Keeps agentic lines at frontier for 'good enough' (floor stricter than mid)
3. Is a no-op for agentic lines that already require frontier
4. Allows budget models for other tasks when the user permits it
5. Lets the quality requirement win when it is stricter than the floor
6. Maps volume fields, rounds repeated prefix tokens, and drops client ids
7. Applies the effective tier, so an agentic line can never be under-frontier
8. Matches the engine totals for the same lines (preview = engine)
9. Stamps schema version, calculation date and pricing version
10. Keeps an agentic 'cheapest that works' line at frontier tier end to end
11. Preserves lever order and the no-double-counting identity per line
12. Embeds the top-3 comparison with the recommended model first
13. Produces a JSON-serializable snapshot that survives a round trip
14. Accepts a valid request and generates internal line ids
15. Rejects non-object requests, missing/non-array lines, and empty arrays
16. Rejects more lines than MAX_REPORT_LINES
17. Rejects unknown model ids, task types and quality requirements
18. Rejects non-integer, negative and over-bound counts
19. Rejects shares outside 0..1
20. Accepts boundary values: zero counts, 0/1 shares, maximum counts
21. Collects errors across multiple bad lines instead of one-per-retry
22. Ignores forged totals, labels and emails - they never reach a snapshot
23. Preview and server paths produce byte-identical snapshots
24. Snapshots an under-provisioned agentic line as an honest upgrade
25. Drops routing from frontier-floor lines in the snapshot
26. Generates unique, deterministic, id-free keys even for identical lines
27. Shares the line cap across the form, intake and report validation
28. Enforces the same numeric bounds at intake and report validation
29. Accepts a valid persisted workload and regenerates internal ids
30. Accepts exactly the maximum number of lines
31. Flags oversized workloads without deleting any line data
32. Rejects unknown model ids instead of letting buildReportSnapshot throw
33. Rejects non-finite or out-of-range numbers in persisted lines
34. Rejects empty, non-array, and malformed payloads
35. Carries a cheaper-but-compliant upgrade through the snapshot honestly

### `src/lib/workload.test.ts` (7)

A visitor might have old data in the browser. I try to keep every field they can still use.

1. Rejects non-array input so callers can treat it as unreadable
2. Passes a clean array through untouched
3. Drops non-object entries (null, numbers, strings, booleans, arrays) and counts them
4. Repairs object entries with missing or non-string ids without touching their other fields
5. Keeps entries in their original order
6. Preserves an unknown-model line with repeatedPrefixShare > 0 - the form guards its render
7. Handles an all-garbage array by dropping everything

### `src/components/WorkloadForm.test.tsx` (3)

Here I render the form itself. Getting a sensible value out of storage only helps if the visitor can still edit it.

1. Renders when a persisted entry is null, keeping the valid line and reporting the repair
2. Renders a persisted line with an unknown model and prefix share > 0 without throwing
3. Renders clean persisted data without a repair notice

### `src/lib/intake/schema.test.ts` (11)

These checks catch answers that look like JSON but wouldn't make sense in the calculator.

1. Accepts a well-formed response
2. Tolerates a missing notes field
3. Rejects an unknown model id
4. Rejects an unknown task type
5. Rejects shares outside 0..1
6. Rejects negative request counts
7. Rejects a missing inferred flag
8. Rejects more lines than the cap
9. Rejects non-object input
10. Collects multiple errors across lines
11. Rejects fractional counts before they can enter the integer workload editor

### `src/app/api/intake/route.test.ts` (26)

I wanted to know exactly how many paid attempts we make. The tests stand in for the providers and the database so I can force errors without spending money.

1. Rejects oversized streams and long descriptions before contacting services
2. Rejects malformed UTF-8
3. Ignores ordinary forwarding headers and uses the platform address on Vercel
4. Ignores legacy model and host overrides and sends keys only to the fixed endpoint
5. Stops on a denied IP before reserving money
6. Stops before the paid call on budget exhaustion or database failure
7. Reserves the serialized payload plus overhead and maximum output even on timeout
8. Rejects invalid model output and supports manual fallback
9. Uses Gemini first, expands provenance and only reserves for Gemini on success
10. Tries OpenAI once after upstream 401
11. Tries OpenAI once after upstream 403
12. Tries OpenAI once after upstream 429
13. Tries OpenAI once after upstream 500
14. Tries OpenAI once after upstream 503
15. Tries OpenAI once after upstream 408
16. Skips a throttled Gemini for one minute and then restores priority
17. Tries the backup after unreadable JSON
18. Tries the backup after an unknown inferred field
19. Tries the backup after a missing list of guesses
20. Tries the backup after a made-up model ID
21. Tries the backup after a batch share above one
22. Keeps the reservation after timeout and stops if fallback exceeds budget
23. Does not send refused content to another provider
24. Works with Gemini alone and skips all services without keys
25. Returns a safe manual fallback after both providers fail
26. Distinguishes a rejected Gemini key from a malformed request

### `src/components/IntakePanel.test.tsx` (5)

I check what leaves the browser when you pick a sample while you already have something typed in the box.

1. Sends only the 'Support chatbot' sample and offers an editable fallback
2. Sends only the 'Ticket tagging' sample and offers an editable fallback
3. Sends only the 'Coding agent' sample and offers an editable fallback
4. Waits for confirmation and uses the API result rather than the fallback
5. Keeps custom extraction and blocks duplicate requests during loading

### `src/app/api/reports/route.test.ts` (9)

Somebody can edit a request before sending it. I check that the server works out the total again and gives the same link back on a retry.

1. Saves a validated workload and returns the report URL built from APP_URL
2. Ignores forged keys: emails, company names and client totals never reach the snapshot
3. Rejects malformed JSON with 400
4. Rejects invalid workload lines with 400 and never writes
5. Rejects missing or malformed request ids with 400
6. Returns 503 - never success - when the database write fails
7. Fails fast with 503 when APP_URL is not configured, without writing an orphan report
8. Resolves a retry with the same request id to the same report URL
9. Refuses an oversized request before validation or storage

### `src/app/report/[id]/page.test.ts` (3)

Opening a bad link and losing the database connection are two different problems. The page needs to tell them apart.

1. Creates absolute social cards from the stored signed estimate only
2. Returns a missing report instead of rendering an empty dashboard
3. Keeps storage failures separate from missing links

### `src/components/ShareReport.test.tsx` (9)

I check both sides of the $50 and $1,000 cutoffs. I also check that a failed email doesn't cost someone the link they just created.

1. Shares only on request, retries with the same ID and clears stale links
2. Renders saved numbers without signup or sharing controls
3. Offers email and the appropriate signup for $49
4. Offers email and the appropriate signup for $50
5. Offers email and the appropriate signup for $1000
6. Offers email and the appropriate signup for $1001
7. Keeps the saved link on email failure and retries without saving twice
8. Allows private email composition in test mode without submitting a lead
9. Allows private email composition in off mode without submitting a lead

### `src/lib/leads.test.ts` (8)

The three reasons for leaving an email are asking for a call, a price alert or a report. These tests cover the fields they share.

1. Accepts valid emails and all kinds, normalising the email
2. Rejects missing or malformed emails
3. Rejects unknown signup kinds
4. Accepts and trims the optional company, role and spend band
5. Treats blank optional fields as absent
6. Rejects non-string or oversized optional fields
7. Allows up to 10 submissions per IP per window, then blocks
8. Unblocks once the window passes and tracks IPs separately

### `src/app/api/leads/route.test.ts` (13)

I check when the route writes to storage, what it tells a returning visitor and whether it's allowed to send an email.

1. Stores a validated signup and returns { ok: true }
2. Passes through optional company, role and spend band
3. Answers a duplicate signup identically - no hint that the email exists
4. Returns 503 - never success - when the database write fails
5. Rejects invalid emails with 400 and never writes
6. Rate-limits the 11th submission from one IP within the window
7. Rejects missing, malformed and nonexistent reports before saving contact data
8. Links a returning lead to two reports and retries the same pair
9. Returns 503 on lookup failure without saving a lead
10. Returns 503 on association failure and succeeds on retry
11. Checks the recipient quota before writing or sending
12. Links the report before delivery and never confirms a failed email
13. Keeps call requests and alert signups separate from report delivery

### `src/lib/db/server.test.ts` (13)

I use a fake Supabase client to check the actual queries and what happens if two requests try to create the same row.

1. Inserts the snapshot with schema version and request id, and returns the new report id
2. Is retry-safe: a request_id conflict returns the existing report without a second row
3. Throws StorageUnavailableError when the write fails for a non-conflict reason
4. Returns null for malformed ids without touching the database
5. Returns the stored snapshot for a known id
6. Returns null when no report has that id
7. Inserts a new lead with optional fields and returns its id
8. Returns the existing lead id when email+kind already exists
9. Stores null for missing optional fields
10. Records the lead-report association idempotently
11. Throws StorageUnavailableError when the association write fails
12. Throws StorageUnavailableError and never creates a client when Supabase is not configured
13. Creates the client once and reuses it across calls

### `src/lib/email.test.ts` (4)

A timeout is the interesting case here. Retrying should reuse the delivery key, even if the first response never made it back.

1. Refuses delivery when the key is missing
2. Skips accepted deliveries and refuses expired attempts
3. Retries a timeout with the same key and canonical URL, then records acceptance
4. Does not confirm a provider rejection or a failed status write

## What I checked outside Vitest

### December 21, 2026

I used a local production build connected to hosted Supabase and saved a made-up workload. Retrying gave me the same ID. Two identical requests for a report left one lead and one link between the lead and the report. After a restart, I could still open the report, see the same annual saving and get a PNG preview.

I checked the HTML for the test email and request ID. Neither appeared. Direct reads with the publishable key failed on all three tables. I removed the test data afterwards.

### December 22, 2026

- **What if everyone tries to spend the last bit of the budget?** I left 5,000 millionths of a dollar in the local PostgreSQL counter. I sent 50 requests for 1,000 each across 20 connections. Exactly five went through. Moving the counter to the previous UTC day renewed the allowance. I also checked the four ten-minute limits.
- **What if someone retries an email?** I checked expired and accepted deliveries in PGlite. On hosted Supabase I took a test delivery from pending to failed, retried it and simulated acceptance. A further attempt was suppressed. I also checked that the database refused a reservation above $5 and blocked anonymous access to the new data. I removed the test records.
- **Did a real message arrive?** In a separate test Resend accepted the request and Supabase recorded the receipt. The link opened the report on localhost. I later confirmed the message reached my own inbox.
- **Does the editor fit on a phone?** I used Chromium at 320 pixels, a local database adapter and simulated OpenAI and Resend responses. I tried keyboard submission, bad model output, manual entry, edits, two lines, a reload, the signup cutoffs and an email retry. I checked the public page for contact details. Local mobile Lighthouse gave both pages 100 for performance, accessibility and best practices.

### December 23, 2026

The [home page](https://llm-cost-optimiser-one.vercel.app/) and [editor](https://llm-cost-optimiser-one.vercel.app/analyze) both returned HTTP 200. I saved a synthetic report on the deployment, opened its public URL and checked its PNG preview before removing it. Mobile Lighthouse scored 100 in all three categories on both pages before and after the presets went live.

[CI passed for 1690497](https://github.com/swapnanil1/llm-cost-optimiser/actions/runs/51357153406). That revision had 171 tests. Two browser attempts at the support sample returned HTTP 502. The built-in sample still gave me $2,560 current and $48 estimated monthly spend. The form kept the 80,000 requests after a reload. A later live API call returned HTTP 200 in 4.82 seconds with the right model, volume and token counts.

I recorded the [walkthrough](docs/demo.mp4) on the local production build with a successful Gemini response. A separate local request reached OpenAI and got HTTP 429.

After adding the email app option, I tested the local build at 320 pixels again. The owner form started collapsed. A simulated save put the expected public link in the draft URL and the page fit without sideways scrolling. I didn't send a message from that draft. Lint, type checking, the build and all 173 tests passed locally.

## What I still can't confirm

I haven't pinned down why the deployed extraction sometimes failed or seen the backup provider complete a successful live request. My Resend test sender can only deliver to my account. I'd need a verified sender and a second inbox to check external delivery. The mobile checks used emulated screens, so I'd also try the flow on a physical phone.
