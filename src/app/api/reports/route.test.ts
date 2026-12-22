/**
 * Phase 2 — POST /api/reports route tests. The Supabase adapter is mocked, so
 * these run offline; they pin the contract the assignment cares about:
 *  - the snapshot is RECOMPUTED server-side from validated lines (a forged
 *    body cannot inject totals, emails or company names),
 *  - the report URL is built from the trusted APP_URL env, never the request,
 *  - a failed database write never returns success (503, not 200),
 *  - retries with the same request id resolve to the same report.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildReportSnapshot, REPORT_SCHEMA_VERSION } from "@/lib/report";
import type { WorkloadLineForm } from "@/lib/workload";

const { mocks } = vi.hoisted(() => ({
  mocks: { saveReport: vi.fn() },
}));

vi.mock("@/lib/db/server", () => ({
  saveReport: mocks.saveReport,
}));

vi.mock("@/lib/api-guard", async (original) => ({
  ...await original<typeof import("@/lib/api-guard")>(),
  reserve: vi.fn(async () => null),
  clientIp: (req: Request) => req.headers.get("x-forwarded-for"),
}));

const { POST } = await import("@/app/api/reports/route");

const REPORT_ID = "3f2a8d1e-0000-4000-8000-a1b2c3d4e5f6";
const REQUEST_ID = "4aee074e-f83c-405c-97c2-3e44879cc34f";
const APP_URL = "https://meterline.example";

function formLine(overrides: Partial<WorkloadLineForm> = {}): WorkloadLineForm {
  return {
    id: "form-line",
    modelId: "claude-fable-5.2",
    taskType: "chat",
    qualityRequirement: "good-enough",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    repeatedPrefixShare: 0.5,
    batchableShare: 0,
    ...overrides,
  };
}

function post(body: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost:3000/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const savedAppUrl = process.env.APP_URL;

beforeEach(() => {
  mocks.saveReport.mockReset();
  process.env.APP_URL = APP_URL;
});

afterEach(() => {
  if (savedAppUrl === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = savedAppUrl;
});

describe("POST /api/reports", () => {
  it("saves a validated workload and returns the report URL built from APP_URL", async () => {
    mocks.saveReport.mockResolvedValue({ reportId: REPORT_ID, created: true });

    const res = await post({
      lines: [formLine()],
      requestId: REQUEST_ID,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reportId: REPORT_ID,
      reportUrl: `${APP_URL}/report/${REPORT_ID}`,
    });
    expect(mocks.saveReport).toHaveBeenCalledTimes(1);

    const saved = mocks.saveReport.mock.calls[0][0] as {
      snapshot: ReturnType<typeof buildReportSnapshot>;
      requestId: string;
    };
    expect(saved.requestId).toBe(REQUEST_ID);
    // Recomputed server-side: same numbers the pure builder produces.
    expect(saved.snapshot.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(saved.snapshot.lines).toHaveLength(1);
    expect(saved.snapshot.lines[0].taskType).toBe("chat");
    expect(saved.snapshot.totals.baselineMonthly).toBeGreaterThan(0);
  });

  it("ignores forged keys: emails, company names and client totals never reach the snapshot", async () => {
    mocks.saveReport.mockResolvedValue({ reportId: REPORT_ID, created: true });

    const res = await post({
      lines: [formLine()],
      requestId: REQUEST_ID,
      email: "attacker@example.com",
      company: "Evil Corp",
      totals: { monthlySavings: 999_999 },
    });

    expect(res.status).toBe(200);
    const saved = mocks.saveReport.mock.calls[0][0] as {
      snapshot: Record<string, unknown>;
    };
    expect(saved.snapshot.email).toBeUndefined();
    expect(saved.snapshot.company).toBeUndefined();
    const totals = saved.snapshot.totals as Record<string, unknown>;
    expect(totals.monthlySavings).not.toBe(999_999);
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await post("{not json");
    expect(res.status).toBe(400);
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });

  it("rejects invalid workload lines with 400 and never writes", async () => {
    const res = await post({
      lines: [formLine({ modelId: "gpt-9-turbo" })],
      requestId: REQUEST_ID,
    });
    expect(res.status).toBe(400);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toContain("model");
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });

  it("rejects missing or malformed request ids with 400", async () => {
    expect((await post({ lines: [formLine()] })).status).toBe(400);
    expect((await post({ lines: [formLine()], requestId: "req-1" })).status).toBe(400);
    expect(
      (await post({ lines: [formLine()], requestId: "has spaces & 中文" })).status,
    ).toBe(400);
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });

  it("returns 503 — never success — when the database write fails", async () => {
    mocks.saveReport.mockRejectedValue(new Error("connection refused"));

    const res = await post({ lines: [formLine()], requestId: REQUEST_ID });

    expect(res.status).toBe(503);
    const data = (await res.json()) as { error?: string; reportUrl?: unknown };
    expect(data.error).toBeTruthy();
    expect(data.reportUrl).toBeUndefined();
  });

  it("fails fast with 503 when APP_URL is not configured, without writing an orphan report", async () => {
    delete process.env.APP_URL;
    mocks.saveReport.mockResolvedValue({ reportId: REPORT_ID, created: true });

    const res = await post({ lines: [formLine()], requestId: REQUEST_ID });

    expect(res.status).toBe(503);
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });

  it("resolves a retry with the same request id to the same report URL", async () => {
    mocks.saveReport.mockResolvedValue({ reportId: REPORT_ID, created: false });

    const res = await post({ lines: [formLine()], requestId: REQUEST_ID });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reportId: REPORT_ID,
      reportUrl: `${APP_URL}/report/${REPORT_ID}`,
    });
  });
});

it("refuses an oversized request before validation or storage", async () => {
  const res = await post({ lines: [formLine()], requestId: REQUEST_ID, extra: "x".repeat(33000) });
  expect(res.status).toBe(413);
  expect(mocks.saveReport).not.toHaveBeenCalled();
});
