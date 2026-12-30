import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { parseMapSearchInput, searchMap } from "@/utils/map/producer-map";

const RATE_LIMIT = { limit: 60, windowMs: 60 * 1000 };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await applyRateLimit(req, res, "map-search", RATE_LIMIT))) return;

  try {
    const input = parseMapSearchInput({
      location: first(req.query.location),
      lat: first(req.query.lat),
      lng: first(req.query.lng),
      radiusMiles: first(req.query.radiusMiles) ?? first(req.query.radius),
      category: first(req.query.category),
      query: first(req.query.q) ?? first(req.query.query),
      pickup: first(req.query.pickup),
      delivery: first(req.query.delivery),
      limit: first(req.query.limit),
    });
    const result = await searchMap(input);
    res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30");
    return res.status(200).json(result);
  } catch (error) {
    console.error("map search failed:", error);
    return res.status(500).json({ error: "Map search failed" });
  }
}
