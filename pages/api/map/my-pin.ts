import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { getMyPin, saveMyPin } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-my-pin", {
      limit: 40,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method === "GET") {
    const seller = requireFarmMapSeller(req, res, "farm-map-pin-read", {
      method: "GET",
      path: "/api/map/my-pin",
    });
    if (!seller) return;
    try {
      return res.status(200).json({ pin: await getMyPin(seller.pubkey) });
    } catch (error) {
      console.error("Farm map my-pin read error:", error);
      return res
        .status(500)
        .json({ error: "Your map pin could not be loaded." });
    }
  }
  if (req.method === "PUT" || req.method === "POST") {
    const seller = requireFarmMapSeller(req, res, "farm-map-pin-write", {
      method: req.method,
      path: "/api/map/my-pin",
    });
    if (!seller) return;
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({
        error: "Set a pin on the map before saving.",
      });
    }
    try {
      const pin = await saveMyPin(seller.pubkey, {
        name: req.body?.name,
        address: req.body?.address ?? null,
        city: req.body?.city ?? null,
        region: req.body?.region ?? null,
        lat,
        lng,
        precision: req.body?.precision === "area" ? "area" : "exact",
        visible: req.body?.visible !== false,
      });
      return res.status(200).json({ pin });
    } catch (error) {
      console.error("Farm map my-pin save error:", error);
      return res
        .status(500)
        .json({ error: "Your map pin could not be saved." });
    }
  }
  return res.status(405).json({ error: "Method not allowed" });
}
