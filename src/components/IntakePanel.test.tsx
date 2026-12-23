// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { presets } from "@/lib/intake/presets";
import { validateWorkloadForPreview } from "@/lib/report";
import { IntakePanel } from "./IntakePanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(presets)("sends only the $label sample and offers an editable fallback", async (preset) => {
  const send = vi.fn().mockResolvedValue(Response.json({ error: "AI unavailable" }, { status: 502 }));
  vi.stubGlobal("fetch", send);
  const accept = vi.fn();
  render(<IntakePanel onAccept={accept} />);
  const draft = screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(draft, { target: { value: "private draft" } });
  fireEvent.click(screen.getByRole("button", { name: preset.label }));
  await screen.findByRole("alert");
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith("/api/intake", expect.objectContaining({
    method: "POST", body: JSON.stringify({ description: preset.description }),
  }));
  expect(accept).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /without AI/ }));
  expect(accept).toHaveBeenCalledWith([preset.line]);
  expect(validateWorkloadForPreview(accept.mock.calls[0][0]).status).toBe("ok");
  expect(draft.value).toBe("private draft");
});

it("waits for confirmation and uses the API result rather than the fallback", async () => {
  const line = {
    modelId: "gpt-6.2-sol", taskType: "chat", qualityRequirement: "good-enough",
    requestsPerMonth: 12345, avgInputTokens: 600, avgOutputTokens: 80,
    repeatedPrefixShare: 0, batchableShare: 0,
  };
  const fields = Object.fromEntries(Object.entries(line).map(([key, value]) =>
    [key, { value, inferred: false }]));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ lines: [fields] })));
  const accept = vi.fn();
  render(<IntakePanel onAccept={accept} />);
  fireEvent.click(screen.getByRole("button", { name: "Support chatbot" }));
  const confirm = await screen.findByRole("button", { name: /Replace form/ });
  expect(accept).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  expect(accept).toHaveBeenCalledWith([expect.objectContaining(line)]);
});

it("keeps custom extraction and blocks duplicate requests during loading", async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ error: "Unavailable" }, { status: 503 }));
  vi.stubGlobal("fetch", send);
  render(<IntakePanel onAccept={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "custom task" } });
  fireEvent.click(screen.getByRole("button", { name: "Extract with AI" }));
  fireEvent.click(screen.getByRole("button", { name: "Coding agent" }));
  await screen.findByRole("alert");
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ description: "custom task" });
  expect(screen.queryByText(/without AI/)).toBeNull();
});
