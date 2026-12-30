import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireAdmin } from "@/utils/admin/auth";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "admin-farm-map-batch", {
      limit: 20,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const action = String(req.body?.action ?? "");
  const admin = requireAdmin(req, res, `admin-farm-map-batch-${action}`, {
    method: "POST",
    path: `/api/admin/farm-map/batches/${id}`,
    fields: { action },
  });
  if (!admin) return;
  if (action !== "approve" && action !== "reject") {
    return res.status(400).json({ error: "Choose approve or reject." });
  }
  try {
    await ensureTablesInitialized();
    const pool = getDbPool();
    const batch = await pool.query(
      `SELECT id, status, report FROM map_import_batches WHERE id = $1`,
      [id]
    );
    const row = batch.rows[0] as
      | { id: string; status: string; report: { listingIds?: string[] } }
      | undefined;
    if (!row) return res.status(404).json({ error: "Import batch not found." });
    if (row.status !== "staged") {
      return res
        .status(409)
        .json({ error: "This import batch was already reviewed." });
    }
    const listingIds = row.report?.listingIds ?? [];
    if (action === "approve" && listingIds.length) {
      await pool.query(
        `UPDATE map_listings
         SET visibility = 'visible', updated_at = now()
         WHERE id = ANY($1::uuid[])
           AND origin = 'import'
           AND claim_status = 'unclaimed'
           AND owner_pubkey IS NULL`,
        [listingIds]
      );
    }
    await pool.query(
      `UPDATE map_import_batches
       SET status = $2, reviewed_by = $3, reviewed_at = now()
       WHERE id = $1`,
      [id, action === "approve" ? "approved" : "rejected", admin.pubkey]
    );
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Farm map batch review error:", error);
    return res
      .status(500)
      .json({ error: "The import batch could not be updated." });
  }
}
