import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { sendAgentError } from "@/utils/api/agent-error";
import { SITE_URL, originFromHostHeader } from "@/utils/site-url";
import { MCP_OAUTH_SCOPES } from "@/utils/oauth/scopes";

// RFC 9728 metadata for the MCP resource at /api/mcp. Published at
// /.well-known/oauth-protected-resource/api/mcp so clients that key discovery
// off the MCP URL (path included) get a matching `resource` value.
const RATE_LIMIT = { limit: 600, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (
    !(await applyRateLimit(
      req,
      res,
      "well-known-protected-resource-mcp",
      RATE_LIMIT
    ))
  )
    return;

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return sendAgentError(res, {
      status: 405,
      error: "Method not allowed",
      code: "method_not_allowed",
      message: "Use GET to retrieve the protected-resource metadata.",
      method: req.method,
    });
  }

  const origin = originFromHostHeader(req.headers.host);
  return res.status(200).json({
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [...MCP_OAUTH_SCOPES],
    resource_documentation: `${SITE_URL}/developers`,
  });
}
