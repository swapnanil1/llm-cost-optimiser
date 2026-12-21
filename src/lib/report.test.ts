/**
 * Phase-1 tests for the shared report module:
 *
 * - the task-type tier floor (MODEL_TIERS.md decision #1) is enforced in
 *   code, not just documented;
 * - `toEngineLines` is the one conversion, shared by preview and server;
 * - `buildReportSnapshot` freezes numbers + date + pricing version and is
 *   byte-identical between the preview path and the validated-server path;
 * - `validateReportRequest` rejects malformed/oversized/forged bodies and
 *   never lets client-supplied totals, labels or emails into a snapshot.
 */

import { describe, expect, it } from "vitest";
import { optimizeWorkload } from "@/lib/cost-engine/engine";
import {
  MAX_REPORT_LINES,
  PRICING_VERSION,
  REPORT_SCHEMA_VERSION,
  buildLineKeys,
  buildReportSnapshot,
  toEngineLines,
  validateReportRequest,
  validateWorkloadForPreview,
} from "@/lib/report";
import { CHECKED_AT } from "@/lib/pricing/models";
import {
  MAX_WORKLOAD_LINES,
  REQUESTS_PER_MONTH_MAX,
  TOKENS_MAX,
  effectiveTierFor,
  type WorkloadLineForm,
} from "@/lib/workload";
import {
  MAX_INTAKE_LINES,
  validateIntakeResponse,
} from "@/lib/intake/schema";

const NOW = new Date("2026-12-19T12:00:00.000Z");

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

/** A three-line portfolio: a downgrade, a batchable line, and an agentic line
 *  whose task-type floor must keep the recommendation at frontier tier. */
const FIXTURE: WorkloadLineForm[] = [
  formLine(),
  formLine({
    id: "form-line-2",
    modelId: "gpt-6.3-astra",
    taskType: "classification-extraction",
    qualityRequirement: "cheapest-that-works",
    batchableShare: 0.3,
  }),
  formLine({
    id: "form-line-3",
    modelId: "claude-fable-5.2",
    taskType: "agentic-multi-step",
    qualityRequirement: "cheapest-that-works",
  }),
];

describe("effectiveTierFor — task-type floor (MODEL_TIERS.md decision #1)", () => {
  it("holds agentic lines at frontier even for 'cheapest that works'", () => {
    expect(effectiveTierFor("agentic-multi-step", "cheapest-that-works")).toBe(
      "frontier",
    );
  });

  it("keeps agentic lines at frontier for 'good enough' (floor stricter than mid)", () => {
    expect(effectiveTierFor("agentic-multi-step", "good-enough")).toBe(
      "frontier",
    );
  });

  it("is a no-op for agentic lines that already require frontier", () => {
    expect(effectiveTierFor("agentic-multi-step", "must-stay-frontier")).toBe(
      "frontier",
    );
  });

  it("does not floor other task types — budget stays allowed", () => {
    expect(effectiveTierFor("chat", "cheapest-that-works")).toBe("budget");
    expect(
      effectiveTierFor("classification-extraction", "cheapest-that-works"),
    ).toBe("budget");
    expect(effectiveTierFor("summarisation", "cheapest-that-works")).toBe(
      "budget",
    );
    expect(effectiveTierFor("code-generation", "cheapest-that-works")).toBe(
      "budget",
    );
    expect(effectiveTierFor("rag-qa", "cheapest-that-works")).toBe("budget");
  });

  it("lets the quality requirement win when it is stricter than the floor", () => {
    expect(effectiveTierFor("chat", "must-stay-frontier")).toBe("frontier");
    expect(effectiveTierFor("rag-qa", "good-enough")).toBe("mid");
  });
});

describe("toEngineLines — the one conversion", () => {
  it("maps volume fields, rounds repeated prefix tokens, and drops client ids", () => {
    const [engineLine] = toEngineLines([
      formLine({ avgInputTokens: 2_001, repeatedPrefixShare: 0.5 }),
    ]);
    // 2_001 * 0.5 = 1_000.5 → rounds to 1_001 (banker's rounding avoided by Math.round)
    expect(engineLine).toEqual({
      modelId: "claude-fable-5.2",
      requiredTier: "mid", // chat + good-enough
      requestsPerMonth: 100_000,
      avgInputTokens: 2_001,
      avgOutputTokens: 500,
      repeatedPrefixTokens: 1_001,
      batchableShare: 0,
    });
    expect(engineLine).not.toHaveProperty("id");
  });

  it("applies the effective tier, so an agentic line can never be under-frontier", () => {
    const [agentic] = toEngineLines([
      formLine({ taskType: "agentic-multi-step", qualityRequirement: "cheapest-that-works" }),
    ]);
    expect(agentic.requiredTier).toBe("frontier");
  });
});

describe("buildReportSnapshot — versioned, frozen numbers", () => {
  it("matches the engine totals for the same lines (preview ≡ engine)", () => {
    const snapshot = buildReportSnapshot(FIXTURE, NOW);
    const engine = optimizeWorkload(toEngineLines(FIXTURE));
    expect(snapshot.totals.baselineMonthly).toBe(engine.totalBaselineMonthly);
    expect(snapshot.totals.optimizedMonthly).toBe(engine.totalOptimizedMonthly);
    expect(snapshot.totals.monthlySavings).toBe(engine.totalMonthlySavings);
    expect(snapshot.totals.annualSavings).toBe(engine.totalAnnualSavings);
    expect(snapshot.totals.meterlineDiscountMonthly).toBe(
      engine.meterlineDiscountMonthly,
    );
  });

  it("stamps schema version, calculation date and pricing version", () => {
    const snapshot = buildReportSnapshot(FIXTURE, NOW);
    expect(snapshot.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(snapshot.computedAt).toBe(NOW.toISOString());
    expect(snapshot.pricingVersion).toBe(PRICING_VERSION);
    expect(snapshot.pricingVersion).toBe(CHECKED_AT);
  });

  it("keeps an agentic 'cheapest that works' line at frontier tier end to end", () => {
    const snapshot = buildReportSnapshot(FIXTURE, NOW);
    const agenticLine = snapshot.lines[2];
    expect(agenticLine.taskType).toBe("agentic-multi-step");
    expect(agenticLine.recommendedModel.tier).toBe("frontier");
    // ...and every option in its comparison table respects the same floor.
    for (const opt of agenticLine.topOptions) {
      expect(opt.model.tier).toBe("frontier");
    }
  });

  it("preserves lever order and the no-double-counting identity per line", () => {
    const snapshot = buildReportSnapshot(FIXTURE, NOW);
    const ORDER = [
      "upgrade",
      "downgrade",
      "caching",
      "batch",
      "routing",
      "committed-capacity",
    ] as const;
    for (const line of snapshot.lines) {
      const levers = line.leverContributions.map((c) => c.lever);
      // order is a subsequence of the canonical lever order
      let cursor = 0;
      for (const lever of levers) {
        const idx = ORDER.indexOf(lever);
        expect(idx).toBeGreaterThanOrEqual(cursor);
        cursor = idx + 1;
      }
      // contributions sum exactly to the line's savings
      const sum = line.leverContributions.reduce(
        (acc, c) => acc + c.monthlySavings,
        0,
      );
      expect(sum).toBeCloseTo(line.totalMonthlySavings, 9);
    }
  });

  it("embeds the top-3 comparison with the recommended model first", () => {
    const snapshot = buildReportSnapshot(FIXTURE, NOW);
    for (const line of snapshot.lines) {
      expect(line.topOptions.length).toBeGreaterThan(0);
      expect(line.topOptions.length).toBeLessThanOrEqual(3);
      expect(line.topOptions[0].model.id).toBe(line.recommendedModel.id);
      for (const opt of line.topOptions) {
        expect(opt.tradeOff.length).toBeGreaterThan(0);
      }
    }
  });

  it("produces a JSON-serializable snapshot that survives a round trip", () => {
    const snapshot = buildReportSnapshot(FIXTURE, NOW);
    const reparsed = JSON.parse(JSON.stringify(snapshot));
    expect(reparsed).toEqual(snapshot);
    // A stored snapshot renders as-is — no recomputation against later prices.
  });
});

describe("validateReportRequest — the server-side gate", () => {
  it("accepts a valid request and generates internal line ids", () => {
    const result = validateReportRequest({
      lines: [
        { ...formLine(), id: "client-claims-this" },
        formLine({ id: "also-ignored" }),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0].id).toBe("line-0");
    expect(result.lines[1].id).toBe("line-1");
    expect(result.lines[0].modelId).toBe("claude-fable-5.2");
    expect(result.lines[0].taskType).toBe("chat");
    expect(result.lines[0].requestsPerMonth).toBe(100_000);
  });

  it("rejects non-object requests, missing/non-array lines, and empty arrays", () => {
    expect(validateReportRequest(null).ok).toBe(false);
    expect(validateReportRequest("nope").ok).toBe(false);
    expect(validateReportRequest({}).ok).toBe(false);
    expect(validateReportRequest({ lines: "nope" }).ok).toBe(false);
    expect(validateReportRequest({ lines: [] }).ok).toBe(false);
  });

  it("rejects more lines than MAX_REPORT_LINES", () => {
    const eleven = Array.from({ length: MAX_REPORT_LINES + 1 }, () => ({
      ...formLine(),
    }));
    const result = validateReportRequest({ lines: eleven });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toContain(String(MAX_REPORT_LINES));
  });

  it("rejects unknown model ids, task types and quality requirements", () => {
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), modelId: "gpt-99-ultra" }],
      }).ok,
    ).toBe(false);
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), taskType: "vibes" }],
      }).ok,
    ).toBe(false);
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), qualityRequirement: "whatever" }],
      }).ok,
    ).toBe(false);
  });

  it("rejects non-integer, negative and over-bound counts", () => {
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), requestsPerMonth: 1.5 }],
      }).ok,
    ).toBe(false);
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), requestsPerMonth: -5 }],
      }).ok,
    ).toBe(false);
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), requestsPerMonth: 1_000_000_001 }],
      }).ok,
    ).toBe(false);
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), avgInputTokens: 10_000_001 }],
      }).ok,
    ).toBe(false);
    expect(
      validateReportRequest({
        lines: [{ ...formLine(), avgOutputTokens: Number.NaN }],
      }).ok,
    ).toBe(false);
  });

  it("rejects shares outside 0..1", () => {
    for (const bad of [1.5, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        validateReportRequest({
          lines: [{ ...formLine(), repeatedPrefixShare: bad }],
        }).ok,
      ).toBe(false);
      expect(
        validateReportRequest({
          lines: [{ ...formLine(), batchableShare: bad }],
        }).ok,
      ).toBe(false);
    }
  });

  it("accepts boundary values: zero counts, 0/1 shares, maximum counts", () => {
    const result = validateReportRequest({
      lines: [
        {
          ...formLine(),
          requestsPerMonth: 0,
          avgInputTokens: 0,
          avgOutputTokens: 0,
          repeatedPrefixShare: 0,
          batchableShare: 1,
        },
        {
          ...formLine(),
          requestsPerMonth: 1_000_000_000,
          avgInputTokens: 10_000_000,
          avgOutputTokens: 10_000_000,
        },
      ],
    });
    expect(result.ok).toBe(true);
  });

  it("collects errors across multiple bad lines instead of one-per-retry", () => {
    const result = validateReportRequest({
      lines: [
        { ...formLine(), taskType: "vibes" },
        formLine(), // valid
        { ...formLine(), modelId: "gpt-99-ultra", batchableShare: 2 },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });

  it("ignores forged totals, labels and emails — they never reach a snapshot", () => {
    const SENTINEL = "secret-sentinel@example.com";
    const result = validateReportRequest({
      lines: [formLine()],
      email: SENTINEL,
      totalMonthlySavings: 999_999,
      label: "forged",
      notes: "ignore me",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const snapshot = buildReportSnapshot(result.lines, NOW);
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain(SENTINEL);
    expect(json).not.toContain("forged");
    // The forged email/notes/label fields don't exist in the snapshot shape.
    expect(json).not.toContain('"email"');
    expect(json).not.toContain('"notes"');
    expect(json).not.toContain('"label"');
    // No numeric field carries the forged 999999 value.
    expect(json).not.toContain('":999999');
    // Totals come from the engine, not the forged body.
    const engine = optimizeWorkload(toEngineLines(result.lines));
    expect(snapshot.totals.monthlySavings).toBe(engine.totalMonthlySavings);
    expect(snapshot.totals.monthlySavings).not.toBe(999_999);
    // Internal line ids stay internal.
    expect(json).not.toContain("line-0");
  });

  it("preview and server paths produce byte-identical snapshots", () => {
    // Preview: form lines straight into buildReportSnapshot.
    const preview = buildReportSnapshot(FIXTURE, NOW);
    // Server: untrusted body → validateReportRequest → buildReportSnapshot.
    const validated = validateReportRequest({ lines: FIXTURE });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const server = buildReportSnapshot(validated.lines, NOW);
    expect(server).toEqual(preview);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Review fixes — honest upgrades and routing floors in snapshots (issues 1 & 2),
// unique React keys for duplicate lines (issue 4), one set of shared limits
// across form / intake / report (issue 3).
// ─────────────────────────────────────────────────────────────────────────────

describe("review fixes: honest upgrades and routing floors in snapshots", () => {
  it("snapshots an under-provisioned agentic line as an honest upgrade", () => {
    // A budget-tier model on agentic work: TASK_TYPE_MIN_TIER demands
    // frontier, so the snapshot must recommend a compliant frontier model
    // and price the upgrade as extra cost — never as savings, never silently.
    const under = formLine({
      id: "under-provisioned",
      modelId: "gpt-6-luna",
      taskType: "agentic-multi-step",
      qualityRequirement: "cheapest-that-works",
      repeatedPrefixShare: 0,
      batchableShare: 0,
    });
    const snapshot = buildReportSnapshot([under], NOW);
    const line = snapshot.lines[0];
    expect(line.recommendedModel.tier).toBe("frontier");
    expect(line.recommendedModel.id).not.toBe("gpt-6-luna");
    const upgrade = line.leverContributions.find((c) => c.lever === "upgrade");
    expect(upgrade).toBeDefined();
    expect(upgrade?.monthlySavings).toBeLessThan(0);
    expect(line.totalMonthlySavings).toBeLessThan(0);
    expect(line.topOptions[0].model.id).toBe(line.recommendedModel.id);
  });

  it("drops routing from frontier-floor lines in the snapshot", () => {
    // FIXTURE line 3: fable-5.2 on agentic work at "cheapest that works".
    // The task-type floor is frontier, so routing easy traffic to an
    // open-weight model is a quality violation, not a saving (review issue 2).
    const snapshot = buildReportSnapshot([FIXTURE[2]], NOW);
    expect(
      snapshot.lines[0].leverContributions.some((c) => c.lever === "routing"),
    ).toBe(false);
  });
});

describe("review fix: unique React keys for duplicate lines", () => {
  it("generates unique, deterministic, id-free keys even for identical lines", () => {
    const dup = [formLine(), formLine({ id: "different-id-same-content" })];
    expect(dup[1]).toEqual({ ...dup[0], id: "different-id-same-content" });
    const snapshot = buildReportSnapshot(dup, NOW);
    const keys = buildLineKeys(snapshot.lines);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2); // unique — no duplicate-key warning
    expect(keys).toEqual(buildLineKeys(snapshot.lines)); // deterministic
    // Keys are content-derived; client line ids never leak into them.
    for (const key of keys) expect(key).not.toContain("form-line");
    // Distinct lines get distinct keys without occurrence suffixes.
    const fixtureKeys = buildLineKeys(buildReportSnapshot(FIXTURE, NOW).lines);
    expect(new Set(fixtureKeys).size).toBe(3);
    for (const key of fixtureKeys) expect(key).not.toContain("#");
  });
});

describe("review fix: one set of limits for form, intake and report", () => {
  it("shares the line cap across the form, intake and report validation", () => {
    expect(MAX_INTAKE_LINES).toBe(MAX_WORKLOAD_LINES);
    expect(MAX_WORKLOAD_LINES).toBe(10);
    expect(MAX_REPORT_LINES).toBe(MAX_WORKLOAD_LINES);
  });

  it("enforces the same numeric bounds at intake and report validation", () => {
    // Exactly at the bound is accepted by both gates; one above is rejected
    // by both — the caps are shared constants, not per-module literals.
    const atMax = {
      modelId: "claude-fable-5.2",
      taskType: "chat" as const,
      qualityRequirement: "good-enough" as const,
      requestsPerMonth: REQUESTS_PER_MONTH_MAX,
      avgInputTokens: TOKENS_MAX,
      avgOutputTokens: TOKENS_MAX,
      repeatedPrefixShare: 0,
      batchableShare: 0,
    };
    expect(validateReportRequest({ lines: [atMax] }).ok).toBe(true);

    const intakeLine = {
      modelId: { value: "claude-fable-5.2", inferred: false },
      taskType: { value: "chat", inferred: false },
      qualityRequirement: { value: "good-enough", inferred: false },
      requestsPerMonth: { value: REQUESTS_PER_MONTH_MAX, inferred: true },
      avgInputTokens: { value: TOKENS_MAX, inferred: true },
      avgOutputTokens: { value: TOKENS_MAX, inferred: true },
      repeatedPrefixShare: { value: 0, inferred: true },
      batchableShare: { value: 0, inferred: true },
    };
    expect(validateIntakeResponse({ lines: [intakeLine] }).ok).toBe(true);

    expect(
      validateReportRequest({
        lines: [{ ...atMax, requestsPerMonth: REQUESTS_PER_MONTH_MAX + 1 }],
      }).ok,
    ).toBe(false);
    expect(
      validateIntakeResponse({
        lines: [
          {
            ...intakeLine,
            requestsPerMonth: {
              value: REQUESTS_PER_MONTH_MAX + 1,
              inferred: true,
            },
          },
        ],
      }).ok,
    ).toBe(false);
  });
});

describe("preview validation for persisted workloads (review follow-up 3)", () => {
  it("accepts a valid persisted workload and regenerates internal ids", () => {
    const result = validateWorkloadForPreview([
      formLine({ id: "client-a" }),
      formLine({ id: "client-b", modelId: "gpt-6-luna" }),
    ]);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.lines).toHaveLength(2);
    // Client-supplied ids are ignored; internal ids are regenerated — the
    // persisted data fields themselves pass through untouched.
    expect(result.lines.map((l) => l.id)).toEqual(["line-0", "line-1"]);
    expect(result.lines[1].modelId).toBe("gpt-6-luna");
    expect(result.lines[0].requestsPerMonth).toBe(100_000);
  });

  it("accepts exactly the maximum number of lines", () => {
    const lines = Array.from({ length: MAX_WORKLOAD_LINES }, (_, i) =>
      formLine({ id: `l${i}` }),
    );
    expect(validateWorkloadForPreview(lines).status).toBe("ok");
  });

  it("flags oversized workloads without deleting any line data", () => {
    // Review follow-up 3: an oversized persisted workload (e.g. written by
    // an older app version) must be reported, never truncated — silently
    // dropping saved user lines would be data loss.
    const lines = Array.from({ length: MAX_WORKLOAD_LINES + 1 }, (_, i) =>
      formLine({ id: `l${i}` }),
    );
    const result = validateWorkloadForPreview(lines);
    expect(result.status).toBe("oversized");
    if (result.status !== "oversized") return;
    expect(result.lineCount).toBe(MAX_WORKLOAD_LINES + 1);
    expect(result.maxLines).toBe(MAX_WORKLOAD_LINES);
  });

  it("rejects unknown model ids instead of letting buildReportSnapshot throw", () => {
    // Tampered or legacy persisted data must be caught by the shared rules
    // BEFORE any cost math runs; otherwise buildReportSnapshot would throw
    // mid-render on the unknown model id.
    const bad = [formLine({ id: "l1", modelId: "gpt-9-turbo" })];
    expect(() => buildReportSnapshot(bad)).toThrow();
    const result = validateWorkloadForPreview(bad);
    expect(result.status).toBe("invalid");
    if (result.status !== "invalid") return;
    expect(result.errors.join(" ")).toContain("gpt-9-turbo");
  });

  it("rejects non-finite or out-of-range numbers in persisted lines", () => {
    const cases: Partial<WorkloadLineForm>[] = [
      { requestsPerMonth: Number.NaN },
      { avgInputTokens: TOKENS_MAX + 1 },
      { batchableShare: 1.5 },
      { repeatedPrefixShare: -0.1 },
    ];
    for (const bad of cases) {
      expect(validateWorkloadForPreview([formLine(bad)]).status).toBe(
        "invalid",
      );
    }
  });

  it("rejects empty, non-array, and malformed payloads", () => {
    expect(validateWorkloadForPreview([]).status).toBe("invalid");
    expect(validateWorkloadForPreview("nope").status).toBe("invalid");
    expect(validateWorkloadForPreview(null).status).toBe("invalid");
    expect(validateWorkloadForPreview([{ nope: true }]).status).toBe(
      "invalid",
    );
  });

  it("carries a cheaper-but-compliant upgrade through the snapshot honestly", () => {
    // Review follow-up 1, end-to-end through the shared snapshot path:
    // haiku 5.5 with its long-context surcharge costs more than the
    // cheapest compliant mid-tier model, so the upgrade lever must show a
    // POSITIVE saving and its detail must never contain a signed "$-…".
    const snapshot = buildReportSnapshot([
      formLine({
        modelId: "claude-haiku-5.5",
        taskType: "chat",
        qualityRequirement: "good-enough",
        requestsPerMonth: 100_000,
        avgInputTokens: 120_000,
        avgOutputTokens: 40_000,
        repeatedPrefixShare: 0,
        batchableShare: 0,
      }),
    ], NOW);
    const line = snapshot.lines[0];
    expect(line.leverContributions[0].lever).toBe("upgrade");
    expect(line.leverContributions[0].monthlySavings).toBeCloseTo(160, 6);
    expect(line.leverContributions[0].detail).toContain("less");
    expect(line.leverContributions[0].detail).not.toContain("$-");
    expect(line.totalMonthlySavings).toBeGreaterThan(0);
  });
});