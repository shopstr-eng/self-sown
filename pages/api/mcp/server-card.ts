import type { NextApiRequest, NextApiResponse } from "next";
import { buildServerCard } from "@/mcp/server-card";

// Recommended host location is the streamable-HTTP URL plus /server-card:
// https://self-sown.com/api/mcp/server-card
// Spec: https://github.com/modelcontextprotocol/ext-server-card/blob/main/docs/discovery.md
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, If-None-Match");
  res.setHeader("Cache-Control", "public, max-age=3600");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    return res.status(405).end();
  }

  res.setHeader("Content-Type", "application/mcp-server-card+json");
  return res.status(200).json(buildServerCard());
}
