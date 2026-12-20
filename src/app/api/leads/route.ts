/**
 * POST /api/leads — captures signups from the two results-page CTAs:
 *  - kind "meterline":  savings over $1,000/month (capture plan)
 *  - kind "price-drop": honest branch under $50/month ("tell me when prices drop")
 *
 * Abuse protection (assignment requirement): per-IP rate limiting (10 / 10 min)
 * plus email validation. Duplicate email+kind pairs are idempotent.
 *
 * STORAGE CAVEAT (be honest in every doc): leads are kept in an in-memory
 * array on the server instance. That is a stand-in for the assignment MVP, not
 * production persistence — serverless instances do not share memory. Phase 4
 * swaps in Supabase + transactional email (see continue.md). No secrets in the
 * repo until then.
 */

import { NextResponse } from "next/server";
import {
  checkLeadRateLimit,
  recordLead,
  validateLeadInput,
} from "@/lib/leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getClientIp(request: Request): string {
  // Vercel sets x-forwarded-for; fall back to a shared bucket otherwise.
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const raw =
    typeof body === "object" && body !== null
      ? (body as { email?: unknown; kind?: unknown })
      : {};

  const validated = validateLeadInput(raw.email, raw.kind);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }

  const ip = getClientIp(request);
  if (!checkLeadRateLimit(ip)) {
    return NextResponse.json(
      { error: "Too many signups from your network. Please try again later." },
      { status: 429 },
    );
  }

  const lead = recordLead(validated);
  if (!lead) {
    // Duplicate (email + kind already captured): success, no second row.
    return NextResponse.json({ ok: true, duplicate: true });
  }
  return NextResponse.json({ ok: true });
}