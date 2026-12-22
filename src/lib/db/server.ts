/**
 * Phase 2 — server-only Supabase data adapter.
 *
 * This module is the ONLY place privileged database credentials are touched.
 * It is `server-only`, so any attempt to import it from a Client Component
 * fails at build time. The Supabase client is created lazily from
 * NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY (a service/secret key bypasses row-level
 * security, which is exactly why it must never reach the browser).
 *
 * Deliberate omissions (assignment security requirements):
 *  - No "list reports", no contact-data queries, no delivery-state queries.
 *    The only read path is getReportById — a lookup by public report id.
 *  - upsertLead never tells the caller whether the email was already known;
 *    the API route returns the same success response either way.
 *
 * Every failure throws StorageUnavailableError. Callers (API routes) must map
 * that to a non-success HTTP response — a failed database write must never be
 * presented as success.
 */
import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { ReportSnapshot } from "@/lib/report";
import type { LeadKind } from "@/lib/leads";

/** Raised when the database is unconfigured or a query fails. */
export class StorageUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

/** Postgres unique-violation SQLSTATE, used for retry-safe idempotency. */
const UNIQUE_VIOLATION = "23505";

/** Canonical UUID shape; anything else is rejected before touching the DB. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cachedClient: SupabaseClient | null = null;

/** Test hook: drop the cached client so env changes take effect. */
/* oxlint-disable-next-line eslint/no-underscore-dangle -- test helper convention */
export function __resetDbClientForTests(): void {
  cachedClient = null;
}

export function getClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const url = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) {
    throw new StorageUnavailableError(
      "Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY missing).",
    );
  }
  cachedClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === UNIQUE_VIOLATION;
}

export interface SaveReportInput {
  /** The public, versioned snapshot. Contains no email or company data. */
  snapshot: ReportSnapshot;
  /** Client-generated idempotency key; retries reuse the same report. */
  requestId: string;
}

/**
 * Persist a report snapshot. Persist-once-per-request-id semantics: the first
 * insert wins; a conflicting retry looks the existing row up by request_id and
 * returns its id with `created: false`, so a double-click or network retry
 * never produces two reports.
 */
export async function saveReport(
  input: SaveReportInput,
): Promise<{ reportId: string; created: boolean }> {
  const client = getClient();
  const inserted = await client
    .from("reports")
    .insert({
      schema_version: input.snapshot.schemaVersion,
      snapshot: input.snapshot,
      request_id: input.requestId,
    })
    .select("id")
    .single();

  if (!inserted.error && inserted.data) {
    return { reportId: (inserted.data as { id: string }).id, created: true };
  }
  if (isUniqueViolation(inserted.error)) {
    const existing = await client
      .from("reports")
      .select("id")
      .eq("request_id", input.requestId)
      .single();
    if (!existing.error && existing.data) {
      return { reportId: (existing.data as { id: string }).id, created: false };
    }
  }
  throw new StorageUnavailableError(
    `Could not save the report: ${inserted.error?.message ?? "unknown database error"}`,
  );
}

/**
 * Look a report up by its PUBLIC id — the only read the adapter offers.
 * Malformed ids return null without a database round-trip; unknown ids
 * return null. Throws StorageUnavailableError only on real query failures.
 */
export async function getReportById(
  id: string,
): Promise<ReportSnapshot | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const client = getClient();
  const { data, error } = await client
    .from("reports")
    .select("snapshot")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new StorageUnavailableError(
      `Could not load the report: ${error.message}`,
    );
  }
  if (!data) return null;
  return (data as { snapshot: ReportSnapshot }).snapshot;
}

export interface UpsertLeadInput {
  /** Already normalised (trimmed, lower-cased) by validateLeadInput. */
  email: string;
  kind: LeadKind;
  company?: string | null;
  role?: string | null;
  spendBand?: string | null;
}

/**
 * Insert a lead, or return the existing one when (email, kind) is already
 * captured. The `created` flag is for internal bookkeeping only — API routes
 * must not surface whether the email was already known.
 */
export async function upsertLead(
  input: UpsertLeadInput,
): Promise<{ leadId: string; created: boolean }> {
  const client = getClient();
  const inserted = await client
    .from("leads")
    .insert({
      email: input.email,
      kind: input.kind,
      company: input.company ?? null,
      role: input.role ?? null,
      spend_band: input.spendBand ?? null,
    })
    .select("id")
    .single();

  if (!inserted.error && inserted.data) {
    return { leadId: (inserted.data as { id: string }).id, created: true };
  }
  if (isUniqueViolation(inserted.error)) {
    const existing = await client
      .from("leads")
      .select("id")
      .eq("email", input.email)
      .eq("kind", input.kind)
      .single();
    if (!existing.error && existing.data) {
      return { leadId: (existing.data as { id: string }).id, created: false };
    }
  }
  throw new StorageUnavailableError(
    `Could not save the signup: ${inserted.error?.message ?? "unknown database error"}`,
  );
}

/**
 * Associate a lead with a report (private table; never exposed publicly).
 * Idempotent per (lead, report) pair, so the same report can be linked once
 * while one address may link many reports.
 */
export async function linkLeadToReport(
  leadId: string,
  reportId: string,
): Promise<void> {
  const client = getClient();
  // upsert + ignoreDuplicates => INSERT ... ON CONFLICT DO NOTHING: linking
  // the same (lead, report) pair twice is a no-op, never an error.
  const { error } = await client
    .from("report_deliveries")
    .upsert(
      { lead_id: leadId, report_id: reportId },
      { onConflict: "lead_id,report_id", ignoreDuplicates: true },
    );
  if (error) {
    throw new StorageUnavailableError(
      `Could not link the report to the signup: ${error.message}`,
    );
  }
}
