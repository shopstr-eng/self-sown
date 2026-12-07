import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import {
  buildProAppleSyncProof,
  extractSignedEventFromRequest,
  verifySignedHttpRequestProof,
} from "@/utils/nostr/request-auth";
import { isAppleAppUserId, syncAppleMembership } from "@/utils/pro/apple-iap";
import { getMembershipView } from "@/utils/pro/membership";

// Called by the iOS app right after an App Store purchase or "Restore
// purchases". Re-reads the seller's purchases from RevenueCat server-side (the
// client's own claim is never trusted) and returns the updated membership.
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (
    !(await applyRateLimit(req, res, "pro-apple-sync", {
      limit: 30,
      windowMs: 60_000,
    }))
  )
    return;

  const { pubkey } = req.body || {};
  if (!isAppleAppUserId(pubkey)) {
    return res.status(400).json({ error: "A valid pubkey is required" });
  }

  const verification = verifySignedHttpRequestProof(
    extractSignedEventFromRequest(req),
    buildProAppleSyncProof(pubkey)
  );
  if (!verification.ok) {
    return res.status(verification.status).json({ error: verification.error });
  }

  try {
    const result = await syncAppleMembership(pubkey);
    const view = await getMembershipView(pubkey);
    return res.status(200).json({ ...view, appleSync: result });
  } catch (error) {
    console.error("pro apple sync failed:", error);
    return res
      .status(502)
      .json({ error: "Could not confirm the App Store purchase. Try again." });
  }
}
