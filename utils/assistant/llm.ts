// Guarded xAI seam for Sprout, regulations explain, and content moderation.
// Reads XAI_API_KEY only. Returns null when the key is missing so callers can
// fail closed (assistant 503, explain template, moderation withhold).

import type OpenAI from "openai";
import { ASSISTANT_MODEL } from "./models";

export { ASSISTANT_MODEL };
export {
  GROK_AGENT_MODEL,
  GROK_EXPLAIN_MODEL,
  GROK_JSON_MODEL,
  GROK_MODERATION_MODEL,
} from "./models";

export const XAI_BASE_URL = "https://api.x.ai/v1";

let clientPromise: Promise<OpenAI | null> | null = null;

export async function getXaiClient(): Promise<OpenAI | null> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) return null;

  if (!clientPromise) {
    clientPromise = (async () => {
      try {
        const { default: OpenAIClient } = await import("openai");
        return new OpenAIClient({
          apiKey,
          baseURL: XAI_BASE_URL,
          // A stalled model call must not pin a request for minutes; the
          // agent loop degrades to a clean error instead.
          timeout: 30_000,
          maxRetries: 1,
        });
      } catch {
        return null;
      }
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
