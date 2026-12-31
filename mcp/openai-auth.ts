/**
 * OpenAI plugin auth for the remote MCP server.
 *
 * Public tools need no sign-in, so the published type is "mixed": anonymous
 * catalog access plus OAuth 2.1 for buyer and seller tools. The OpenAI tool
 * filter stays independent of auth.
 *
 * https://developers.openai.com/plugins/build/plugins
 */
export const OPENAI_MCP_AUTH = {
  type: "mixed",
  authorizationUrl: "https://self-sown.com/oauth/authorize",
  tokenUrl: "https://self-sown.com/api/oauth2/token",
  registrationUrl: "https://self-sown.com/api/oauth2/register",
  client: { mode: "dcr" },
  resource: "https://self-sown.com/api/mcp/openai",
} as const;

/** Auth type published once OAuth is live and public tools stay anonymous. */
export const OPENAI_MCP_AUTH_AFTER_OAUTH = "mixed" as const;
