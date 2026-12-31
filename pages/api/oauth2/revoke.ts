import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { sendAgentError } from "@/utils/api/agent-error";
import {
  initializeApiKeysTable,
  revokeApiKey,
  validateApiKey,
} from "@/utils/mcp/auth";
import {
  ACCESS_TOKEN_PREFIX,
  REFRESH_TOKEN_PREFIX,
} from "@/utils/oauth/crypto";
import {
  initializeOAuthTables,
  revokeByToken,
  writeOAuthAudit,
} from "@/utils/oauth/store";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");

  if (!(await applyRateLimit(req, res, "oauth2-revoke:ip", RATE_LIMIT))) return;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendAgentError(res, {
      status: 405,
      error: "Method not allowed",
      code: "method_not_allowed",
      message: "Use POST with token=<access_token>.",
      method: req.method,
    });
  }

  const token = (req.body as { token?: string } | undefined)?.token;
  if (typeof token !== "string" || token.length === 0) {
    return res.status(400).json({
      error: "invalid_request",
      error_description: "Missing token.",
    });
  }

  try {
    await initializeApiKeysTable();
    if (
      token.startsWith(ACCESS_TOKEN_PREFIX) ||
      token.startsWith(REFRESH_TOKEN_PREFIX)
    ) {
      await initializeOAuthTables();
      const revoked = await revokeByToken(token);
      if (revoked) {
        await writeOAuthAudit({ event: "token_revoked" });
      }
      return res.status(200).json({ revoked: true });
    }

    const record = await validateApiKey(token);
    if (record) {
      await revokeApiKey(record.id, record.pubkey);
    }
    return res.status(200).json({ revoked: true });
  } catch (error) {
    console.error("oauth2/revoke failed:", error);
    return res.status(500).json({
      error: "server_error",
      error_description: "Failed to revoke the token.",
    });
  }
}
