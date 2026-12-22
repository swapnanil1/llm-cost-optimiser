import { clientIp, readBody, reserve } from "@/lib/api-guard";
import { NextResponse } from "next/server";
import {
  MAX_INTAKE_INPUT_LENGTH,
  validateIntakeResponse,
} from "@/lib/intake/schema";
import {
  INTAKE_SYSTEM_PROMPT,
  buildIntakeUserPrompt,
} from "@/lib/intake/prompt";
import { intakeReservation, MAX_TOKENS } from "@/lib/intake/guard";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUEST_TIMEOUT_MS = 20_000;


interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

export async function POST(request: Request) {
  // --- Abuse protection: input length, rate limit, spend cap ---
  const parsedBody = await readBody(request, 24576);
  if (parsedBody instanceof Response) return parsedBody;
  const body = parsedBody.value;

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
  const payload = JSON.stringify({
    model,
    temperature: 0,
    max_tokens: MAX_TOKENS,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: INTAKE_SYSTEM_PROMPT },
      { role: "user", content: buildIntakeUserPrompt(description) },
    ],
  });
  const cost = intakeReservation(baseUrl, model, payload);
  if (!cost) return NextResponse.json(
    { error: "AI pricing is unverified. Use the manual form below." }, { status: 503 },
  );
  const denied = await reserve("intake", clientIp(request)) ?? await reserve("ai", "global", cost);
  if (denied) return denied;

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
      body: payload,
      redirect: "error",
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