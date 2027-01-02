// Thin seam between the storefront AI composer and the LLM.
//
// This is the only storefront path that talks to the model, so the rest of
// the import feature still runs in deterministic extraction-only mode when
// no model access is available. Missing credentials return null and callers
// fall back to the deterministic draft.

import {
  completionText,
  getLlmClient,
  isResponseFormatUnsupported,
  llmModel,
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

async function completeJson(
  client: NonNullable<Awaited<ReturnType<typeof getLlmClient>>>,
  system: string,
  user: string,
  jsonMode: boolean
) {
  return client.chat.completions.create({
    model: llmModel("storefront"),
    max_tokens: MAX_TOKENS,
    ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
}

/**
 * Call the model with a system + user prompt and return parsed JSON, or null
 * if the model is unavailable or the response can't be parsed.
 */
export async function callLLMJson(
  system: string,
  user: string
): Promise<unknown> {
  const client = await getLlmClient();
  if (!client) return null;

  try {
    let completion;
    try {
      completion = await completeJson(client, system, user, true);
    } catch (error) {
      if (!isResponseFormatUnsupported(error)) throw error;
      completion = await completeJson(client, system, user, false);
    }
    const text = completionText(completion);
    if (!text) return null;
    // The system prompt asks for JSON only; extractJson still tolerates any
    // stray prose or ```json fences the model may add around the object.
    return extractJson(text);
  } catch {
    return null;
  }
}
