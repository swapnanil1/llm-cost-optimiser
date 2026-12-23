import { clientIp, readBody, reserve } from "@/lib/api-guard";
import { NextResponse } from "next/server";
import { MAX_INTAKE_INPUT_LENGTH } from "@/lib/intake/schema";
import { configuredProviders, extract } from "@/lib/intake/extract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const attempts = configuredProviders();
  if (!attempts.length) {
    return NextResponse.json(
      { error: "AI intake is unavailable. Please use the manual form below." },
      { status: 503 },
    );
  }
  const denied = await reserve("intake", clientIp(request));
  return denied ?? extract(description, attempts);
}
