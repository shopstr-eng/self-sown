import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { initializeApiKeysTable } from "@/utils/mcp/auth";
import {
  extractSignedEventFromRequest,
  verifyAndConsumeSignedRequestProof,
} from "@/utils/mcp/request-proof-server";
import { resolveBearerSessionAuth } from "@/utils/assistant/session-auth";
import { SESSION_SCOPES } from "@/utils/assistant/session-token";
import {
  buildOAuthGrantRevokeProof,
  buildOAuthGrantsListProof,
} from "@/utils/oauth/consent-proof";
import {
  initializeOAuthTables,
  listGrantsForPubkey,
  revokeGrant,
  writeOAuthAudit,
} from "@/utils/oauth/store";
import type { McpRequestProof } from "@/utils/mcp/request-proof";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

async function requireGrantAuth(
  req: NextApiRequest,
  res: NextApiResponse,
  proof: McpRequestProof
): Promise<boolean> {
  const bearerAuth = await resolveBearerSessionAuth(
    req,
    SESSION_SCOPES.mcpKeys,
    proof.pubkey
  );
  if (bearerAuth !== null) {
    if (!bearerAuth.ok) {
      res.status(bearerAuth.status).json({ error: bearerAuth.error });
      return false;
    }
    return true;
  }
  const signedEvent = extractSignedEventFromRequest(req);
  const result = await verifyAndConsumeSignedRequestProof(signedEvent, proof);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return false;
  }
  return true;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (!(await applyRateLimit(req, res, "oauth2-grants:ip", RATE_LIMIT))) {
    return;
  }
  await initializeApiKeysTable();
  await initializeOAuthTables();

  const pubkey =
    (typeof req.query.pubkey === "string" && req.query.pubkey) ||
    (typeof req.body?.pubkey === "string" && req.body.pubkey) ||
    "";
  if (!pubkey) {
    return res.status(400).json({ error: "pubkey is required" });
  }

  if (req.method === "GET") {
    const ok = await requireGrantAuth(
      req,
      res,
      buildOAuthGrantsListProof(pubkey)
    );
    if (!ok) return;
    const grants = await listGrantsForPubkey(pubkey);
    return res.status(200).json({
      grants: grants.map((grant) => ({
        id: grant.id,
        client_id: grant.client_id,
        client_name: grant.client_name || grant.client_id,
        scopes: grant.scopes,
        resource: grant.resource,
        created_at: grant.created_at,
        revoked_at: grant.revoked_at,
      })),
    });
  }

  if (req.method === "DELETE") {
    const id = req.query.id ?? req.body?.id;
    if (id === undefined || id === null || id === "") {
      return res.status(400).json({ error: "id is required" });
    }
    const ok = await requireGrantAuth(
      req,
      res,
      buildOAuthGrantRevokeProof({ pubkey, id: String(id) })
    );
    if (!ok) return;
    const revoked = await revokeGrant(Number(id), pubkey);
    if (revoked) {
      await writeOAuthAudit({
        event: "grant_revoked",
        pubkey,
        grantId: Number(id),
      });
    }
    return res.status(200).json({ revoked });
  }

  res.setHeader("Allow", "GET, DELETE");
  return res.status(405).json({ error: "Method not allowed" });
}
