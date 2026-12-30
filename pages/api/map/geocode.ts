import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { geocodeAddress } from "@/utils/farm-map/geocode";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-geocode", {
      limit: 20,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) return res.status(400).json({ error: "q is required" });
  try {
    const result = await geocodeAddress(q);
    if (!result) {
      return res.status(404).json({
        error:
          "We couldn't find that address. Check the spelling or drag the pin to your farm.",
      });
    }
    return res.status(200).json({ result });
  } catch (error) {
    console.error("Farm map geocode error:", error);
    return res.status(500).json({
      error:
        "We couldn't find that address. Check the spelling or drag the pin to your farm.",
    });
  }
}
