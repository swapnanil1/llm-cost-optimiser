/**
 * Phase 2 — POST /api/leads route tests with the Supabase adapter mocked.
 * Pins the privacy contract: a duplicate signup must look EXACTLY like a new
 * one (the response never reveals whether an email was already on file), and
 * a failed database write must never return success.
 */
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mocks } = vi.hoisted(() => ({
  mocks: { upsertLead: vi.fn(), getReportById: vi.fn(), linkLeadToReport: vi.fn() },
}));

vi.mock("@/lib/db/server", () => ({
  ...mocks,
}));

vi.mock("@/lib/api-guard", async (original) => ({
  ...await original<typeof import("@/lib/api-guard")>(),
  reserve: vi.fn(async () => null),
  clientIp: (req: Request) => req.headers.get("x-forwarded-for"),
}));

vi.mock("@/lib/email", () => ({ sendReport: vi.fn() }));
const { POST } = await import("@/app/api/leads/route");

function post(
  body: unknown,
  ip: string,
): Promise<Response> {
  return POST(
    new Request("http://localhost:3000/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getReportById.mockResolvedValue({ schemaVersion: 1 });
});

const REPORT = "bb6bfeff-a7fa-4399-b1ad-fd34d7511330";
const signup = { email: "reader@example.org", kind: "report-request" };

describe("POST /api/leads", () => {
  it("stores a validated signup and returns { ok: true }", async () => {
    mocks.upsertLead.mockResolvedValue({ leadId: "lead-1", created: true });

    const res = await post(
      { email: "  Alice@Example.com ", kind: "meterline" },
      "203.0.113.10",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.upsertLead).toHaveBeenCalledWith({
      email: "alice@example.com",
      kind: "meterline",
      company: null,
      role: null,
      spendBand: null,
    });
  });

  it("passes through optional company, role and spend band", async () => {
    mocks.upsertLead.mockResolvedValue({ leadId: "lead-2", created: true });

    const res = await post(
      {
        email: "bob@example.org",
        kind: "report-request",
        reportId: REPORT,
        company: "Acme",
        role: "CTO",
        spendBand: "1k-10k",
      },
      "203.0.113.11",
    );

    expect(res.status).toBe(200);
    expect(mocks.upsertLead).toHaveBeenCalledWith({
      email: "bob@example.org",
      kind: "report-request",
      company: "Acme",
      role: "CTO",
      spendBand: "1k-10k",
    });
  });

  it("answers a duplicate signup identically — no hint that the email exists", async () => {
    mocks.upsertLead.mockResolvedValue({ leadId: "lead-1", created: false });

    const res = await post(
      { email: "alice@example.com", kind: "meterline" },
      "203.0.113.12",
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data).toEqual({ ok: true });
    expect(data.duplicate).toBeUndefined();
  });

  it("returns 503 — never success — when the database write fails", async () => {
    mocks.upsertLead.mockRejectedValue(new Error("connection refused"));

    const res = await post(
      { email: "alice@example.com", kind: "meterline" },
      "203.0.113.13",
    );

    expect(res.status).toBe(503);
    const data = (await res.json()) as { ok?: boolean; error?: string };
    expect(data.ok).toBeUndefined();
    expect(data.error).toBeTruthy();
  });

  it("rejects invalid emails with 400 and never writes", async () => {
    const res = await post(
      { email: "not-an-email", kind: "meterline" },
      "203.0.113.14",
    );
    expect(res.status).toBe(400);
    expect(mocks.upsertLead).not.toHaveBeenCalled();
  });

  it("rate-limits the 11th submission from one IP within the window", async () => {
    mocks.upsertLead.mockResolvedValue({ leadId: "lead-3", created: true });
    const ip = "198.51.100.200";
    for (let i = 0; i < 10; i++) {
      // Sequential on purpose: the in-memory limiter mutates per call.
      /* oxlint-disable-next-line eslint/no-await-in-loop */
      const res = await post(
        { email: `user${i}@example.com`, kind: "meterline" },
        ip,
      );
      expect(res.status).toBe(200);
    }
    const blocked = await post(
      { email: "user10@example.com", kind: "meterline" },
      ip,
    );
    expect(blocked.status).toBe(429);
    expect(mocks.upsertLead).toHaveBeenCalledTimes(10);
  });

  it("rejects missing, malformed and nonexistent reports before saving contact data", async () => {
    mocks.getReportById.mockResolvedValue(null);
    await Promise.all([undefined, 123, "bad", REPORT].map(async (reportId) => {
      const res = await post({ ...signup, reportId }, "203.0.113.51");
      expect(res.status).toBe(400);
    }));
    expect(mocks.upsertLead).not.toHaveBeenCalled();
    expect(mocks.linkLeadToReport).not.toHaveBeenCalled();
  });

  it("links a returning lead to two reports and retries the same pair", async () => {
    const second = "ae3cbef7-3e51-4b40-94bc-435347c2fba4";
    mocks.upsertLead.mockResolvedValue({ leadId: "existing", created: false });
    await Promise.all([REPORT, REPORT, second].map(async (reportId) => {
      const res = await post({ ...signup, reportId }, "203.0.113.52");
      expect(await res.json()).toEqual({ ok: true });
    }));
    expect(mocks.linkLeadToReport.mock.calls).toEqual([
      ["existing", REPORT], ["existing", REPORT], ["existing", second],
    ]);
  });

  it("returns 503 on lookup failure without saving a lead", async () => {
    mocks.getReportById.mockRejectedValue(new Error("offline"));
    expect((await post({ ...signup, reportId: REPORT }, "203.0.113.53")).status).toBe(503);
    expect(mocks.upsertLead).not.toHaveBeenCalled();
  });

  it("returns 503 on association failure and succeeds on retry", async () => {
    mocks.upsertLead.mockResolvedValue({ leadId: "retry" });
    mocks.linkLeadToReport.mockRejectedValueOnce(new Error("offline"));
    const submit = () => post({ ...signup, reportId: REPORT }, "203.0.113.54");
    expect((await submit()).status).toBe(503);
    expect((await submit()).status).toBe(200);
  });
});

it("checks the recipient quota before writing or sending", async () => {
  const { reserve } = await import("@/lib/api-guard");
  const { sendReport } = await import("@/lib/email");
  vi.mocked(reserve).mockResolvedValueOnce(null).mockResolvedValueOnce(
    new NextResponse(null, { status: 429 }),
  );
  const res = await post({ ...signup, reportId: REPORT }, "203.0.113.55");
  expect(res.status).toBe(429);
  expect(reserve).toHaveBeenLastCalledWith("recipient", signup.email);
  expect(mocks.upsertLead).not.toHaveBeenCalled();
  expect(sendReport).not.toHaveBeenCalled();
});

it("links the report before delivery and never confirms a failed email", async () => {
  const { sendReport } = await import("@/lib/email");
  mocks.upsertLead.mockResolvedValue({ leadId: "reader", created: true });
  vi.mocked(sendReport).mockRejectedValueOnce(new Error("timeout"));
  const res = await post({ ...signup, reportId: REPORT }, "203.0.113.56");
  expect(res.status).toBe(503);
  expect(mocks.linkLeadToReport).toHaveBeenCalledBefore(vi.mocked(sendReport));
  expect(sendReport).toHaveBeenCalledWith("reader", REPORT, signup.email);
});

it("keeps call requests and alert signups separate from report delivery", async () => {
  const { sendReport } = await import("@/lib/email");
  mocks.upsertLead.mockResolvedValue({ leadId: "reader", created: true });
  await post({ ...signup, kind: "meterline" }, "203.0.113.57");
  await post({ ...signup, kind: "price-drop" }, "203.0.113.58");
  expect(sendReport).not.toHaveBeenCalled();
});
