import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import {
  getSellerContext,
  mergeClaimIntoSeller,
  writeClaimEvent,
} from "@/utils/farm-map/queries";
import {
  dnsHasVerifyToken,
  hashSecret,
  websiteHasMetaToken,
  websiteLinksToStall,
} from "@/utils/farm-map/claim-verification";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-claim-verify", {
      limit: 15,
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
    path: `/api/map/claims/${id}/verify`,
  });
  if (!seller) return;

  try {
    await ensureTablesInitialized();
    const pool = getDbPool();
    const claimResult = await pool.query(
      `SELECT c.*, l.website, l.email, l.stall_slug FROM map_claims c JOIN map_listings l ON l.id = c.listing_id WHERE c.id = $1`,
      [id]
    );
    const claim = claimResult.rows[0];
    if (!claim || claim.claimant_pubkey !== seller.pubkey) {
      return res.status(404).json({ error: "Claim not found" });
    }
    if (claim.attempts >= 5) {
      return res.status(429).json({
        error: "Too many attempts. Send a new code or ask for manual review.",
      });
    }

    let verified = false;
    if (claim.method === "email_code") {
      const code =
        typeof req.body?.code === "string" ? req.body.code.trim() : "";
      verified = Boolean(
        claim.code_hash && hashSecret(code) === claim.code_hash
      );
      if (!verified) {
        await pool.query(
          `UPDATE map_claims SET attempts = attempts + 1, updated_at = now() WHERE id = $1`,
          [id]
        );
        return res.status(400).json({
          error:
            "That code doesn't match. Check the email we sent or send a new code.",
        });
      }
    } else if (claim.method === "website_meta") {
      const token = claim.evidence?.token;
      verified = Boolean(
        token &&
        claim.website &&
        (await websiteHasMetaToken(claim.website, token))
      );
    } else if (claim.method === "dns_txt") {
      const token = claim.evidence?.token;
      verified = Boolean(
        token &&
        claim.website &&
        (await dnsHasVerifyToken(claim.website, token))
      );
    } else if (claim.method === "stall_link") {
      const context = await getSellerContext(seller.pubkey);
      verified = Boolean(
        claim.website &&
        context.shopSlug &&
        (await websiteLinksToStall(claim.website, context.shopSlug))
      );
    }

    if (!verified) {
      return res.status(400).json({
        error: "The website check did not find the verification token yet.",
      });
    }

    await mergeClaimIntoSeller({
      listingId: claim.listing_id,
      claimantPubkey: seller.pubkey,
      claimId: id,
    });
    await writeClaimEvent({
      claimId: id,
      listingId: claim.listing_id,
      actorPubkey: seller.pubkey,
      action: "claim_verified",
    });
    return res.status(200).json({ status: "approved" });
  } catch (error) {
    console.error("Farm map claim verify error:", error);
    return res.status(500).json({ error: "The claim could not be verified." });
  }
}
