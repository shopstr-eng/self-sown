/**
 * OpenAI/ChatGPT plugin surface.
 *
 * Official guideline, Commerce and monetization:
 * https://developers.openai.com/apps-sdk/app-guidelines
 * "Users may sign in to an existing paid account and access features already
 * included in their subscription. Plugins must not display subscription plans,
 * initiate new subscriptions, or promote upgrades."
 *
 * get_pricing returns Self-sown subscription plan names and prices, so the
 * OpenAI endpoint does not register it. estimate_fees returns those same plan
 * names and prices (Herd, Wrangler, and their amounts) plus links to the
 * pricing page and fee calculator, so it is excluded there too. Both tools
 * stay on the public MCP server at /api/mcp.
 */
export const OPENAI_MCP_PATH = "/api/mcp/openai";
export const OPENAI_MCP_URL = "https://self-sown.com/api/mcp/openai";

export const OPENAI_EXCLUDED_TOOLS = ["get_pricing", "estimate_fees"] as const;

export type McpProfile = "public" | "openai";

export function profileFromRequestUrl(url: string | undefined): McpProfile {
  const path = (url || "").split("?")[0] ?? "";
  return path === OPENAI_MCP_PATH || path.endsWith(OPENAI_MCP_PATH)
    ? "openai"
    : "public";
}

/** Drop fee-tool instructions from docs served on the OpenAI MCP endpoint. */
export function filterOpenAiDoc(text: string): string {
  return text
    .replace(
      /\n### Quote seller fees\n[\s\S]*?(?=\n### |\n## |$)/,
      "\n"
    )
    .replace(
      /Public map and fee tools: `search_map`, `get_pricing`, `estimate_fees`\./g,
      "Public map tool: `search_map`."
    )
    .replace(
      /Prompts `find_producers_near_me` and `compare_platform_fees` include worked\nexamples\./g,
      "The `find_producers_near_me` prompt includes a worked example."
    )
    .replace(/, `get_pricing`, `estimate_fees`/g, "")
    .replace(/`get_pricing` and `estimate_fees`/g, "the public catalog tools")
    .replace(/Public fees: get_pricing and estimate_fees\./g, "");
}
