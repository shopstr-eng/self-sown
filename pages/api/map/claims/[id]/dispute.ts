import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import { writeClaimEvent } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-dispute", {
      limit: 8,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const seller = requireFarmMapSeller(req, res, "farm-map-claim", {
    method: "POST",
    path: `/api/map/claims/${id}/dispute`,
  });
  if (!seller) return;
  const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
  if (!note) {
    return res
      .status(400)
      .json({ error: "Describe the problem with this listing." });
  }
  try {
    await ensureTablesInitialized();
    const pool = getDbPool();
    const listing = await pool.query(
      `SELECT id, claim_status FROM map_listings WHERE id = $1`,
      [id]
    );
    if (!listing.rows[0])
      return res.status(404).json({ error: "Listing not found" });
    await pool.query(
      `UPDATE map_listings SET claim_status = 'disputed', updated_at = now() WHERE id = $1`,
      [id]
    );
    const inserted = await pool.query(
      `INSERT INTO map_claims (listing_id, claimant_pubkey, method, status, evidence)
       VALUES ($1,$2,'manual','disputed',$3) RETURNING id`,
      [id, seller.pubkey, JSON.stringify({ note })]
    );
    await writeClaimEvent({
      claimId: inserted.rows[0].id,
      listingId: id,
      actorPubkey: seller.pubkey,
      action: "dispute_opened",
      detail: { note },
    });
    return res.status(200).json({ ok: true, claimId: inserted.rows[0].id });
  } catch (error) {
    console.error("Farm map dispute error:", error);
    return res.status(500).json({ error: "The dispute could not be sent." });
  }
}
