import type { NextApiRequest, NextApiResponse } from "next";
import {
  FARM_MAP_CLAIM_METHODS,
  type FarmMapClaimMethod,
} from "@self-sown/domain";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import {
  getSellerContext,
  mergeClaimIntoSeller,
  writeClaimEvent,
} from "@/utils/farm-map/queries";
import {
  createEmailCode,
  createWebsiteToken,
  hashSecret,
} from "@/utils/farm-map/claim-verification";
import { getUncachableSendGridClient } from "@/utils/email/sendgrid-client";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-claims", {
      limit: 10,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const seller = requireFarmMapSeller(req, res, "farm-map-claim", {
    method: "POST",
    path: "/api/map/claims",
    fields: {
      listingId: String(req.body?.listingId ?? ""),
      method: String(req.body?.method ?? ""),
    },
  });
  if (!seller) return;

  const listingId =
    typeof req.body?.listingId === "string" ? req.body.listingId : "";
  const method = req.body?.method as FarmMapClaimMethod;
  if (!listingId || !FARM_MAP_CLAIM_METHODS.includes(method)) {
    return res
      .status(400)
      .json({ error: "listingId and method are required." });
  }

  try {
    await ensureTablesInitialized();
    const pool = getDbPool();
    const listing = await pool.query(
      `SELECT * FROM map_listings WHERE id = $1`,
      [listingId]
    );
    const row = listing.rows[0];
    if (!row) return res.status(404).json({ error: "Listing not found" });

    if (
      row.claim_status === "claimed" &&
      row.owner_pubkey &&
      row.owner_pubkey !== seller.pubkey
    ) {
      return res.status(409).json({
        error: "This listing is managed by its owner.",
        claimed: true,
      });
    }

    const pending = await pool.query(
      `SELECT id FROM map_claims WHERE listing_id = $1 AND status IN ('pending','verified')`,
      [listingId]
    );
    const forceManual = pending.rowCount && pending.rowCount > 0;

    const context = await getSellerContext(seller.pubkey);
    let token: string | null = null;
    let code: string | null = null;
    let status = forceManual || method === "manual" ? "pending" : "pending";

    if (!forceManual && method === "email_code") {
      if (!row.email) {
        return res
          .status(400)
          .json({ error: "This listing has no published email." });
      }
      if (
        context.email &&
        context.email.toLowerCase() === String(row.email).toLowerCase()
      ) {
        const inserted = await pool.query(
          `INSERT INTO map_claims (listing_id, claimant_pubkey, method, status, evidence)
           VALUES ($1,$2,$3,'verified',$4) RETURNING id`,
          [
            listingId,
            seller.pubkey,
            method,
            JSON.stringify({ auto: "email-match" }),
          ]
        );
        await mergeClaimIntoSeller({
          listingId,
          claimantPubkey: seller.pubkey,
          claimId: inserted.rows[0].id,
        });
        return res
          .status(200)
          .json({ claimId: inserted.rows[0].id, status: "approved" });
      }
      code = createEmailCode();
      try {
        const { client, fromEmail } = await getUncachableSendGridClient();
        await client.send({
          to: row.email,
          from: fromEmail,
          subject: "Your Self-sown farm map code",
          text: `Your verification code is ${code}. It expires in 15 minutes.`,
        });
      } catch (error) {
        console.error("Farm map claim email failed:", error);
        return res.status(502).json({
          error:
            "The verification email could not be sent. Try website check or manual review.",
        });
      }
    }

    if (
      !forceManual &&
      (method === "website_meta" ||
        method === "dns_txt" ||
        method === "stall_link")
    ) {
      if (!row.website) {
        return res
          .status(400)
          .json({ error: "This listing has no website to check." });
      }
      token = createWebsiteToken();
    }

    const inserted = await pool.query(
      `INSERT INTO map_claims (listing_id, claimant_pubkey, method, status, token_hash, code_hash, evidence)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        listingId,
        seller.pubkey,
        forceManual ? "manual" : method,
        status,
        token ? hashSecret(token) : null,
        code ? hashSecret(code) : null,
        JSON.stringify({
          note: req.body?.note ?? null,
          phone: req.body?.phone ?? null,
          token: token,
        }),
      ]
    );
    await pool.query(
      `UPDATE map_listings SET claim_status = CASE WHEN claim_status = 'claimed' THEN claim_status ELSE 'pending' END, updated_at = now() WHERE id = $1`,
      [listingId]
    );
    await writeClaimEvent({
      claimId: inserted.rows[0].id,
      listingId,
      actorPubkey: seller.pubkey,
      action: "claim_started",
      detail: { method: forceManual ? "manual" : method },
    });

    return res.status(200).json({
      claimId: inserted.rows[0].id,
      status,
      method: forceManual ? "manual" : method,
      token,
      manual: Boolean(forceManual) || method === "manual",
    });
  } catch (error) {
    console.error("Farm map claim start error:", error);
    return res.status(500).json({ error: "The claim could not be started." });
  }
}
