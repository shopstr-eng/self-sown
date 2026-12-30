import type { NextApiRequest, NextApiResponse } from "next";
import {
  FARM_MAP_LOCATION_TYPES,
  type FarmMapLocationType,
} from "@self-sown/domain";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireFarmMapSeller } from "@/utils/farm-map/auth";
import { upsertMyLocation } from "@/utils/farm-map/queries";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-locations", {
      limit: 40,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST" && req.method !== "PUT") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const seller = requireFarmMapSeller(req, res, "farm-map-pin-write", {
    method: req.method,
    path: "/api/map/my-pin/locations",
  });
  if (!seller) return;
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const locationType = req.body?.locationType as FarmMapLocationType;
  if (!name || !FARM_MAP_LOCATION_TYPES.includes(locationType)) {
    return res
      .status(400)
      .json({ error: "Location name and type are required." });
  }
  try {
    const location = await upsertMyLocation(seller.pubkey, {
      id: req.body?.id,
      name,
      locationType,
      address: req.body?.address ?? null,
      city: req.body?.city ?? null,
      region: req.body?.region ?? null,
      lat: req.body?.lat != null ? Number(req.body.lat) : null,
      lng: req.body?.lng != null ? Number(req.body.lng) : null,
      schedule: req.body?.schedule ?? null,
    });
    return res.status(200).json({ location });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The location could not be saved.";
    return res.status(400).json({ error: message });
  }
}
