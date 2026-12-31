import type { NextApiRequest, NextApiResponse } from "next";
import {
  MCP_SERVER_CARD_URL,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_TITLE,
} from "@/mcp/registry-identity";

// AI Catalog 1.0 entry pointing at the MCP Server Card.
// PulseMCP: https://www.pulsemcp.com/submit
// Catalog: https://ai-catalog.io/spec/
// Discovery: https://github.com/modelcontextprotocol/ext-server-card/blob/main/docs/discovery.md
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Cache-Control", "public, max-age=3600");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    return res.status(405).end();
  }

  res.setHeader("Content-Type", "application/ai-catalog+json");
  return res.status(200).json({
    specVersion: "1.0",
    host: {
      displayName: MCP_SERVER_TITLE,
      identifier: "self-sown.com",
      documentationUrl: "https://self-sown.com/developers",
    },
    entries: [
      {
        identifier: "urn:air:self-sown.com:mcp:self-sown",
        displayName: MCP_SERVER_TITLE,
        description: MCP_SERVER_DESCRIPTION,
        type: "application/mcp-server-card+json",
        url: MCP_SERVER_CARD_URL,
      },
    ],
  });
}
