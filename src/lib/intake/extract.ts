import { reserve } from "@/lib/api-guard";
import { intakeReservation, MAX_TOKENS, providers, type Provider } from "./guard";
import { INTAKE_SYSTEM_PROMPT, buildIntakeUserPrompt } from "./prompt";
import { parseExtraction } from "./schema";

// Best effort per warm server instance. Only the database enforces limits.
const retryAfter: Record<Provider, number> = { gemini: 0, openai: 0 };

export function configuredProviders() {
  const keys = {
    gemini: process.env.GEMINI_API_KEY?.trim(),
    openai: process.env.INTAKE_LLM_API_KEY?.trim(),
  };
  return (["gemini", "openai"] as const).flatMap(provider => {
    const key = keys[provider];
    return key && Date.now() >= retryAfter[provider] ? [{ provider, key }] : [];
  });
}

async function invalidGeminiKey(response: Response) {
  const data = await response.json().catch(() => null);
  const details = data?.error?.details;
  return Array.isArray(details) && details.some(detail =>
    detail?.reason === "API_KEY_INVALID" || detail?.reason === "API_KEY_EXPIRED"
  );
}

export async function extract(description: string, attempts: ReturnType<typeof configuredProviders>) {
  let status = 502;
  for (const { provider, key } of attempts) {
    const { url, model } = providers[provider];
    const body = JSON.stringify({
      model,
      ...(provider === "gemini" ? { reasoning_effort: "minimal" } : { temperature: 0 }),
      max_tokens: MAX_TOKENS,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: INTAKE_SYSTEM_PROMPT },
        { role: "user", content: buildIntakeUserPrompt(description) },
      ],
    });
    // Reserve only when an attempt is actually needed. Never retry a denial.
    // oxlint-disable-next-line no-await-in-loop
    const denied = await reserve("ai", "global", intakeReservation(provider, body));
    if (denied) return denied;
    try {
      // oxlint-disable-next-line no-await-in-loop
      const response = await fetch(url, {
        method: "POST", body, redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
      });
      status = 502;
      if (!response.ok) {
        const code = response.status;
        // Gemini also returns 400 for an invalid API key.
        // oxlint-disable-next-line no-await-in-loop
        const badKey = provider === "gemini" && code === 400 && await invalidGeminiKey(response);
        if (badKey || [401, 403, 429].includes(code)) {
          retryAfter[provider] = Date.now() + 60_000;
          console.warn("AI intake provider paused", provider, code);
        } else if (code < 500 && code !== 408) {
          break;
        }
        continue;
      }
      // oxlint-disable-next-line no-await-in-loop
      const data = await response.json();
      const choice = data?.choices?.[0];
      if (choice?.finish_reason === "content_filter" || choice?.message?.refusal) break;
      if (choice?.finish_reason === "length") continue;
      const result = parseExtraction(choice?.message?.content);
      if (result) return Response.json(result);
    } catch (error) {
      status = error instanceof SyntaxError ? 502 : 504;
    }
  }
  return Response.json(
    { error: "AI extraction failed. Please use the manual form below." },
    { status },
  );
}
