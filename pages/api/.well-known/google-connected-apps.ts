import type { NextApiRequest, NextApiResponse } from "next";
import {
  envToken,
  isMarketplaceHost,
  rejectUnlessGet,
} from "@/utils/mcp/domain-verification";

// Google Connected Apps domain verification. No redirects.
// https://developers.google.com/connected-apps/gpc/perform-the-steps
// Tokens come from GOOGLE_CONNECTED_APPS_VERIFICATION (comma-separated).
// Unset or empty → 404.
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (rejectUnlessGet(req, res)) return;
  const tokens = envToken("GOOGLE_CONNECTED_APPS_VERIFICATION")
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0 || !isMarketplaceHost(req.headers.host)) {
    return res.status(404).end();
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({ verification_tokens: tokens });
}
