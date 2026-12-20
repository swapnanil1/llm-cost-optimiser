import { describe, expect, it } from "vitest";

import {
  EASY_SHARE,
  compareTopOptions,
  optimizeWorkload,
  type WorkloadLineInput,
} from "@/lib/cost-engine/engine";
import {
  BATCH_DISCOUNT,
  METERLINE_DISCOUNT,
  getModel,
} from "@/lib/pricing/models";

/**
 * A realistic workload line: 1M requests/month on a frontier model with a
 * large repeated prefix and half the traffic batchable.
 */
const BASE_LINE: WorkloadLineInput = {
  modelId: "claude-fable-5.2",
  requiredTier: "mid",
  requestsPerMonth: 1_000_000,
  avgInputTokens: 10_000,
  avgOutputTokens: 2_000,
  repeatedPrefixTokens: 8_000,
  batchableShare: 0.5,
};

function line(overrides: Partial<WorkloadLineInput> = {}): WorkloadLineInput {
  return { ...BASE_LINE, ...overrides };
}

describe("optimizeWorkload", () => {
  it("computes the baseline cost from published per-token prices", () => {
    // Claude Fable 5.2: $8/$40 per 1M. 10K in + 2K out per request.
    const perRequest = (10_000 * 8 + 2_000 * 40) / 1_000_000;
    const result = optimizeWorkload([line()]);
    expect(result.lines[0].baselineMonthlyCost).toBeCloseTo(
      perRequest * 1_000_000,
      6,
    );
    expect(result.lines[0].baselineMonthlyCost).toBeCloseTo(160_000, 6);
  });

  it("applies the long-context surcharge when prompts exceed the threshold", () => {
    // GPT-6.3 Astra: >272K input tokens pays $16/$80 instead of $8/$40.
    const longLine = line({
      modelId: "gpt-6.3-astra",
      requiredTier: "frontier",
      avgInputTokens: 300_000,
      avgOutputTokens: 10_000,
      repeatedPrefixTokens: 0,
      batchableShare: 0,
    });
    const result = optimizeWorkload([longLine]);
    const perRequest = (300_000 * 16 + 10_000 * 80) / 1_000_000;
    expect(result.lines[0].baselineMonthlyCost).toBeCloseTo(
      perRequest * 1_000_000,
      6,
    );
  });

  it("recommends a cheaper model when a lower tier meets the requirement", () => {
    // Fable 5.2 (frontier) required only "mid" → should downgrade.
    const result = optimizeWorkload([line()]);
    const { recommendedModel, currentModel } = result.lines[0];
    expect(recommendedModel.id).not.toBe(currentModel.id);
    expect(recommendedModel.tier).toBe("mid");
  });

  it("keeps the current model when it already meets the requirement at the cheapest price", () => {
    // DeepSeek V4 Pro is the cheapest mid-tier model; requiring "mid" means
    // no downgrade should be recommended.
    const result = optimizeWorkload([
      line({ modelId: "deepseek-v4-pro", requiredTier: "mid" }),
    ]);
    expect(result.lines[0].recommendedModel.id).toBe("deepseek-v4-pro");
    const downgrade = result.lines[0].leverContributions.find(
      (c) => c.lever === "downgrade",
    );
    expect(downgrade).toBeUndefined();
  });

  it("never recommends a model below the required tier", () => {
    const result = optimizeWorkload([
      line({ modelId: "claude-fable-5.2", requiredTier: "frontier" }),
    ]);
    const { recommendedModel } = result.lines[0];
    // Frontier requirement: recommendation must stay frontier-tier.
    expect(recommendedModel.tier).toBe("frontier");
  });

  it("PROVES levers are not double-counted: contributions sum to total savings", () => {
    // The core assignment requirement. For every line, the ordered lever
    // contributions must sum EXACTLY to baseline − optimized cost. If any
    // lever double-counted (e.g. caching savings claimed on a model that was
    // replaced by the downgrade lever), this identity would break.
    const lines = [
      line(), // frontier → mid downgrade + caching + batch + routing + committed
      line({ modelId: "gpt-6.3-astra", requiredTier: "frontier" }),
      line({
        modelId: "claude-sonnet-5.5",
        requiredTier: "budget",
        repeatedPrefixTokens: 0,
        batchableShare: 0,
      }),
      line({
        modelId: "gemini-4-argon",
        requiredTier: "mid",
        repeatedPrefixTokens: 5_000,
        batchableShare: 1,
      }),
    ];
    const result = optimizeWorkload(lines);

    for (const lineResult of result.lines) {
      const sumOfLevers = lineResult.leverContributions.reduce(
        (acc, c) => acc + c.monthlySavings,
        0,
      );
      expect(sumOfLevers).toBeCloseTo(lineResult.totalMonthlySavings, 9);
      expect(lineResult.optimizedMonthlyCost).toBeCloseTo(
        lineResult.baselineMonthlyCost - lineResult.totalMonthlySavings,
        9,
      );
    }

    // Totals must also reconcile.
    expect(result.totalMonthlySavings).toBeCloseTo(
      result.totalBaselineMonthly - result.totalOptimizedMonthly,
      9,
    );
  });

  it("applies caching on the RECOMMENDED model, not the replaced one", () => {
    // Downgrade Fable 5.2 → a mid model. Caching savings must be priced at
    // the mid model's cached rate, never Fable's.
    const result = optimizeWorkload([line()]);
    const caching = result.lines[0].leverContributions.find(
      (c) => c.lever === "caching",
    );
    expect(caching).toBeDefined();
    // The detail string must name the recommended model, not the current one.
    expect(caching!.detail).toContain(result.lines[0].recommendedModel.name);
    expect(caching!.detail).not.toContain(result.lines[0].currentModel.name);
  });

  it("applies the batch discount only to the batchable share", () => {
    const halfBatch = optimizeWorkload([line({ batchableShare: 0.5 })]);
    const result = halfBatch.lines[0];
    const batchLever = result.leverContributions.find(
      (c) => c.lever === "batch",
    );
    expect(batchLever).toBeDefined();
    // Cost before the batch lever = baseline − savings of all levers applied
    // before it (downgrade + caching). Batch then discounts 50% of traffic
    // by 50%.
    const batchIndex = result.leverContributions.indexOf(batchLever!);
    const priorSavings = result.leverContributions
      .slice(0, batchIndex)
      .reduce((acc, c) => acc + c.monthlySavings, 0);
    const preBatchCost = result.baselineMonthlyCost - priorSavings;
    expect(batchLever!.monthlySavings).toBeCloseTo(
      preBatchCost * 0.5 * (1 - BATCH_DISCOUNT),
      6,
    );
  });

  it("routes EASY_SHARE of traffic to the cheapest open-weight model", () => {
    const result = optimizeWorkload([line()]);
    const routing = result.lines[0].leverContributions.find(
      (c) => c.lever === "routing",
    );
    expect(routing).toBeDefined();
    expect(routing!.detail).toContain(`${Math.round(EASY_SHARE * 100)}%`);
  });

  it("applies Meterline's flat 20% discount last, on the optimized cost", () => {
    const result = optimizeWorkload([line()]);
    const committed = result.lines[0].leverContributions.find(
      (c) => c.lever === "committed-capacity",
    );
    expect(committed).toBeDefined();
    // Committed savings = 20% of everything before it.
    const beforeCommitted =
      result.lines[0].optimizedMonthlyCost + committed!.monthlySavings;
    expect(committed!.monthlySavings).toBeCloseTo(
      beforeCommitted * METERLINE_DISCOUNT,
      9,
    );
    // And it must be the LAST lever applied.
    expect(
      result.lines[0].leverContributions.at(-1)?.lever,
    ).toBe("committed-capacity");
  });

  it("is deterministic: same input → identical output", () => {
    const a = optimizeWorkload([line()]);
    const b = optimizeWorkload([line()]);
    expect(a).toEqual(b);
  });

  it("rejects invalid inputs", () => {
    expect(() =>
      optimizeWorkload([line({ batchableShare: 1.5 })]),
    ).toThrow(/batchableShare/);
    expect(() => optimizeWorkload([line({ requestsPerMonth: -1 })])).toThrow();
    expect(() =>
      optimizeWorkload([line({ modelId: "not-a-real-model" })]),
    ).toThrow(/Unknown model/);
  });

  it("handles multiple lines and aggregates totals", () => {
    const result = optimizeWorkload([
      line(),
      line({ modelId: "gpt-6.2-sol", requiredTier: "budget" }),
    ]);
    expect(result.lines).toHaveLength(2);
    expect(result.totalBaselineMonthly).toBeCloseTo(
      result.lines.reduce((acc, l) => acc + l.baselineMonthlyCost, 0),
      9,
    );
    expect(result.totalAnnualSavings).toBeCloseTo(
      result.totalMonthlySavings * 12,
      9,
    );
  });

  it("getModel throws for unknown ids (fail fast)", () => {
    expect(() => getModel("gpt-99")).toThrow(/Unknown model id/);
  });
});

describe("compareTopOptions", () => {
  it("returns three options, cheapest first, deterministically", () => {
    const options = compareTopOptions(line());
    expect(options).toHaveLength(3);
    const costs = options.map((o) => o.monthlyCost);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    expect(compareTopOptions(line())).toEqual(options); // pure + stable
    for (const option of options) {
      expect(option.tradeOff.length).toBeGreaterThan(10);
    }
    expect(options[0].tradeOff).toContain("Cheapest");
  });

  it("never offers a model below the required quality tier", () => {
    const frontierFloor = compareTopOptions(line({ requiredTier: "frontier" }));
    expect(frontierFloor).toHaveLength(3); // exactly three frontier models exist
    for (const option of frontierFloor) {
      expect(option.model.tier).toBe("frontier");
    }
  });

  it("option #1 is always the report's recommended model", () => {
    const l = line();
    const result = optimizeWorkload([l]);
    const options = compareTopOptions(l);
    expect(options[0].model.id).toBe(result.lines[0].recommendedModel.id);

    // When the user is already on the cheapest model, it stays #1 at zero savings.
    const already = compareTopOptions(
      line({ modelId: "deepseek-v4-pro", requiredTier: "mid" }),
    );
    expect(already[0].model.id).toBe("deepseek-v4-pro");
    expect(already[0].monthlySavingsVsCurrent).toBeCloseTo(0, 9);
  });

  it("prices the top option on the same basis as the report", () => {
    // The downgrade lever's contribution must equal the top option's
    // savingsVsCurrent exactly — table and report share one cost basis.
    const l = line();
    const result = optimizeWorkload([l]);
    const options = compareTopOptions(l);
    const downgrade = result.lines[0].leverContributions.find(
      (c) => c.lever === "downgrade",
    );
    expect(downgrade).toBeDefined();
    const expected = downgrade ? downgrade.monthlySavings : -1;
    expect(options[0].monthlySavingsVsCurrent).toBeCloseTo(expected, 9);
    expect(options[0].monthlyCost).toBeCloseTo(
      result.lines[0].baselineMonthlyCost - expected,
      9,
    );
  });

  it("rejects invalid inputs like the rest of the engine", () => {
    expect(() => compareTopOptions(line({ batchableShare: 2 }))).toThrow(
      /batchableShare/,
    );
    expect(() =>
      compareTopOptions(line({ modelId: "not-a-real-model" })),
    ).toThrow(/Unknown model/);
  });
});