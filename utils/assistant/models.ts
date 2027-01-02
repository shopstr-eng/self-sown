// Provider-agnostic model selection. The default slug is the current Grok
// model on OpenRouter that accepts tools and image input, verified against
// https://openrouter.ai/api/v1/models. Override with LLM_MODEL, or per feature.

export const DEFAULT_LLM_MODEL = "x-ai/grok-4.7";

export type LlmFeature =
  | "assistant"
  | "regulations"
  | "moderation"
  | "storefront"
  | "geo";

const FEATURE_ENV: Record<LlmFeature, string> = {
  assistant: "LLM_MODEL_ASSISTANT",
  regulations: "LLM_MODEL_REGULATIONS",
  moderation: "LLM_MODEL_MODERATION",
  storefront: "LLM_MODEL_STOREFRONT",
  geo: "LLM_MODEL_GEO",
};

export function llmModel(feature?: LlmFeature): string {
  const specific = feature ? process.env[FEATURE_ENV[feature]]?.trim() : "";
  if (specific) return specific;
  const shared = process.env.LLM_MODEL?.trim();
  return shared || DEFAULT_LLM_MODEL;
}

// Historical name used by the live regulations eval cadence docs.
export const ASSISTANT_MODEL = DEFAULT_LLM_MODEL;
