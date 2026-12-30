import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireAdmin } from "@/utils/admin/auth";
import { decideClaim } from "@/utils/farm-map/admin-actions";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "admin-farm-map-claim", {
      limit: 30,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const action = req.body?.action === "reject" ? "reject" : "approve";
  const admin = requireAdmin(req, res, `admin-farm-map-claim-${action}`, {
    method: "POST",
    path: `/api/admin/farm-map/claims/${id}`,
    fields: { action },
  });
  if (!admin) return;
  try {
    await decideClaim(id, admin.pubkey, action === "approve", req.body?.reason);
    return res.status(200).json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The claim could not be updated.";
    return res.status(400).json({ error: message });
  }
}
