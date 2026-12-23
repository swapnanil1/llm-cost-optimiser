// Standard text prices in cents per million tokens. Keep hosts, models
// and prices together so environment variables cannot redirect credentials.
export const providers = {
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    model: "gemini-3.1-flash-lite",
    input: 25, output: 150,
  },
  openai: {
    url: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini",
    input: 15, output: 60,
  },
} as const;
export type Provider = keyof typeof providers;
export const MAX_TOKENS = 1500;

export function intakeReservation(provider: Provider, body: string) {
  const { input, output } = providers[provider];
  // Estimate conservatively using serialized bytes plus framing allowance.
  // Round up to whole microdollars for the shared daily counter.
  const inputBound = new TextEncoder().encode(body).length + 1024;
  return Math.ceil((inputBound * input + MAX_TOKENS * output) / 100);
}
