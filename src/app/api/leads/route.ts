import { clientIp, readBody, reserve } from "@/lib/api-guard";
import { NextResponse } from "next/server";

import { getReportById, linkLeadToReport, upsertLead } from "@/lib/db/server";
import { sendReport } from "@/lib/email";
import { checkLeadRateLimit, validateLeadInput } from "@/lib/leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const parsedBody = await readBody(request, 4096);
  if (parsedBody instanceof Response) return parsedBody;
  const body = parsedBody.value;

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

  const ip = clientIp(request);
  if (!checkLeadRateLimit(ip)) {
    return NextResponse.json(
      { error: "Too many signups from your network. Please try again later." },
      { status: 429 },
    );
  }

  const denied = await reserve("leads", ip);
  if (denied) return denied;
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

    if (validated.kind === "report-request") {
      const limited = await reserve("recipient", validated.email);
      if (limited) return limited;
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
      if (validated.kind === "report-request") {
        try {
          await sendReport(leadId, reportId.toLowerCase(), validated.email);
        } catch {
          return NextResponse.json(
            { error: "Email could not be confirmed. Your link is saved. Copy it or retry." },
            { status: 503 },
          );
        }
      }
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
