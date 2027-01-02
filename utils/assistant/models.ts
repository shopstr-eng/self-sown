// Shared Grok model ids. docs.x.ai currently recommends grok-4.7 for chat,
// code, and agentic tool calling. grok-4.3 is the cheaper structured-output
// model used only where a JSON draft is gap-fill, not a safety or legal path.

export const GROK_AGENT_MODEL = "grok-4.7";
export const GROK_EXPLAIN_MODEL = "grok-4.7";
export const GROK_MODERATION_MODEL = "grok-4.7";
export const GROK_JSON_MODEL = "grok-4.3";

// Kept as the historical name used by the live regulations eval cadence docs.
export const ASSISTANT_MODEL = GROK_AGENT_MODEL;
