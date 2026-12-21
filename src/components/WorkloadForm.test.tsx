/**
 * @vitest-environment jsdom
 *
 * Component regression tests for review follow-up 4. An independent reviewer
 * reproduced two crashes by rendering WorkloadForm with simulated persisted
 * data: the form renders BEFORE ResultsView's validation gate can run, so a
 * malformed localStorage payload must not be able to throw here.
 *
 *   Case 1: a line with an unknown modelId and repeatedPrefixShare > 0 hit
 *           getModel(...).name → "Unknown model id".
 *   Case 2: an array containing null hit key={line.id} → TypeError.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { WorkloadForm } from "@/components/WorkloadForm";
import { WORKLOAD_STORAGE_KEY } from "@/lib/workload";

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

beforeEach(() => {
  localStorage.clear();
});

afterEach(cleanup);

describe("WorkloadForm with malformed persisted workloads", () => {
  it("renders when a persisted entry is null, keeping the valid line and reporting the repair (reviewer case 2)", () => {
    localStorage.setItem(
      WORKLOAD_STORAGE_KEY,
      JSON.stringify([null, validLine]),
    );

    expect(() => render(<WorkloadForm onAnalyze={() => {}} />)).not.toThrow();

    // The recoverable line survives...
    expect(
      screen.getByRole("heading", { name: "Workload line 1" }),
    ).toBeTruthy();
    // ...and the user is told about the unreadable entry (no silent deletion).
    const notice = screen.getByRole("status");
    expect(notice.textContent).toMatch(/1 saved entry was unreadable and removed/);
    expect(notice.textContent).toMatch(/nothing else was changed/i);
  });

  it("renders a persisted line with an unknown model and prefix share > 0 without throwing (reviewer case 1)", () => {
    localStorage.setItem(
      WORKLOAD_STORAGE_KEY,
      JSON.stringify([
        { ...validLine, modelId: "gpt-9-turbo", repeatedPrefixShare: 0.4 },
      ]),
    );

    expect(() => render(<WorkloadForm onAnalyze={() => {}} />)).not.toThrow();

    // The unknown id stays selectable/visible rather than being silently
    // replaced or crashing the form.
    const modelSelect = screen.getAllByRole("combobox")[0] as HTMLSelectElement;
    expect(modelSelect.value).toBe("gpt-9-turbo");
    expect(screen.getByText(/not in our price list/)).toBeTruthy();
    expect(screen.getByText(/isn't recognised/)).toBeTruthy();
  });

  it("renders clean persisted data without a repair notice", () => {
    localStorage.setItem(WORKLOAD_STORAGE_KEY, JSON.stringify([validLine]));

    render(<WorkloadForm onAnalyze={() => {}} />);

    expect(
      screen.getByRole("heading", { name: "Workload line 1" }),
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
