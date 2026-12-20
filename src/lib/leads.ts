/**
 * Lead capture for the two results-page CTAs:
 *  - "meterline":   shown when monthly savings exceed $1,000 ("capture plan")
 *  - "price-drop":  shown on the honest branch (< $50/month savings)
 *
 * Deliberately dependency-free and importable from both the API route and the
 * test suite (no `next/*` imports here). The rate limiter follows the same
 * in-memory pattern as lib/intake/guard.ts but is kept separate so intake and
 * lead capture never share a budget.
 *
 * STORAGE CAVEAT: the store below is IN-MEMORY on purpose for the assignment
 * MVP. Serverless instances do not share memory, so this is a stand-in, not
 * production persistence — see continue.md (Phase 4: Supabase + transactional
 * email). Do not describe this as "real backend storage" in any customer-facing
 * copy until that swap lands.
 */

export const LEAD_KINDS = ["meterline", "price-drop"] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];

export interface Lead {
  email: string;
  kind: LeadKind;
  /** ISO 8601 timestamp. */
  createdAt: string;
}

/** RFC 5321 upper bound on email addresses, used as a sanity cap. */
const EMAIL_MAX_LENGTH = 254;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 10; // leads are cheap; slightly generous per IP

interface IpBucket {
  timestamps: number[];
}
const ipBuckets = new Map<string, IpBucket>();
const leads: Lead[] = [];

export function isLeadKind(value: string): value is LeadKind {
  return (LEAD_KINDS as readonly string[]).includes(value);
}

export type LeadValidation =
  | { ok: true; email: string; kind: LeadKind }
  | { ok: false; error: string };

/** Validate untrusted request-body fields. Never throws. */
export function validateLeadInput(
  email: unknown,
  kind: unknown,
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
  return { ok: true, email: trimmed.toLowerCase(), kind };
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

/**
 * Record a lead. Duplicate email+kind pairs are ignored (idempotent), so a
 * double-click or a retry never creates two rows. Returns the stored lead, or
 * null when it was a duplicate.
 */
export function recordLead(
  lead: { email: string; kind: LeadKind },
  now: Date = new Date(),
): Lead | null {
  const exists = leads.some(
    (l) => l.email === lead.email && l.kind === lead.kind,
  );
  if (exists) return null;
  const stored: Lead = {
    email: lead.email,
    kind: lead.kind,
    createdAt: now.toISOString(),
  };
  leads.push(stored);
  return stored;
}

/** Read the captured leads (tests today; an export endpoint later). */
export function getLeads(): readonly Lead[] {
  return leads;
}

/** Test hook: reset all mutable state between tests. */
/* oxlint-disable-next-line eslint/no-underscore-dangle -- test helper convention */
export function __resetLeadsState(): void {
  ipBuckets.clear();
  leads.length = 0;
}