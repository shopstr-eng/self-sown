import type { NextApiRequest, NextApiResponse } from "next";
import handler from "./index";

// OpenAI/ChatGPT plugin MCP endpoint. Same protocol handler as /api/mcp,
// with get_pricing and estimate_fees omitted. See mcp/openai-profile.ts.
export default function openaiHandler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  return handler(req, res);
}
