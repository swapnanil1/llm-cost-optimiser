import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { clientIp, readBody } from "@/lib/api-guard";
import { intakeReservation } from "@/lib/intake/guard";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/db/server", () => ({ getClient: () => ({ rpc }) }));
const upstream = vi.fn();
const base = "https://api.openai.com/v1";
const request = (description = "Support bot") => new Request("http://localhost/api/intake", {
  method: "POST", headers: { "x-forwarded-for": "192.0.2.1" }, body: JSON.stringify({ description }),
});

beforeEach(() => {
  vi.stubEnv("INTAKE_LLM_API_KEY", "fixture");
  vi.stubEnv("INTAKE_LLM_MODEL", "gpt-4o-mini");
  vi.stubEnv("INTAKE_LLM_BASE_URL", base);
  vi.stubGlobal("fetch", upstream);
  rpc.mockResolvedValue({ data: true });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("rejects oversized streams and long descriptions before contacting services", async () => {
  expect((await POST(request("中".repeat(9000)))).status).toBe(413);
  expect((await POST(request("x".repeat(4001)))).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect(upstream).not.toHaveBeenCalled();
});

it("rejects malformed UTF-8", async () => {
  const result = await readBody(new Request("http://localhost", { method: "POST", body: new Uint8Array([255]) }), 10);
  expect(result).toMatchObject({ status: 400 });
});

it("ignores ordinary forwarding headers and uses the platform address on Vercel", () => {
  vi.stubEnv("VERCEL", undefined);
  const req = request();
  expect(clientIp(req)).toBe("local");
  vi.stubEnv("VERCEL", "1");
  req.headers.set("x-vercel-forwarded-for", "192.0.2.2");
  expect(clientIp(req)).toBe("192.0.2.2");
});

it("refuses unknown prices or a custom host without forwarding the key", async () => {
  expect(intakeReservation(base, "other", "abc")).toBeNull();
  vi.stubEnv("INTAKE_LLM_BASE_URL", "https://unknown.invalid");
  expect((await POST(request())).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

it("stops on a denied IP before reserving money", async () => {
  rpc.mockResolvedValueOnce({ data: false });
  expect((await POST(request())).status).toBe(429);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(upstream).not.toHaveBeenCalled();
});

it("stops before the paid call on budget exhaustion or database failure", async () => {
  rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false });
  expect((await POST(request())).status).toBe(503);
  rpc.mockRejectedValueOnce(new Error("offline"));
  expect((await POST(request())).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

it("reserves the serialized payload plus overhead and maximum output even on timeout", async () => {
  upstream.mockRejectedValueOnce(new Error("timeout"));
  expect((await POST(request("你好"))).status).toBe(504);
  const payload = upstream.mock.calls[0][1].body;
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_scope: "ai", p_amount: Math.ceil((Buffer.byteLength(payload) + 1024) * 0.15 + 900),
  });
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(upstream).toHaveBeenCalledTimes(1);
});

it("rejects invalid model output and supports manual fallback", async () => {
  upstream.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: "{}" } }] }));
  const res = await POST(request());
  expect(res.status).toBe(502);
  expect((await res.json()).error).toContain("manual");
});
