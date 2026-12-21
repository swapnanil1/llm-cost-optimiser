/**
 * Phase 2 — the server-only Supabase data adapter, tested against a fake
 * Supabase client (no network, no credentials). The fake records every query
 * and answers from a per-test responder, which lets us assert the exact SQL
 * the adapter would run: inserts, the retry-safe request_id lookup, the
 * unique-violation fallbacks, and the RLS-safe public report lookup.
 *
 * See TESTS.md for the separate hosted Supabase smoke test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildReportSnapshot, type ReportSnapshot } from "@/lib/report";
import type { WorkloadLineForm } from "@/lib/workload";

type FakeQuery = {
  table: string;
  op: "insert" | "select" | "upsert";
  values?: unknown;
  opts?: unknown;
  filters: Record<string, unknown>;
};
type FakeResult = {
  data: unknown;
  error: { code: string; message: string } | null;
};

const { fake } = vi.hoisted(() => {
  const state: {
    queries: FakeQuery[];
    responder: (q: FakeQuery) => FakeResult;
    createClientCalls: { url: string; key: string }[];
  } = {
    queries: [],
    responder: () => ({ data: null, error: null }),
    createClientCalls: [],
  };
  return { fake: state };
});

// `server-only` throws unless resolved with the react-server condition; in
// vitest we swap it for an empty module so the adapter can be imported.
vi.mock("server-only", () => ({}));

vi.mock("@supabase/supabase-js", () => {
  const makeBuilder = (table: string) => {
    const q: FakeQuery = { table, op: "select", filters: {} };
    const settle = () => Promise.resolve(fake.responder(q));
    const builder = {
      insert(values: unknown, opts?: unknown) {
        q.op = "insert";
        q.values = values;
        q.opts = opts;
        return builder;
      },
      upsert(values: unknown, opts?: unknown) {
        q.op = "upsert";
        q.values = values;
        q.opts = opts;
        return builder;
      },
      select() {
        return builder;
      },
      eq(column: string, value: unknown) {
        q.filters[column] = value;
        return builder;
      },
      single() {
        fake.queries.push(q);
        return settle();
      },
      maybeSingle() {
        fake.queries.push(q);
        return settle();
      },
      then(
        resolve: (v: { data: unknown; error: { code: string; message: string } | null }) => unknown,
        reject: (reason: unknown) => unknown,
      ) {
        fake.queries.push(q);
        return settle().then(resolve, reject);
      },
    };
    return builder;
  };
  return {
    createClient: (url: string, key: string) => {
      fake.createClientCalls.push({ url, key });
      return { from: (table: string) => makeBuilder(table) };
    },
  };
});

const {
  StorageUnavailableError,
  __resetDbClientForTests,
  getReportById,
  linkLeadToReport,
  saveReport,
  upsertLead,
} = await import("@/lib/db/server");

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

function snapshotFixture(): ReportSnapshot {
  return buildReportSnapshot([formLine()], new Date("2026-12-19T00:00:00.000Z"));
}

const REPORT_ID = "3f2a8d1e-0000-4000-8000-a1b2c3d4e5f6";
const LEAD_ID = "7b8c9d0e-1111-4222-9333-b4c5d6e7f8a9";

const savedEnv = {
  url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_SECRET_KEY,
};

beforeEach(() => {
  fake.queries.length = 0;
  fake.createClientCalls.length = 0;
  fake.responder = () => ({ data: null, error: null });
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "test-secret-key";
  __resetDbClientForTests();
});

afterEach(() => {
  if (savedEnv.url === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = savedEnv.url;
  if (savedEnv.key === undefined) delete process.env.SUPABASE_SECRET_KEY;
  else process.env.SUPABASE_SECRET_KEY = savedEnv.key;
  __resetDbClientForTests();
});

describe("saveReport", () => {
  it("inserts the snapshot with schema version and request id, and returns the new report id", async () => {
    const snapshot = snapshotFixture();
    fake.responder = () => ({ data: { id: REPORT_ID }, error: null });

    const result = await saveReport({ snapshot, requestId: "req-1" });

    expect(result).toEqual({ reportId: REPORT_ID, created: true });
    expect(fake.queries).toHaveLength(1);
    expect(fake.queries[0].table).toBe("reports");
    expect(fake.queries[0].op).toBe("insert");
    expect(fake.queries[0].values).toEqual({
      schema_version: snapshot.schemaVersion,
      snapshot,
      request_id: "req-1",
    });
  });

  it("is retry-safe: a request_id conflict returns the existing report without a second row", async () => {
    fake.responder = (q) =>
      q.op === "insert"
        ? {
            data: null,
            error: {
              code: "23505",
              message:
                'duplicate key value violates unique constraint "reports_request_id_key"',
            },
          }
        : { data: { id: REPORT_ID }, error: null };

    const result = await saveReport({
      snapshot: snapshotFixture(),
      requestId: "req-retry",
    });

    expect(result).toEqual({ reportId: REPORT_ID, created: false });
    expect(fake.queries.map((q) => `${q.table}:${q.op}`)).toEqual([
      "reports:insert",
      "reports:select",
    ]);
    expect(fake.queries[1].filters).toEqual({ request_id: "req-retry" });
  });

  it("throws StorageUnavailableError when the write fails for a non-conflict reason", async () => {
    fake.responder = () => ({
      data: null,
      error: { code: "57014", message: "canceling statement due to statement timeout" },
    });

    await expect(
      saveReport({ snapshot: snapshotFixture(), requestId: "req-down" }),
    ).rejects.toThrow(StorageUnavailableError);
  });
});

describe("getReportById", () => {
  it("returns null for malformed ids without touching the database", async () => {
    expect(await getReportById("not-a-uuid")).toBeNull();
    expect(await getReportById("3f2a8d1e-0000-4000-8000")).toBeNull();
    expect(await getReportById("")).toBeNull();
    expect(fake.queries).toHaveLength(0);
  });

  it("returns the stored snapshot for a known id", async () => {
    const snapshot = snapshotFixture();
    fake.responder = () => ({ data: { snapshot }, error: null });

    expect(await getReportById(REPORT_ID)).toEqual(snapshot);
    expect(fake.queries[0]).toMatchObject({
      table: "reports",
      op: "select",
      filters: { id: REPORT_ID },
    });
  });

  it("returns null when no report has that id", async () => {
    fake.responder = () => ({ data: null, error: null });
    expect(await getReportById(REPORT_ID)).toBeNull();
  });
});

describe("upsertLead", () => {
  it("inserts a new lead with optional fields and returns its id", async () => {
    fake.responder = () => ({ data: { id: LEAD_ID }, error: null });

    const result = await upsertLead({
      email: "alice@example.com",
      kind: "meterline",
      company: "Acme",
      role: "Founder",
      spendBand: "1k-10k",
    });

    expect(result).toEqual({ leadId: LEAD_ID, created: true });
    expect(fake.queries[0].values).toEqual({
      email: "alice@example.com",
      kind: "meterline",
      company: "Acme",
      role: "Founder",
      spend_band: "1k-10k",
    });
  });

  it("returns the existing lead id when email+kind already exists", async () => {
    fake.responder = (q) =>
      q.op === "insert"
        ? {
            data: null,
            error: {
              code: "23505",
              message:
                'duplicate key value violates unique constraint "leads_email_kind_key"',
            },
          }
        : { data: { id: LEAD_ID }, error: null };

    const result = await upsertLead({ email: "alice@example.com", kind: "price-drop" });

    expect(result).toEqual({ leadId: LEAD_ID, created: false });
    expect(fake.queries[1].filters).toEqual({
      email: "alice@example.com",
      kind: "price-drop",
    });
  });

  it("stores null for missing optional fields", async () => {
    fake.responder = () => ({ data: { id: LEAD_ID }, error: null });
    await upsertLead({ email: "bob@example.org", kind: "report-request" });
    expect(fake.queries[0].values).toEqual({
      email: "bob@example.org",
      kind: "report-request",
      company: null,
      role: null,
      spend_band: null,
    });
  });
});

describe("linkLeadToReport", () => {
  it("records the lead-report association idempotently", async () => {
    fake.responder = () => ({ data: null, error: null });

    await linkLeadToReport(LEAD_ID, REPORT_ID);

    expect(fake.queries).toHaveLength(1);
    expect(fake.queries[0].table).toBe("report_deliveries");
    expect(fake.queries[0].op).toBe("upsert");
    expect(fake.queries[0].values).toEqual({
      lead_id: LEAD_ID,
      report_id: REPORT_ID,
    });
    expect(fake.queries[0].opts).toEqual({
      onConflict: "lead_id,report_id",
      ignoreDuplicates: true,
    });
  });

  it("throws StorageUnavailableError when the association write fails", async () => {
    fake.responder = () => ({
      data: null,
      error: { code: "23503", message: "insert or update on table violates foreign key constraint" },
    });

    await expect(linkLeadToReport(LEAD_ID, REPORT_ID)).rejects.toThrow(
      StorageUnavailableError,
    );
  });
});

describe("configuration", () => {
  it("throws StorageUnavailableError and never creates a client when Supabase is not configured", async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;

    await expect(
      saveReport({ snapshot: snapshotFixture(), requestId: "req-x" }),
    ).rejects.toThrow(StorageUnavailableError);
    await expect(upsertLead({ email: "a@b.co", kind: "meterline" })).rejects.toThrow(
      StorageUnavailableError,
    );
    expect(fake.createClientCalls).toHaveLength(0);
  });

  it("creates the client once and reuses it across calls", async () => {
    fake.responder = () => ({ data: { id: LEAD_ID }, error: null });
    await upsertLead({ email: "a@b.co", kind: "meterline" });
    await upsertLead({ email: "c@d.co", kind: "meterline" });
    expect(fake.createClientCalls).toHaveLength(1);
    expect(fake.createClientCalls[0]).toEqual({
      url: "https://example.supabase.co",
      key: "test-secret-key",
    });
  });
});
