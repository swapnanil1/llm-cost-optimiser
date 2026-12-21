import { describe, expect, it } from "vitest";

import { sanitizePersistedWorkload } from "./workload";

/**
 * Review follow-up 4: a persisted workload can be malformed (null entries,
 * missing ids, unknown model ids). Sanitizing must drop only what is truly
 * unrecoverable and preserve everything the form can still render — the
 * form's own guards handle the rest.
 */

const validLine = {
  id: "line-1",
  modelId: "gpt-6-luna",
  taskType: "chat",
  qualityRequirement: "good-enough",
  requestsPerMonth: 5000,
  avgInputTokens: 1200,
  avgOutputTokens: 300,
  repeatedPrefixShare: 0,
  batchableShare: 0,
};

describe("sanitizePersistedWorkload", () => {
  it("rejects non-array input so callers can treat it as unreadable", () => {
    expect(sanitizePersistedWorkload(null)).toBeNull();
    expect(sanitizePersistedWorkload(undefined)).toBeNull();
    expect(sanitizePersistedWorkload({ lines: [validLine] })).toBeNull();
    expect(sanitizePersistedWorkload("[]")).toBeNull();
    expect(sanitizePersistedWorkload(42)).toBeNull();
  });

  it("passes a clean array through untouched", () => {
    const second = { ...validLine, id: "line-2" };
    const result = sanitizePersistedWorkload([validLine, second]);
    expect(result).toEqual({ lines: [validLine, second], droppedCount: 0 });
  });

  it("drops non-object entries (null, numbers, strings, booleans, arrays) and counts them", () => {
    const result = sanitizePersistedWorkload([
      null,
      42,
      "x",
      true,
      [1, 2],
      validLine,
    ]);
    expect(result?.droppedCount).toBe(5);
    expect(result?.lines).toEqual([validLine]);
  });

  it("repairs object entries with missing or non-string ids without touching their other fields", () => {
    const result = sanitizePersistedWorkload([
      { ...validLine, id: undefined },
      { ...validLine, id: 7 },
      validLine,
    ]);
    expect(result?.droppedCount).toBe(0);
    expect(result?.lines[0].id).toBe("line-restored-0");
    expect(result?.lines[1].id).toBe("line-restored-1");
    expect(result?.lines[2].id).toBe("line-1");
    // Every other field survives the repair.
    expect(result?.lines[0].modelId).toBe(validLine.modelId);
    expect(result?.lines[0].requestsPerMonth).toBe(validLine.requestsPerMonth);
  });

  it("keeps entries in their original order", () => {
    const a = { ...validLine, id: "a" };
    const b = { ...validLine, id: "b" };
    const c = { ...validLine, id: "c" };
    const result = sanitizePersistedWorkload([a, null, b, "junk", c]);
    expect(result?.lines).toEqual([a, b, c]);
    expect(result?.droppedCount).toBe(2);
  });

  it("preserves an unknown-model line with repeatedPrefixShare > 0 — the form guards its render", () => {
    // Reviewer case 1: this line is recoverable (a real object with real
    // numbers), so it must NOT be dropped here; WorkloadForm renders it with
    // an explicit unknown-model marker instead of calling getModel(), which
    // would throw.
    const line = { ...validLine, modelId: "gpt-9-turbo", repeatedPrefixShare: 0.4 };
    const result = sanitizePersistedWorkload([line]);
    expect(result?.droppedCount).toBe(0);
    expect(result?.lines).toEqual([line]);
  });

  it("handles an all-garbage array by dropping everything", () => {
    const result = sanitizePersistedWorkload([null, null, 3]);
    expect(result?.lines).toEqual([]);
    expect(result?.droppedCount).toBe(3);
  });
});
