/**
 * Lead-capture validation and rate limiting for the results-page CTAs:
 *  - "meterline":      shown when monthly savings exceed $1,000 ("capture plan")
 *  - "price-drop":     shown on the honest branch (< $50/month savings)
 *  - "report-request": save-my-report-by-email CTA (Phase 2; email delivery
 *                      itself lands in Phase 4)
 *
 * Deliberately dependency-free and importable from both the API route and the
 * test suite (no `next/*` imports here). Durable writes live in the
 * server-only Supabase adapter (src/lib/db/server.ts); this module only
 * validates and rate-limits untrusted input.
 *
 * The rate limiter is still per-process memory (same stopgap as
 * lib/intake/guard.ts) — Phase 5 replaces it with shared atomic counters.
 */

export const LEAD_KINDS = [
  "meterline",
  "price-drop",
  "report-request",
] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];

/** RFC 5321 upper bound on email addresses, used as a sanity cap. */
const EMAIL_MAX_LENGTH = 254;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sanity caps for the optional Phase 4 profile fields. */
const COMPANY_MAX_LENGTH = 200;
const ROLE_MAX_LENGTH = 120;
const SPEND_BAND_MAX_LENGTH = 60;

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 10; // leads are cheap; slightly generous per IP

interface IpBucket {
  timestamps: number[];
}
const ipBuckets = new Map<string, IpBucket>();

export function isLeadKind(value: string): value is LeadKind {
  return (LEAD_KINDS as readonly string[]).includes(value);
}

export interface LeadOptionalFields {
  company?: unknown;
  role?: unknown;
  spendBand?: unknown;
}

export type LeadValidation =
  | {
      ok: true;
      email: string;
      kind: LeadKind;
      company: string | null;
      role: string | null;
      spendBand: string | null;
    }
  | { ok: false; error: string };

/** Trim an optional field: blank/absent → null; wrong type or oversized → error. */
function normaliseOptionalField(
  value: unknown,
  maxLength: number,
  label: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== "string") {
    return { ok: false, error: `${label} must be text.` };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > maxLength) {
    return { ok: false, error: `${label} is too long.` };
  }
  return { ok: true, value: trimmed };
}

/** Validate untrusted request-body fields. Never throws. */
export function validateLeadInput(
  email: unknown,
  kind: unknown,
  extra: LeadOptionalFields = {},
): LeadValidation {
  if (typeof email !== "string" || email.trim().length === 0) {
    return { ok: false, error: "Email is required." };
  }
  const trimmed = email.trim();
  if (trimmed.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(trimmed)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  if (typeof kind !== "string" || !isLeadKind(kind)) {
    return { ok: false, error: "Unknown signup kind." };
  }
  const company = normaliseOptionalField(
    extra.company,
    COMPANY_MAX_LENGTH,
    "Company",
  );
  if (!company.ok) return { ok: false, error: company.error };
  const role = normaliseOptionalField(extra.role, ROLE_MAX_LENGTH, "Role");
  if (!role.ok) return { ok: false, error: role.error };
  const spendBand = normaliseOptionalField(
    extra.spendBand,
    SPEND_BAND_MAX_LENGTH,
    "Spend band",
  );
  if (!spendBand.ok) return { ok: false, error: spendBand.error };
  return {
    ok: true,
    email: trimmed.toLowerCase(),
    kind,
    company: company.value,
    role: role.value,
    spendBand: spendBand.value,
  };
}

/**
 * True when this IP is allowed to submit; records the attempt when allowed.
 * Sliding window, same shape as the intake guard.
 */
export function checkLeadRateLimit(ip: string, now = Date.now()): boolean {
  let bucket = ipBuckets.get(ip);
  if (!bucket) {
    bucket = { timestamps: [] };
    ipBuckets.set(ip, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS,
  );
  if (bucket.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  bucket.timestamps.push(now);
  return true;
}

/** Test hook: reset the in-memory rate-limiter buckets between tests. */
/* oxlint-disable-next-line eslint/no-underscore-dangle -- test helper convention */
export function __resetLeadsState(): void {
  ipBuckets.clear();
}