import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (
    !(await applyRateLimit(req, res, "farm-map-request", {
      limit: 5,
      windowMs: 60_000,
    }))
  ) {
    return;
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const body = req.body ?? {};
  if (typeof body.company === "string" && body.company.trim()) {
    return res.status(200).json({ ok: true });
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!name || !email || !email.includes("@")) {
    return res.status(400).json({
      error: "Farm name and a contact email are required.",
    });
  }
  try {
    await ensureTablesInitialized();
    await getDbPool().query(
      `INSERT INTO map_listing_requests (payload, contact_email, submitted_by_pubkey)
       VALUES ($1, $2, $3)`,
      [JSON.stringify(body), email, body.pubkey ?? null]
    );
    return res.status(200).json({
      ok: true,
      message:
        "Listing request sent. We review requests before they appear on the map.",
    });
  } catch (error) {
    console.error("Farm map request error:", error);
    return res.status(500).json({
      error: "The listing request could not be saved. Try again.",
    });
  }
}
