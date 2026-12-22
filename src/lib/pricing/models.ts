/**
 * Pricing data layer for the Meterline LLM Cost Optimizer.
 *
 * Every price is per 1,000,000 tokens in USD and cites an official source URL
 * plus the date it was checked. See PRICING_SOURCES.md for the full citation
 * list and caveats. Prices change often — re-verify before relying on them.
 */

/** Quality tier of a model, used for routing and downgrade recommendations. */
export type ModelTier = "frontier" | "mid" | "budget" | "open-weight";

/** How a provider prices prompt caching. */
export type CachingSupport =
  /** Automatic caching, cached input billed at `cachedInputPrice`. */
  | "automatic"
  /** Explicit cache writes with a surcharge; reads at `cachedInputPrice`. */
  | "explicit"
  /** No prompt caching available. */
  | "none";

/** A long-context surcharge that kicks in above a prompt-size threshold. */
export interface LongContextSurcharge {
  /** Prompts with MORE THAN this many input tokens pay the surcharge rates. */
  aboveInputTokens: number;
  cachedInputPrice?: number;
  /** Input price per 1M tokens when the surcharge applies. */
  inputPrice: number;
  /** Output price per 1M tokens when the surcharge applies. */
  outputPrice: number;
}

export interface ModelPricing {
  /** Model id as used by the provider API (informational). */
  id: string;
  /** Display name shown in the UI. */
  name: string;
  provider: string;
  tier: ModelTier;
  /** Input price per 1M tokens (standard/short context). */
  inputPrice: number;
  /** Output price per 1M tokens (standard/short context). */
  outputPrice: number;
  caching: CachingSupport;
  /** Cached-input price per 1M tokens; null when caching is "none". */
  cachedInputPrice: number | null;
  /** Optional long-context surcharge (e.g. prompts > 200K tokens). */
  longContext?: LongContextSurcharge;
  /** Official pricing page URL (citation). */
  sourceUrl: string;
  /** Date the price was last verified, YYYY-MM-DD. */
  checkedAt: string;
}

/**
 * Batch pricing multiplier. OpenAI, Anthropic, Google, Mistral and Together
 * offer batch pricing. DeepSeek off-peak rates receive no further discount.
 */
export const BATCH_DISCOUNT = 0.5;

/** Meterline's flat committed-capacity discount (assignment spec). */
export const METERLINE_DISCOUNT = 0.2;

export const CHECKED_AT = "2026-12-22";

export const MODELS: readonly ModelPricing[] = [
  // ── Frontier tier ────────────────────────────────────────────────────────
  {
    id: "claude-fable-5.2",
    name: "Claude Fable 5.2",
    provider: "Anthropic",
    tier: "frontier",
    inputPrice: 8,
    outputPrice: 40,
    caching: "explicit",
    cachedInputPrice: 0.2, // 0.025x read rate for Fable 5.2
    sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    provider: "OpenAI",
    tier: "frontier",
    inputPrice: 8,
    outputPrice: 40,
    caching: "automatic",
    cachedInputPrice: 0.4,
    longContext: { aboveInputTokens: 272_000, inputPrice: 16, outputPrice: 60, cachedInputPrice: 0.8 },
    sourceUrl: "https://developers.openai.com/api/docs/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini Carbon",
    provider: "Google",
    tier: "frontier",
    inputPrice: 4,
    outputPrice: 20,
    caching: "automatic",
    cachedInputPrice: 0.2, // implicit caching only
    sourceUrl: "https://aistudio.google.com/docs/pricing",
    checkedAt: CHECKED_AT,
  },

  // ── Mid tier ─────────────────────────────────────────────────────────────
  {
    id: "claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: "Anthropic",
    tier: "mid",
    inputPrice: 4,
    outputPrice: 20,
    caching: "explicit",
    cachedInputPrice: 0.2, // 0.05x read rate
    sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    provider: "Anthropic",
    tier: "mid",
    inputPrice: 2,
    outputPrice: 10,
    caching: "explicit",
    cachedInputPrice: 0.1, // 0.05x read rate
    sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    provider: "OpenAI",
    tier: "mid",
    inputPrice: 2,
    outputPrice: 10,
    caching: "automatic",
    cachedInputPrice: 0.1,
    longContext: { aboveInputTokens: 272_000, inputPrice: 4, outputPrice: 15, cachedInputPrice: 0.2 },
    sourceUrl: "https://developers.openai.com/api/docs/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gemini-3.1-pro",
    name: "Gemini 3.1 Pro",
    provider: "Google",
    tier: "mid",
    inputPrice: 2,
    outputPrice: 12,
    caching: "automatic",
    cachedInputPrice: 0.2,
    longContext: { aboveInputTokens: 200_000, inputPrice: 4, outputPrice: 18, cachedInputPrice: 0.4 },
    sourceUrl: "https://aistudio.google.com/docs/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "mistral-large-4",
    name: "Mistral Large 4",
    provider: "Mistral",
    tier: "mid",
    inputPrice: 0.7,
    outputPrice: 2.1,
    caching: "automatic",
    cachedInputPrice: 0.07,
    sourceUrl: "https://docs.mistral.ai/inference/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "deepseek-v4-pro",
    name: "DeepSeek V4 Pro",
    provider: "DeepSeek",
    tier: "mid",
    inputPrice: 0.66, // off-peak cache-miss rate; peak is 2x
    outputPrice: 1.98, // off-peak; peak is 2x
    caching: "automatic",
    cachedInputPrice: 0.022, // off-peak cache-hit
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing/",
    checkedAt: CHECKED_AT,
  },

  // ── Budget tier ──────────────────────────────────────────────────────────
  {
    id: "claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    provider: "Anthropic",
    tier: "budget",
    inputPrice: 0.1,
    outputPrice: 0.5,
    caching: "explicit",
    cachedInputPrice: 0.01, // 0.1x read rate
    longContext: { aboveInputTokens: 100_000, inputPrice: 0.5, outputPrice: 2.5, cachedInputPrice: 0.05 },
    sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gpt-6-luna",
    name: "GPT-6 Luna",
    provider: "OpenAI",
    tier: "budget",
    inputPrice: 0.1,
    outputPrice: 0.5,
    caching: "automatic",
    cachedInputPrice: 0.01,
    longContext: { aboveInputTokens: 272_000, inputPrice: 0.2, outputPrice: 0.75, cachedInputPrice: 0.02 },
    sourceUrl: "https://developers.openai.com/api/docs/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash-Lite",
    provider: "Google",
    tier: "budget",
    inputPrice: 0.1,
    outputPrice: 0.4,
    caching: "automatic",
    cachedInputPrice: 0.01,
    sourceUrl: "https://aistudio.google.com/docs/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "Google",
    tier: "budget",
    inputPrice: 0.75, // introductory price through 2026-12-31
    outputPrice: 3.75,
    caching: "automatic",
    cachedInputPrice: 0.075,
    sourceUrl: "https://aistudio.google.com/docs/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "mistral-5-flash",
    name: "Mistral 5 Flash",
    provider: "Mistral",
    tier: "budget",
    inputPrice: 0.21,
    outputPrice: 0.6,
    caching: "automatic",
    cachedInputPrice: 0.025,
    sourceUrl: "https://docs.mistral.ai/inference/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "mistral-5-nano",
    name: "Mistral 5 Nano",
    provider: "Mistral",
    tier: "budget",
    inputPrice: 0.105,
    outputPrice: 0.3,
    caching: "automatic",
    cachedInputPrice: 0.0125,
    sourceUrl: "https://docs.mistral.ai/inference/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash",
    provider: "DeepSeek",
    tier: "budget",
    inputPrice: 0.15, // off-peak cache-miss; peak is 2x
    outputPrice: 0.6, // off-peak; peak is 2x
    caching: "automatic",
    cachedInputPrice: 0.003, // off-peak cache-hit
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing/",
    checkedAt: CHECKED_AT,
  },

  // ── Open-weight hosted (routing targets) ─────────────────────────────────
  {
    id: "openai/gpt-oss-120b",
    name: "GPT OSS 120B (Groq)",
    provider: "Groq",
    tier: "open-weight",
    inputPrice: 0.33,
    outputPrice: 0.71,
    caching: "automatic",
    cachedInputPrice: 0.165,
    sourceUrl: "https://console.groq.com/docs/models",
    checkedAt: CHECKED_AT,
  },
  {
    id: "openai/gpt-oss-20b",
    name: "GPT OSS 20B (Groq)",
    provider: "Groq",
    tier: "open-weight",
    inputPrice: 0.17,
    outputPrice: 0.36,
    caching: "automatic",
    cachedInputPrice: 0.085,
    sourceUrl: "https://console.groq.com/docs/models",
    checkedAt: CHECKED_AT,
  },
  {
    id: "meta-llama/llama-3.3-70b-versatile",
    name: "Llama 3.3 70B (Groq)",
    provider: "Groq",
    tier: "open-weight",
    inputPrice: 0.59,
    outputPrice: 0.79,
    caching: "none",
    cachedInputPrice: null,
    sourceUrl: "https://home.cloud.groq.io/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
    name: "DeepSeek V4.1 Flash 1214 (Together)",
    provider: "Together AI",
    tier: "open-weight",
    inputPrice: 0.24,
    outputPrice: 0.96,
    caching: "automatic",
    cachedInputPrice: 0.0048,
    sourceUrl: "https://www.together.ai/pricing",
    checkedAt: CHECKED_AT,
  },
  {
    id: "Qwen/Qwen3.5-9B",
    name: "Qwen3.5 9B (Together)",
    provider: "Together AI",
    tier: "open-weight",
    inputPrice: 0.17,
    outputPrice: 0.25,
    caching: "none",
    cachedInputPrice: null,
    sourceUrl: "https://www.together.ai/pricing",
    checkedAt: CHECKED_AT,
  },
] as const;

/** Look up a model by id. Throws for unknown ids (fail fast, no silent fallback). */
export function getModel(id: string): ModelPricing {
  const model = MODELS.find((m) => m.id === id);
  if (!model) {
    throw new Error(`Unknown model id: ${id}`);
  }
  return model;
}

/** All models in a given tier. */
export function getModelsByTier(tier: ModelTier): ModelPricing[] {
  return MODELS.filter((m) => m.tier === tier);
}