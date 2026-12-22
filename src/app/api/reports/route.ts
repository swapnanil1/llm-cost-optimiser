import { clientIp, readBody, reserve } from "@/lib/api-guard";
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
  const parsedBody = await readBody(request, 32768);
  if (parsedBody instanceof Response) return parsedBody;
  const body = parsedBody.value;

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
  const denied = await reserve("reports", clientIp(request));
  if (denied) return denied;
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
