// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReportView, ResultsView } from "./ResultsView";
import { buildReportSnapshot } from "@/lib/report";
import { emptyLine } from "@/lib/workload";

const line = { ...emptyLine("draft"), modelId: "claude-fable-5.2", requestsPerMonth: 100000 };
const url = "https://example.org/report/test";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shares only on request, retries with the same ID and clears stale links", async () => {
  const save = vi.fn().mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ reportUrl: url }) });
  vi.stubGlobal("fetch", save);
  const view = render(<ResultsView lines={[line]} />);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Create public link"));
  await screen.findByText(/Couldn't save/);
  fireEvent.click(screen.getByText("Create public link"));
  expect((await screen.findByText(url)).getAttribute("href")).toBe(url);
  expect(save.mock.calls[1][1].body).toEqual(save.mock.calls[0][1].body);
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  fireEvent.click(screen.getByText("Copy link"));
  await screen.findByText("Link copied.");
  expect(writeText).toHaveBeenCalledWith(url);
  view.rerender(<ResultsView lines={[{ ...line, requestsPerMonth: 12 }]} />);
  expect(screen.queryByText(url)).toBeNull();
});

it("renders saved numbers without signup or sharing controls", () => {
  const snapshot = buildReportSnapshot([line]);
  snapshot.totals.annualSavings = 123456;
  render(<ReportView snapshot={snapshot} />);
  expect(screen.getByText("$123,456")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});
