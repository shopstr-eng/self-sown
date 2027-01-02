// OpenAI-compatible chat-completions client. Launch traffic goes to OpenRouter;
// the same client works against any compatible endpoint, including a later
// Routstr node, by changing LLM_BASE_URL and LLM_API_KEY.

import type OpenAI from "openai";
import { llmModel } from "./models";

export { ASSISTANT_MODEL, DEFAULT_LLM_MODEL, llmModel } from "./models";
export type { LlmFeature } from "./models";

export const DEFAULT_LLM_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_REFERER = "https://self-sown.com";
export const OPENROUTER_TITLE = "Self-sown";

export type LlmConfig = {
  apiKey: string;
  baseURL: string;
  defaultHeaders?: Record<string, string>;
};

export type LlmHealth = {
  configured: boolean;
  baseURL: string;
  model: string;
  error?: string;
};

let clientPromise: Promise<OpenAI | null> | null = null;
let clientCacheKey = "";

export function resolveLlmApiKey(
  env: Record<string, string | undefined> = process.env
): string | null {
  const primary = env.LLM_API_KEY?.trim();
  if (primary) return primary;
  const openRouter = env.OPENROUTER_API_KEY?.trim();
  return openRouter || null;
}

export function resolveLlmBaseUrl(
  env: Record<string, string | undefined> = process.env
): string {
  return env.LLM_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL;
}

export function isOpenRouterBaseUrl(baseURL: string): boolean {
  try {
    return new URL(baseURL).hostname === "openrouter.ai";
  } catch {
    return false;
  }
}

export function resolveLlmConfig(
  env: Record<string, string | undefined> = process.env
): LlmConfig | null {
  const apiKey = resolveLlmApiKey(env);
  if (!apiKey) return null;
  const baseURL = resolveLlmBaseUrl(env);
  return {
    apiKey,
    baseURL,
    defaultHeaders: isOpenRouterBaseUrl(baseURL)
      ? {
          "HTTP-Referer": OPENROUTER_REFERER,
          "X-Title": OPENROUTER_TITLE,
        }
      : undefined,
  };
}

export function llmHealth(
  env: Record<string, string | undefined> = process.env
): LlmHealth {
  const baseURL = resolveLlmBaseUrl(env);
  const model = env.LLM_MODEL?.trim() || llmModel();
  if (!resolveLlmApiKey(env)) {
    return {
      configured: false,
      baseURL,
      model,
      error: "LLM_API_KEY or OPENROUTER_API_KEY is not set",
    };
  }
  return { configured: true, baseURL, model };
}

export function resetLlmClientForTests(): void {
  clientPromise = null;
  clientCacheKey = "";
}

export async function getLlmClient(): Promise<OpenAI | null> {
  const config = resolveLlmConfig();
  if (!config) return null;

  const cacheKey = `${config.baseURL}\n${config.apiKey}`;
  if (!clientPromise || clientCacheKey !== cacheKey) {
    clientCacheKey = cacheKey;
    clientPromise = (async () => {
      const { default: OpenAIClient } = await import("openai");
      return new OpenAIClient({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        defaultHeaders: config.defaultHeaders,
        // Surface provider failures immediately. The assistant route already
        // has its own request deadline.
        maxRetries: 0,
      });
    })();
  }
  return clientPromise;
}

export function completionText(result: {
  choices?: Array<{ message?: { content?: unknown } }>;
}): string {
  const content = result.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      part &&
      typeof part === "object" &&
      "type" in part &&
      part.type === "text" &&
      "text" in part &&
      typeof part.text === "string"
        ? part.text
        : ""
    )
    .join("");
}

export function isResponseFormatUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /response_format|json_object|structured.?output/i.test(message);
}
