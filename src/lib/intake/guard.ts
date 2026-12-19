/**
 * Abuse protection for the LLM intake endpoint (assignment requirement):
 * - rate limiting per IP
 * - maximum input length (enforced in schema.ts, MAX_INTAKE_INPUT_LENGTH)
 * - a hard daily spend cap on the LLM key
 *
 * Implementation note: this is an in-memory, best-effort limiter. On a
 * serverless platform (Vercel) each invocation may run in a fresh instance,
 * so a determined abuser could reset it by spreading requests across
 * instances. That is an acceptable trade-off for this assignment: the spend
 * cap is a backstop, and the real hard cap lives on the provider's key
 * (a $5/day limit set in the provider dashboard). Documented in
 * BUILD_LOG.md and ARCHITECTURE.md.
 */

/** Max intake requests per IP per window. */
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX_REQUESTS = 5;

/** Hard daily spend cap on the LLM key, in USD. */
export const DAILY_SPEND_CAP_USD = 5;

/** Estimated cost of one intake call, in USD (used to track the cap). */
export const ESTIMATED_INTAKE_CALL_COST_USD = 0.01;

interface IpBucket {
  timestamps: number[];
}

const ipBuckets = new Map<string, IpBucket>();

interface DaySpend {
  day: string; // YYYY-MM-DD (UTC)
  spentUsd: number;
}

let daySpend: DaySpend = { day: todayUtc(), spentUsd: 0 };

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function resetDayIfNeeded(_now = Date.now()) {
  const today = todayUtc();
  if (daySpend.day !== today) {
    daySpend = { day: today, spentUsd: 0 };
  }
}

/**
 * Checks the per-IP rate limit. Returns true if the request is allowed.
 * Callers must call this BEFORE doing any work.
 */
export function checkRateLimit(ip: string, now = Date.now()): boolean {
  const bucket = ipBuckets.get(ip) ?? { timestamps: [] };
  // Drop timestamps outside the window.
  bucket.timestamps = bucket.timestamps.filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS,
  );
  if (bucket.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipBuckets.set(ip, bucket);
    return false;
  }
  bucket.timestamps.push(now);
  ipBuckets.set(ip, bucket);
  return true;
}

/**
 * Checks whether the daily spend cap has been reached. Returns true if the
 * request is allowed.
 */
export function checkSpendCap(now = Date.now()): boolean {
  resetDayIfNeeded(now);
  return daySpend.spentUsd < DAILY_SPEND_CAP_USD;
}

/**
 * Records the estimated cost of an intake call against the daily cap.
 * Call after a successful (or attempted) LLM call.
 */
export function recordSpend(
  usd: number = ESTIMATED_INTAKE_CALL_COST_USD,
  now = Date.now(),
): void {
  resetDayIfNeeded(now);
  daySpend.spentUsd += usd;
}

/** Current spend today, for the status endpoint / docs. */
export function getSpendToday(): number {
  resetDayIfNeeded();
  return daySpend.spentUsd;
}

/* oxlint-disable-next-line eslint/no-underscore-dangle -- test helper convention */
export function __resetGuardState(): void {
  ipBuckets.clear();
  daySpend = { day: todayUtc(), spentUsd: 0 };
}