import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireAdmin } from "@/utils/admin/auth";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "admin-farm-map-queue", {
      limit: 30,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const admin = requireAdmin(req, res, "admin-farm-map-queue", {
    method: "POST",
    path: "/api/admin/farm-map/queue",
  });
  if (!admin) return;
  try {
    await ensureTablesInitialized();
    const pool = getDbPool();
    const [requests, claims, disputes, removals, batches] = await Promise.all([
      pool.query(
        `SELECT * FROM map_listing_requests WHERE status = 'pending' ORDER BY created_at`
      ),
      pool.query(
        `SELECT * FROM map_claims WHERE status IN ('pending','verified') ORDER BY created_at`
      ),
      pool.query(
        `SELECT * FROM map_claims WHERE status = 'disputed' ORDER BY created_at`
      ),
      pool.query(
        `SELECT * FROM map_removal_requests WHERE status = 'pending' ORDER BY created_at`
      ),
      pool.query(
        `SELECT * FROM map_import_batches ORDER BY created_at DESC LIMIT 20`
      ),
    ]);
    return res.status(200).json({
      requests: requests.rows,
      claims: claims.rows,
      disputes: disputes.rows,
      removals: removals.rows,
      batches: batches.rows,
    });
  } catch (error) {
    console.error("Farm map admin queue error:", error);
    return res
      .status(500)
      .json({ error: "The farm map queue could not be loaded." });
  }
}
