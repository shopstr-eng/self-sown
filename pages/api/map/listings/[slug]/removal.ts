import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import { getListingBySlug } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-removal", {
      limit: 5,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const slug = typeof req.query.slug === "string" ? req.query.slug : "";
  const email =
    typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const reason =
    typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!email.includes("@")) {
    return res.status(400).json({ error: "A contact email is required." });
  }
  try {
    const listing = await getListingBySlug(slug);
    if (!listing) return res.status(404).json({ error: "Listing not found" });
    await ensureTablesInitialized();
    await getDbPool().query(
      `INSERT INTO map_removal_requests (listing_id, requester_email, reason)
       VALUES ($1, $2, $3)`,
      [listing.id, email, reason || null]
    );
    return res.status(200).json({
      ok: true,
      message: "Removal request sent. We review these before changing the map.",
    });
  } catch (error) {
    console.error("Farm map removal error:", error);
    return res
      .status(500)
      .json({ error: "The removal request could not be saved." });
  }
}
