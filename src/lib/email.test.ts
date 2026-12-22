import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendReport } from "./email";

const { rpc, update, select } = vi.hoisted(() => ({ rpc: vi.fn(), update: vi.fn(), select: vi.fn() }));
vi.mock("@/lib/db/server", () => ({
  getClient: () => ({
    rpc,
    from: () => ({ update, eq() { return this; }, neq() { return this; }, select }),
  }),
}));
const send = () => sendReport("lead", "report", "reader@example.org");
const provider = vi.fn();
beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "fixture");
  vi.stubEnv("EMAIL_FROM", "hello@example.org");
  vi.stubEnv("APP_URL", "https://example.org");
  vi.stubGlobal("fetch", provider);
  rpc.mockResolvedValue({ data: "send" });
  update.mockReturnThis();
  select.mockResolvedValue({ data: [{ status: "accepted" }] });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("refuses delivery when the key is missing", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  await expect(send()).rejects.toThrow();
  expect(provider).not.toHaveBeenCalled();
});

it("skips accepted deliveries and refuses expired attempts", async () => {
  rpc.mockResolvedValueOnce({ data: "accepted" }).mockResolvedValueOnce({ data: "expired" });
  await send();
  await expect(send()).rejects.toThrow();
  expect(provider).not.toHaveBeenCalled();
});

it("retries a timeout with the same key and canonical URL, then records acceptance", async () => {
  provider.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(Response.json({ id: "receipt" }));
  await expect(send()).rejects.toThrow();
  expect(update).toHaveBeenCalledWith({ status: "failed" });
  await send();
  const options = provider.mock.calls.map(call => call[1]);
  expect(options[0].headers["Idempotency-Key"]).toBe("report/lead/report");
  expect(options[1].headers).toEqual(options[0].headers);
  expect(JSON.parse(options[1].body).text).toContain("https://example.org/report/report");
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: "accepted", provider_id: "receipt" }));
});

it("does not confirm a provider rejection or a failed status write", async () => {
  provider.mockResolvedValueOnce(new Response(null, { status: 429 }));
  await expect(send()).rejects.toThrow();
  provider.mockResolvedValueOnce(Response.json({ id: "receipt" }));
  select.mockResolvedValueOnce({ error: {} });
  await expect(send()).rejects.toThrow();
});
