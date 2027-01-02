// Thin seam between the storefront AI composer and the LLM (xAI / Grok).
//
// This is intentionally the ONLY place that talks to the model, so the rest of
// the import feature compiles and runs (in deterministic extraction-only mode)
// when no model access is available. Credentials come from XAI_API_KEY.
// When it is absent this returns null and callers fall back to the
// deterministic draft.

import {
  getXaiClient,
  completionText,
  GROK_JSON_MODEL,
} from "@/utils/assistant/llm";

const MAX_TOKENS = 8192;

function extractJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // fall through to a best-effort slice
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Call the model with a system + user prompt and return parsed JSON, or null
 * if the model is unavailable or the response can't be parsed.
 */
export async function callLLMJson(
  system: string,
  user: string
): Promise<unknown> {
  const client = await getXaiClient();
  if (!client) return null;

  try {
    const completion = await client.chat.completions.create({
      model: GROK_JSON_MODEL,
      max_completion_tokens: MAX_TOKENS,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    const text = completionText(completion);
    if (!text) return null;
    // The system prompt asks for JSON only; extractJson still tolerates any
    // stray prose or ```json fences the model may add around the object.
    return extractJson(text);
  } catch {
    return null;
  }
}
