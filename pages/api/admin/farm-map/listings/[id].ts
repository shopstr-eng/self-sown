import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { requireAdmin } from "@/utils/admin/auth";
import {
  mergeListings,
  setListingVisibility,
} from "@/utils/farm-map/admin-actions";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "admin-farm-map-listing", {
      limit: 30,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const action = String(req.body?.action ?? "");
  const admin = requireAdmin(req, res, `admin-farm-map-listing-${action}`, {
    method: "POST",
    path: `/api/admin/farm-map/listings/${id}`,
    fields: { action },
  });
  if (!admin) return;
  try {
    if (action === "merge") {
      const intoId = String(req.body?.intoId ?? "");
      if (!intoId) return res.status(400).json({ error: "intoId is required" });
      await mergeListings(id, intoId);
    } else if (action === "hide") {
      await setListingVisibility(id, "hidden");
    } else if (action === "restore") {
      await setListingVisibility(id, "visible");
    } else {
      return res.status(400).json({ error: "Unknown action" });
    }
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Farm map listing admin error:", error);
    return res.status(500).json({ error: "The listing could not be updated." });
  }
}
