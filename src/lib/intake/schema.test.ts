import { describe, expect, it } from "vitest";
import {
  MAX_INTAKE_LINES,
  validateIntakeResponse,
  type IntakeLine,
} from "@/lib/intake/schema";

/** Builds a minimal valid intake response for test mutation. */
function validLine(overrides: Partial<IntakeLine> = {}): IntakeLine {
  return {
    modelId: { value: "claude-fable-5.2", inferred: false },
    taskType: { value: "chat", inferred: false },
    qualityRequirement: { value: "good-enough", inferred: true },
    requestsPerMonth: { value: 100_000, inferred: false },
    avgInputTokens: { value: 2_000, inferred: false },
    avgOutputTokens: { value: 400, inferred: true },
    repeatedPrefixShare: { value: 0.5, inferred: true },
    batchableShare: { value: 0, inferred: true },
    ...overrides,
  };
}

function validResponse(lines: IntakeLine[] = [validLine()]) {
  return { lines, notes: ["Assumed 50% repeated prefix."] };
}

describe("validateIntakeResponse", () => {
  it("accepts a well-formed response", () => {
    const out = validateIntakeResponse(validResponse());
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.result.lines).toHaveLength(1);
      expect(out.result.notes).toEqual(["Assumed 50% repeated prefix."]);
    }
  });

  it("tolerates a missing notes field", () => {
    const out = validateIntakeResponse({ lines: [validLine()] });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.result.notes).toEqual([]);
  });

  it("rejects an unknown model id", () => {
    const out = validateIntakeResponse(
      validResponse([validLine({ modelId: { value: "gpt-99-ultra", inferred: false } })]),
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors.join(" ")).toMatch(/modelId/);
  });

  it("rejects an unknown task type", () => {
    // Cast: simulates an LLM returning a value outside the allowed set.
    const badLine = validLine({
      taskType: { value: "vibes" as IntakeLine["taskType"]["value"], inferred: false },
    });
    const out = validateIntakeResponse(validResponse([badLine]));
    expect(out.ok).toBe(false);
  });

  it("rejects shares outside 0..1", () => {
    const out = validateIntakeResponse(
      validResponse([validLine({ repeatedPrefixShare: { value: 1.5, inferred: true } })]),
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors.join(" ")).toMatch(/repeatedPrefixShare/);
  });

  it("rejects negative request counts", () => {
    const out = validateIntakeResponse(
      validResponse([validLine({ requestsPerMonth: { value: -5, inferred: false } })]),
    );
    expect(out.ok).toBe(false);
  });

  it("rejects a missing inferred flag", () => {
    const line = validLine();
    delete (line.avgOutputTokens as { inferred?: boolean }).inferred;
    const out = validateIntakeResponse(validResponse([line]));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors.join(" ")).toMatch(/avgOutputTokens/);
  });

  it("rejects more lines than the cap", () => {
    const lines = Array.from({ length: MAX_INTAKE_LINES + 1 }, () => validLine());
    const out = validateIntakeResponse(validResponse(lines));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors.join(" ")).toMatch(/at most/i);
  });

  it("rejects non-object input", () => {
    expect(validateIntakeResponse("not an object").ok).toBe(false);
    expect(validateIntakeResponse(null).ok).toBe(false);
    expect(validateIntakeResponse({ lines: "nope" }).ok).toBe(false);
  });

  it("collects multiple errors across lines", () => {
    const out = validateIntakeResponse(
      validResponse([
        validLine({ modelId: { value: "bad-model", inferred: false } }),
        validLine({ avgInputTokens: { value: -1, inferred: false } }),
      ]),
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors.length).toBeGreaterThanOrEqual(2);
  });
});
it("rejects fractional counts before they can enter the integer workload editor", () => {
  const result = validateIntakeResponse(validResponse([
    validLine({ requestsPerMonth: { value: 1.5, inferred: true } }),
  ]));
  expect(result.ok).toBe(false);
});
