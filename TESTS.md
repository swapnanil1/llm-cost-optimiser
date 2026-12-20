# TESTS.md

**Run them:** `npm test` (Vitest). The CI workflow runs the exact same command on every push.

**Why these tests exist:** the cost engine *is* the product's promise — "we will show you
what you could be paying, and we won't lie to you about the savings." The tests are the
evidence that the promise is kept. The assignment requires at least 8 tests (≥5 engine
tests including a proof of no double-counting, ≥2 tests for LLM-output validation).
This repo has **24**, across two files.

| File | Tests | Covers |
|---|---|---|
| `src/lib/cost-engine/engine.test.ts` | 14 | baseline math, all 5 optimization levers, no-double-counting proof, determinism, input rejection |
| `src/lib/intake/schema.test.ts` | 10 | rejecting malformed / hallucinated LLM output before it reaches the engine |

---

## Cost engine — `engine.test.ts` (14 tests)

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

### The no-double-counting proof (test 6) in one paragraph

Every savings claim in the report is attributed to an ordered lever: downgrade → caching
→ batch → routing → Meterline committed-capacity discount. Each lever computes its
savings on the cost *remaining after the previous levers*, and the final Meterline
discount applies last to the fully-optimized cost. Test 6 asserts the accounting
identity `Σ lever contributions = baseline − optimized` across four workload shapes at
9-decimal precision. Double-counting is not "unlikely" — it is arithmetically impossible
without breaking a passing test.

---

## LLM intake validation — `schema.test.ts` (10 tests)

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

## Known gaps (honest list)

- `src/lib/intake/guard.ts` (rate limiting + the $5/day spend cap) has no unit tests yet —
  it keeps in-memory state and needs time injection to test properly. Planned next.
- No UI/component tests yet (results page rendering, form interactions).
- No integration test for the `/api/intake` route itself (timeout, 503 fallback).