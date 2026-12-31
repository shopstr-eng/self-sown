import type { NextApiRequest, NextApiResponse } from "next";
import {
  envToken,
  isMarketplaceHost,
  rejectUnlessGet,
} from "@/utils/mcp/domain-verification";

// HTTP domain proof for the official MCP Registry.
// https://modelcontextprotocol.io/registry/authentication
// Body is the proof record from MCP_REGISTRY_AUTH. Unset or empty → 404.
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (rejectUnlessGet(req, res)) return;
  const proof = envToken("MCP_REGISTRY_AUTH");
  if (!proof || !isMarketplaceHost(req.headers.host)) {
    return res.status(404).end();
  }
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(proof);
}
