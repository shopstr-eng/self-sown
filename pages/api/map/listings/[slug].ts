import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { getListingBySlug } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-listing", {
      limit: 120,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const slug = typeof req.query.slug === "string" ? req.query.slug : "";
  if (!slug) return res.status(400).json({ error: "slug is required" });
  try {
    const listing = await getListingBySlug(slug);
    if (!listing) return res.status(404).json({ error: "Listing not found" });
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=60, stale-while-revalidate=120"
    );
    return res.status(200).json({ listing });
  } catch (error) {
    console.error("Farm map listing error:", error);
    return res.status(500).json({ error: "This listing could not be loaded." });
  }
}
