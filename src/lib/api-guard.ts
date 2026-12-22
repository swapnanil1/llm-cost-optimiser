import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { getClient } from "@/lib/db/server";

const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status });

export async function readBody(request: Request, maxBytes: number) {
  const tooLarge = () => error("Request is too large.", 413);
  if (Number(request.headers.get("content-length")) > maxBytes) return tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return error("Missing request body.", 400);
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let body = "";
    while (true) {
      // oxlint-disable-next-line no-await-in-loop -- consume sequentially to enforce the byte limit
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    return { value: JSON.parse(body + decoder.decode()) as unknown };
  } catch {
    return error("Invalid JSON body.", 400);
  } finally {
    reader.releaseLock();
  }
}

export function clientIp(request: Request) {
  // Outside Vercel there is no trusted proxy configured. Share one bucket.
  const ip = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")?.trim() : undefined;
  return ip && isIP(ip) ? ip : "local";
}

export async function reserve(scope: "reports" | "leads" | "recipient" | "intake" | "ai",
  subject: string, amount = 1) {
  try {
    const { data, error: failure } = await getClient().rpc("reserve_usage", {
      p_scope: scope,
      p_subject: createHash("sha256").update(subject).digest("hex"),
      p_amount: amount,
    });
    if (failure || typeof data !== "boolean") throw new Error();
    if (data) return null;
    return scope === "ai"
      ? error("Today's AI budget is exhausted. Use the manual form below.", 503)
      : error("Too many requests. Please try again in ten minutes.", 429);
  } catch {
    return error("Usage checks are unavailable. Please try again later.", 503);
  }
}
