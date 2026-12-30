import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { isAdminPubkey } from "@/utils/admin/auth";
import { verifyNostrAuth } from "@/utils/stripe/verify-nostr-auth";
import {
  digestAgentFeedback,
  listAgentFeedback,
} from "@/utils/mcp/agent-feedback";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

function parseSignedEvent(req: NextApiRequest): unknown {
  if (req.method === "POST") return req.body?.signedEvent ?? null;
  if (typeof req.query.signedEvent === "string") {
    try {
      return JSON.parse(req.query.signedEvent);
    } catch {
      return null;
    }
  }
  return null;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (!(await applyRateLimit(req, res, "admin-agent-feedback", RATE_LIMIT)))
    return;

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const headerSecret = req.headers["x-admin-secret"];
  const envSecret = process.env.ADMIN_API_SECRET;
  if (!(envSecret && headerSecret === envSecret)) {
    const signedEvent = parseSignedEvent(req);
    if (!signedEvent) {
      return res.status(401).json({ error: "Admin authentication required" });
    }
    const result = verifyNostrAuth(
      signedEvent,
      undefined,
      "admin-agent-feedback" as any,
      {
        method: req.method as any,
        path: "/api/admin/agent-feedback",
      } as any
    );
    if (!result.valid) {
      return res
        .status(401)
        .json({ error: result.error || "Invalid admin auth" });
    }
    if (!isAdminPubkey(result.pubkey)) {
      return res.status(403).json({ error: "Not an admin" });
    }
  }

  const limitRaw =
    typeof req.query.limit === "string" ? Number(req.query.limit) : 100;
  const daysRaw =
    typeof req.query.days === "string" ? Number(req.query.days) : 7;

  try {
    const [reports, digest] = await Promise.all([
      listAgentFeedback(Number.isFinite(limitRaw) ? limitRaw : 100),
      digestAgentFeedback(Number.isFinite(daysRaw) ? daysRaw : 7),
    ]);
    return res.status(200).json({ digest, reports });
  } catch (error) {
    console.error("Admin agent feedback error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}
