import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { parseFarmMapQuery } from "@/utils/farm-map/url-filters";
import { listPublicListings, listPublicPins } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-listings", {
      limit: 120,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const filters = parseFarmMapQuery(req.query);
    if (req.query.pins === "1") {
      const listings = await listPublicPins(filters, 8000);
      res.setHeader(
        "Cache-Control",
        "public, s-maxage=60, stale-while-revalidate=120"
      );
      return res
        .status(200)
        .json({ listings, total: listings.length, nextCursor: null });
    }
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const cursor =
      typeof req.query.cursor === "string" ? req.query.cursor : null;
    const result = await listPublicListings(filters, limit, cursor);
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=60, stale-while-revalidate=120"
    );
    return res.status(200).json(result);
  } catch (error) {
    console.error("Farm map listings error:", error);
    return res
      .status(500)
      .json({ error: "Farm listings could not be loaded." });
  }
}
