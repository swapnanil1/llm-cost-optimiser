/**
 * POST /api/intake — the only LLM call in the product.
 *
 * Takes a plain-English workload description, calls an LLM (OpenAI-compatible
 * chat completions API) with the intake system prompt, validates the JSON
 * response against the schema in code, and returns the structured lines for
 * user review. On any failure (missing key, timeout, invalid JSON, schema
 * violation, rate limit, spend cap) it returns a non-200 with a clear message
 * so the client can fall back to the manual form.
 *
 * Cost safety (assignment requirement: never more than $5/day on the key):
 * - MAX_INTAKE_INPUT_LENGTH caps input size before the call.
 * - Per-IP rate limiting (5 requests / 10 min).
 * - In-memory daily spend cap tracking ($5/day estimated).
 * - The real hard cap is set on the provider key itself ($5/day limit in the
 *   provider dashboard) — documented in BUILD_LOG.md.
 *
 * Provider config via env vars (no secrets in the repo):
 * - INTAKE_LLM_BASE_URL  (default https://api.openai.com/v1)
 * - INTAKE_LLM_API_KEY   (required; request 503s without it)
 * - INTAKE_LLM_MODEL     (default gpt-4o-mini)
 */

import { NextResponse } from "next/server";
import {
  MAX_INTAKE_INPUT_LENGTH,
  validateIntakeResponse,
} from "@/lib/intake/schema";
import {
  INTAKE_SYSTEM_PROMPT,
  buildIntakeUserPrompt,
} from "@/lib/intake/prompt";
import {
  checkRateLimit,
  checkSpendCap,
  recordSpend,
} from "@/lib/intake/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_TOKENS = 1_500;

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

function getClientIp(request: Request): string {
  // Vercel sets x-forwarded-for; fall back to a shared bucket otherwise.
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

export async function POST(request: Request) {
  // --- Abuse protection: input length, rate limit, spend cap ---
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const description =
    typeof body === "object" && body !== null
      ? (body as { description?: unknown }).description
      : undefined;

  if (typeof description !== "string" || description.trim().length === 0) {
    return NextResponse.json(
      { error: "Please describe your workload in a few sentences." },
      { status: 400 },
    );
  }
  if (description.length > MAX_INTAKE_INPUT_LENGTH) {
    return NextResponse.json(
      {
        error: `Description is too long (max ${MAX_INTAKE_INPUT_LENGTH} characters). Please trim it.`,
      },
      { status: 400 },
    );
  }

  const ip = getClientIp(request);
  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      {
        error:
          "Too many intake requests from your network. Please try again in a few minutes, or use the manual form below.",
      },
      { status: 429 },
    );
  }

  if (!checkSpendCap()) {
    return NextResponse.json(
      {
        error:
          "Today's AI intake budget is exhausted (daily cap reached). Please use the manual form — it works just as well.",
      },
      { status: 503 },
    );
  }

  const apiKey = process.env.INTAKE_LLM_API_KEY;
  if (!apiKey) {
    // No key configured: the tool must still work (manual form), so this is
    // a clear, non-alarming failure the client can fall back on.
    return NextResponse.json(
      {
        error:
          "AI intake is not configured on this deployment. Please use the manual form below.",
      },
      { status: 503 },
    );
  }

  const baseUrl =
    process.env.INTAKE_LLM_BASE_URL?.replace(/\/$/, "") ??
    "https://api.openai.com/v1";
  const model = process.env.INTAKE_LLM_MODEL ?? "gpt-4o-mini";

  // --- LLM call (the only one in the product) ---
  recordSpend(); // count the attempt against the daily cap

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let rawText: string;
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: MAX_TOKENS,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: INTAKE_SYSTEM_PROMPT },
          { role: "user", content: buildIntakeUserPrompt(description) },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          error:
            "The AI intake service is unavailable right now. Please use the manual form below.",
        },
        { status: 502 },
      );
    }

    const data = (await res.json()) as ChatCompletionResponse;
    rawText = data.choices?.[0]?.message?.content ?? "";
  } catch {
    return NextResponse.json(
      {
        error:
          "The AI intake timed out or failed. Please use the manual form below.",
      },
      { status: 504 },
    );
  } finally {
    clearTimeout(timeout);
  }

  // --- Parse + schema validation (in code, never trust the model) ---
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        error:
          "The AI returned an unreadable response. Please use the manual form below.",
      },
      { status: 502 },
    );
  }

  const validated = validateIntakeResponse(parsed);
  if (!validated.ok) {
    return NextResponse.json(
      {
        error:
          "The AI response did not match the expected format. Please use the manual form below.",
        details: validated.errors.slice(0, 5),
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    lines: validated.result.lines,
    notes: validated.result.notes,
  });
}