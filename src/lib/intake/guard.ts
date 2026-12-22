// Standard text rates in microdollars/token, rounded up in aggregate.
// https://developers.openai.com/api/docs/models/gpt-4o-mini
export const MAX_TOKENS = 1500;
export function intakeReservation(base: string, model: string, body: string) {
  if (base !== "https://api.openai.com/v1" || model !== "gpt-4o-mini") return null;
  // Byte-level tokenizer: at most one token per UTF-8 byte. Include the
  // serialized envelope plus 1,024 tokens of additional message overhead.
  const inputBound = new TextEncoder().encode(body).length + 1024;
  return Math.ceil((inputBound * 15 + MAX_TOKENS * 60) / 100);
}
