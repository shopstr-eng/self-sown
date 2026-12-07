import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import {
  collectWebhookAppUserIds,
  syncAppleMembership,
} from "@/utils/pro/apple-iap";

// RevenueCat webhook (renewals, cancellations, refunds, transfers). The body
// is treated only as a hint of WHICH sellers changed: for each affected app
// user ID we re-read the authoritative state from RevenueCat's API and apply
// that. A forged request can therefore only cause a harmless re-sync, so no
// shared secret is required. Non-pubkey IDs (anonymous RevenueCat users) are
// ignored. A sync failure returns 500 so RevenueCat retries the delivery.

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (
    !(await applyRateLimit(req, res, "revenuecat-webhook", {
      limit: 120,
      windowMs: 60_000,
    }))
  )
    return;

  const ids = collectWebhookAppUserIds(req.body);
  try {
    for (const id of ids) {
      await syncAppleMembership(id);
    }
    return res.status(200).json({ received: true, synced: ids.length });
  } catch (error) {
    console.error("revenuecat webhook sync failed:", error);
    return res.status(500).json({ error: "Sync failed" });
  }
}
