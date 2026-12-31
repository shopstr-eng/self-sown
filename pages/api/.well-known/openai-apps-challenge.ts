import type { NextApiRequest, NextApiResponse } from "next";
import {
  envToken,
  isMarketplaceHost,
  rejectUnlessGet,
} from "@/utils/mcp/domain-verification";

// OpenAI plugin domain verification. Plain-text token only.
// https://developers.openai.com/plugins/deploy/submission
// Token comes from OPENAI_APPS_CHALLENGE. Unset or empty → 404.
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (rejectUnlessGet(req, res)) return;
  const token = envToken("OPENAI_APPS_CHALLENGE");
  if (!token || !isMarketplaceHost(req.headers.host)) {
    return res.status(404).end();
  }
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(token);
}
