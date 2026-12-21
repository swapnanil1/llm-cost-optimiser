/**
 * POST /api/reports — explicit "save / share this report" (Phase 2).
 *
 * The client sends the validated workload lines plus a client-generated
 * request id (crypto.randomUUID()). The server RECOMPUTES the report snapshot
 * from those lines via the shared pure spine (src/lib/report.ts), so a forged
 * body can never inject totals, emails or company names — unknown keys are
 * dropped by validateReportRequest and the snapshot shape is fixed.
 *
 * Persistence is once-per-request-id: a retry resolves to the same report.
 * The returned URL is built from the trusted APP_URL env, never from the
 * request origin. A failed database write returns 503 — never success.
 *
 * NOTE: the public /report/[id] page itself lands in Phase 3; this endpoint
 * only creates and links the report. Rate limiting / abuse protection for
 * this endpoint is Phase 5 work (shared atomic counters); today the caps in
 * validateReportRequest (max lines, bounded integers/shares) bound each call.
 */
import { NextResponse } from "next/server";

import { saveReport } from "@/lib/db/server";
import { buildReportSnapshot, validateReportRequest } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Client-generated idempotency keys: crypto.randomUUID() fits this shape. */
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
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

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "request: expected a JSON object" },
      { status: 400 },
    );
  }

  const { lines: rawLines, requestId } = body;
  if (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId)) {
    return NextResponse.json(
      {
        error:
          "requestId: expected a random UUID (v4)",
      },
      { status: 400 },
    );
  }

  const validated = validateReportRequest({ lines: rawLines });
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.errors.join("; ") },
      { status: 400 },
    );
  }

  // Fail fast BEFORE persisting: without a trusted APP_URL we cannot hand
  // back a usable link, and an orphan report row helps nobody.
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (!appUrl) {
    return NextResponse.json(
      { error: "Sharing is not configured on this server (APP_URL missing)." },
      { status: 503 },
    );
  }

  // Recompute from validated lines — the client's numbers are never trusted.
  const snapshot = buildReportSnapshot(validated.lines);

  try {
    const { reportId } = await saveReport({ snapshot, requestId });
    return NextResponse.json({
      reportId,
      reportUrl: `${appUrl}/report/${reportId}`,
    });
  } catch {
    // StorageUnavailableError or anything else: never report success.
    return NextResponse.json(
      { error: "We couldn't save your report right now. Please try again." },
      { status: 503 },
    );
  }
}
