/**
 * POST /api/leads — captures signups from the results-page CTAs:
 *  - kind "meterline":      savings over $1,000/month (capture plan)
 *  - kind "price-drop":     honest branch under $50/month ("tell me when prices drop")
 *  - kind "report-request": save-my-report-by-email CTA (Phase 2)
 *
 * Leads persist durably through the server-only Supabase adapter; contact
 * data never leaves the server side. Abuse protection (assignment
 * requirement): per-IP rate limiting (10 / 10 min) plus email validation.
 *
 * PRIVACY CONTRACT: a duplicate (email, kind) signup gets the EXACT same
 * response as a new one — the API never reveals whether an address was
 * already on file. A failed database write returns 503, never success.
 */

import { NextResponse } from "next/server";

import { getReportById, linkLeadToReport, upsertLead } from "@/lib/db/server";
import { checkLeadRateLimit, validateLeadInput } from "@/lib/leads";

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
      ? (body as {
          reportId?: unknown;
          email?: unknown;
          kind?: unknown;
          company?: unknown;
          role?: unknown;
          spendBand?: unknown;
        })
      : {};

  const validated = validateLeadInput(raw.email, raw.kind, {
    company: raw.company,
    role: raw.role,
    spendBand: raw.spendBand,
  });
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

  try {
    const reportId = raw.reportId;
    if (validated.kind === "report-request" || reportId !== undefined) {
      if (typeof reportId !== "string" || !(await getReportById(reportId))) {
        return NextResponse.json(
          { error: "An existing report ID is required." },
          { status: 400 },
        );
      }
    }

    // created/duplicate is deliberately NOT surfaced: identical responses.
    const { leadId } = await upsertLead({
      email: validated.email,
      kind: validated.kind,
      company: validated.company,
      role: validated.role,
      spendBand: validated.spendBand,
    });
    // Retry both operations safely if the association failed on an earlier try.
    if (typeof reportId === "string") {
      await linkLeadToReport(leadId, reportId);
    }
  } catch {
    // StorageUnavailableError or anything else: never report success.
    return NextResponse.json(
      { error: "We couldn't save your signup right now. Please try again." },
      { status: 503 },
    );
  }
  return NextResponse.json({ ok: true });
}
