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
    .mockResolvedValueOnce({ ok: true, json: async () => ({ reportUrl: url, reportId: "test" }) });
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

it.each([49, 50, 1000, 1001])("offers email and the appropriate signup for $%i", amount => {
  const snapshot = buildReportSnapshot([line]);
  snapshot.totals.monthlySavings = amount;
  render(<ReportView snapshot={snapshot} editableLines={[line]} />);
  expect(screen.getByText("Email my report")).toBeTruthy();
  expect(!!screen.queryByText("Request a call")).toBe(amount > 1000);
  expect(!!screen.queryByText("Tell me when prices drop")).toBe(amount < 50);
});

it("keeps the saved link on email failure and retries without saving twice", async () => {
  const send = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ reportUrl: url, reportId: "test" }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Retry email" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", send);
  render(<ResultsView lines={[line]} />);
  fireEvent.change(screen.getByLabelText("Report email address"), { target: { value: "test@example.org" } });
  fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Example" } });
  fireEvent.click(screen.getByText("Email my report"));
  await screen.findByText("Retry email");
  expect(screen.getByText(url)).toBeTruthy();
  fireEvent.click(screen.getByText("Email my report"));
  await screen.findByText(/accepted for delivery/);
  expect(send.mock.calls.map(c => c[0])).toEqual(["/api/reports","/api/leads","/api/leads"]);
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({ reportId: "test", company: "Example" });
  expect(send.mock.calls[0][1].body).not.toContain("test@example.org");
});
