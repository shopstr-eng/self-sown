import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import {
  createListingFromRequest,
  mergeClaimIntoSeller,
  writeClaimEvent,
} from "./queries";

export async function decideClaim(
  claimId: string,
  adminPubkey: string,
  approve: boolean,
  reason?: string
): Promise<void> {
  await ensureTablesInitialized();
  const pool = getDbPool();
  const claim = await pool.query(`SELECT * FROM map_claims WHERE id = $1`, [
    claimId,
  ]);
  const row = claim.rows[0];
  if (!row) throw new Error("Claim not found");
  if (approve) {
    await mergeClaimIntoSeller({
      listingId: row.listing_id,
      claimantPubkey: row.claimant_pubkey,
      claimId,
      decidedBy: adminPubkey,
    });
    await pool.query(
      `UPDATE map_claims SET status = 'rejected', decided_by = $2, decided_at = now(), decision_reason = $3
       WHERE listing_id = $1 AND id <> $4 AND status IN ('pending','verified','disputed')`,
      [row.listing_id, adminPubkey, "Another claim was approved", claimId]
    );
  } else {
    await pool.query(
      `UPDATE map_claims SET status = 'rejected', decided_by = $2, decided_at = now(), decision_reason = $3, updated_at = now() WHERE id = $1`,
      [claimId, adminPubkey, reason ?? null]
    );
    await pool.query(
      `UPDATE map_listings SET claim_status = CASE WHEN owner_pubkey IS NULL THEN 'unclaimed' ELSE claim_status END, updated_at = now() WHERE id = $1`,
      [row.listing_id]
    );
    await writeClaimEvent({
      claimId,
      listingId: row.listing_id,
      actorPubkey: adminPubkey,
      action: "claim_rejected",
      detail: { reason },
    });
  }
}

export async function decideRequest(
  requestId: string,
  adminPubkey: string,
  approve: boolean,
  reason?: string
): Promise<void> {
  await ensureTablesInitialized();
  const pool = getDbPool();
  const request = await pool.query(
    `SELECT * FROM map_listing_requests WHERE id = $1`,
    [requestId]
  );
  const row = request.rows[0];
  if (!row) throw new Error("Request not found");
  if (approve) {
    await createListingFromRequest(row.payload ?? {});
  }
  await pool.query(
    `UPDATE map_listing_requests SET status = $2, reviewed_by = $3, reviewed_at = now(), reason = $4 WHERE id = $1`,
    [requestId, approve ? "approved" : "rejected", adminPubkey, reason ?? null]
  );
}

export async function decideRemoval(
  removalId: string,
  adminPubkey: string,
  approve: boolean
): Promise<void> {
  await ensureTablesInitialized();
  const pool = getDbPool();
  const removal = await pool.query(
    `SELECT * FROM map_removal_requests WHERE id = $1`,
    [removalId]
  );
  const row = removal.rows[0];
  if (!row) throw new Error("Removal request not found");
  if (approve) {
    await pool.query(
      `UPDATE map_listings SET visibility = 'removed', updated_at = now() WHERE id = $1`,
      [row.listing_id]
    );
  }
  await pool.query(
    `UPDATE map_removal_requests SET status = $2, decided_at = now() WHERE id = $1`,
    [removalId, approve ? "approved" : "rejected"]
  );
  void adminPubkey;
}

export async function mergeListings(
  fromId: string,
  intoId: string
): Promise<void> {
  await ensureTablesInitialized();
  const pool = getDbPool();
  await pool.query(
    `UPDATE map_listings SET merged_into = $2, visibility = 'hidden', updated_at = now() WHERE id = $1`,
    [fromId, intoId]
  );
  await pool.query(
    `UPDATE map_listing_sources SET listing_id = $2 WHERE listing_id = $1`,
    [fromId, intoId]
  );
}

export async function setListingVisibility(
  listingId: string,
  visibility: "visible" | "hidden"
): Promise<void> {
  await ensureTablesInitialized();
  await getDbPool().query(
    `UPDATE map_listings SET visibility = $2, updated_at = now() WHERE id = $1`,
    [listingId, visibility]
  );
}
