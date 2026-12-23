import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { clientIp, readBody } from "@/lib/api-guard";
import { INTAKE_SYSTEM_PROMPT } from "@/lib/intake/prompt";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/db/server", () => ({ getClient: () => ({ rpc }) }));
const upstream = vi.fn();
let now = Date.now();
const request = (description = "Support bot") => new Request("http://localhost/api/intake", {
  method: "POST", headers: { "x-forwarded-for": "192.0.2.1" }, body: JSON.stringify({ description }),
});

beforeEach(() => {
  vi.stubEnv("INTAKE_LLM_API_KEY", "fixture");
  vi.stubEnv("GEMINI_API_KEY", undefined);
  now += 120_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", upstream);
  rpc.mockResolvedValue({ data: true });
});
afterEach(() => {
  vi.restoreAllMocks();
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

it("ignores legacy model and host overrides and sends keys only to the fixed endpoint", async () => {
  vi.stubEnv("INTAKE_LLM_BASE_URL", "https://unknown.invalid");
  vi.stubEnv("INTAKE_LLM_MODEL", "other");
  upstream.mockResolvedValueOnce(success());
  expect((await POST(request())).status).toBe(200);
  expect(upstream.mock.calls[0][0]).toBe("https://api.openai.com/v1/chat/completions");
  expect(JSON.parse(upstream.mock.calls[0][1].body).model).toBe("gpt-4o-mini");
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

const line = {
  modelId: "gpt-6.2-sol", taskType: "chat", qualityRequirement: "good-enough",
  requestsPerMonth: 200, avgInputTokens: 400, avgOutputTokens: 100,
  repeatedPrefixShare: 0.5, batchableShare: 0, inferred: ["avgInputTokens"],
};
function success(content = JSON.stringify({ lines: [line], notes: ["Check input"] })) {
  return Response.json({ choices: [{ message: { content } }] });
}

it("uses Gemini first, expands provenance and only reserves for Gemini on success", async () => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockResolvedValueOnce(success());
  const result = await POST(request());
  expect(await result.json()).toMatchObject({
    lines: [{
      avgInputTokens: { value: 400, inferred: true },
      requestsPerMonth: { value: 200, inferred: false },
    }], notes: ["Check input"],
  });
  expect(upstream).toHaveBeenCalledTimes(1);
  const [url, init] = upstream.mock.calls[0];
  expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  expect(init.headers.Authorization).toBe("Bearer google");
  expect(JSON.parse(init.body)).toMatchObject({
    model: "gemini-3.1-flash-lite", reasoning_effort: "minimal", max_tokens: 1500,
    messages: [{ role: "system", content: INTAKE_SYSTEM_PROMPT }, { role: "user", content: "Support bot" }],
  });
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_scope: "ai", p_amount: Math.ceil((Buffer.byteLength(init.body) + 1024) * 0.25 + 2250),
  });
});

it.each([401, 403, 429, 500, 503, 408])("tries OpenAI once after upstream %i", async status => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(success());
  expect((await POST(request())).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(2);
  expect(upstream.mock.calls[1][1].headers.Authorization).toBe("Bearer fixture");
  expect(rpc.mock.calls.map(call => call[1].p_scope)).toEqual(["intake", "ai", "ai"]);
  expect(rpc.mock.invocationCallOrder[2]).toBeLessThan(upstream.mock.invocationCallOrder[1]);
});

it("skips a throttled Gemini for one minute and then restores priority", async () => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(success()).mockResolvedValueOnce(success()).mockResolvedValueOnce(success());
  await POST(request());
  await POST(request());
  now += 60_000;
  await POST(request());
  expect(upstream.mock.calls.map(call => JSON.parse(call[1].body).model))
    .toEqual(["gemini-3.1-flash-lite", "gpt-4o-mini", "gpt-4o-mini", "gemini-3.1-flash-lite"]);
});

it.each(["bad JSON", ...[
  { inferred: ["typo"] }, { inferred: null }, { modelId: "invented" }, { batchableShare: 2 },
].map(fields => JSON.stringify({ lines: [{ ...line, ...fields }] }))])(
  "fails over on unreadable or invalid compact output %#", async content => {
    vi.stubEnv("GEMINI_API_KEY", "google");
    upstream.mockResolvedValueOnce(success(content)).mockResolvedValueOnce(success());
    expect((await POST(request())).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
  },
);

it("keeps the reservation after timeout and stops if fallback exceeds budget", async () => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockRejectedValueOnce(new Error("timeout"));
  rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ data: false });
  expect((await POST(request())).status).toBe(503);
  expect(upstream).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledTimes(3);
});

it("does not send refused content to another provider", async () => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "content_filter" }] }));
  expect((await POST(request())).status).toBe(502);
  expect(upstream).toHaveBeenCalledTimes(1);
});

it("works with Gemini alone and skips all services without keys", async () => {
  vi.stubEnv("INTAKE_LLM_API_KEY", "");
  expect((await POST(request())).status).toBe(503);
  expect(rpc).not.toHaveBeenCalled();
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockResolvedValueOnce(success());
  expect((await POST(request())).status).toBe(200);
});

it("returns a safe manual fallback after both providers fail", async () => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce(new Response("private", { status: 503 }));
  const res = await POST(request());
  expect(res.status).toBe(502);
  expect(await res.text()).not.toContain("private");
  expect(upstream).toHaveBeenCalledTimes(2);
});

it("distinguishes a rejected Gemini key from a malformed request", async () => {
  vi.stubEnv("GEMINI_API_KEY", "google");
  upstream.mockResolvedValueOnce(Response.json({ error: {} }, { status: 400 }));
  expect((await POST(request())).status).toBe(502);
  expect(upstream).toHaveBeenCalledTimes(1);
  upstream.mockResolvedValueOnce(Response.json({
    error: { details: [{ reason: "API_KEY_INVALID" }] },
  }, { status: 400 })).mockResolvedValueOnce(success());
  expect((await POST(request())).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(3);
});
