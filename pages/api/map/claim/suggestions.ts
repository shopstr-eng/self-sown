import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { getClaimSuggestions } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-suggestions", {
      limit: 40,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const seller = requireFarmMapSeller(req, res, "farm-map-claim", {
    method: "GET",
    path: "/api/map/claim/suggestions",
  });
  if (!seller) return;
  try {
    const address =
      typeof req.query.address === "string" ? req.query.address : null;
    const suggestions = await getClaimSuggestions(seller.pubkey, address);
    return res.status(200).json({ suggestions });
  } catch (error) {
    console.error("Farm map suggestions error:", error);
    return res
      .status(500)
      .json({ error: "Matching pins could not be loaded." });
  }
}
