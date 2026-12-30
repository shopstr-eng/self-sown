import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { deleteMyLocation } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-location-delete", {
      limit: 40,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "DELETE") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const seller = requireFarmMapSeller(req, res, "farm-map-pin-write", {
    method: "DELETE",
    path: `/api/map/my-pin/locations/${id}`,
  });
  if (!seller) return;
  try {
    await deleteMyLocation(seller.pubkey, id);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Farm map location delete error:", error);
    return res
      .status(500)
      .json({ error: "The location could not be removed." });
  }
}
