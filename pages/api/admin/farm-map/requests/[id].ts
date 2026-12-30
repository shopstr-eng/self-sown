import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireAdmin } from "@/utils/admin/auth";
import { decideRequest } from "@/utils/farm-map/admin-actions";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "admin-farm-map-request", {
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
  const admin = requireAdmin(req, res, `admin-farm-map-request-${action}`, {
    method: "POST",
    path: `/api/admin/farm-map/requests/${id}`,
    fields: { action },
  });
  if (!admin) return;
  try {
    await decideRequest(
      id,
      admin.pubkey,
      action === "approve",
      req.body?.reason
    );
    return res.status(200).json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The request could not be updated.";
    return res.status(400).json({ error: message });
  }
}
