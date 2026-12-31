/**
 * OpenAI plugin auth for the remote MCP server.
 *
 * Public tools need no sign-in, so the published type is "none".
 * Authenticated buyer and seller tools stay on the same server. When the
 * separate OAuth work lands, change OPENAI_MCP_AUTH.type to "mixed" and add
 * authorizationUrl, tokenUrl, and client from that OAuth server. Do not
 * invent those URLs before they exist.
 *
 * https://developers.openai.com/plugins/build/plugins
 */
export const OPENAI_MCP_AUTH = {
  type: "none",
} as const;

/** Auth type to publish once OAuth is live and public tools stay anonymous. */
export const OPENAI_MCP_AUTH_AFTER_OAUTH = "mixed" as const;
