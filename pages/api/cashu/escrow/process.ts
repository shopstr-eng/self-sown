// POST /api/cashu/escrow/process
//
// Internal cron for the Cashu escrow payout worker. Gated by the shared
// FLOW_PROCESSOR_SECRET (no Nostr auth; there is no per-user caller), invoked
// periodically by the internal scheduler (utils/email/flow-scheduler.ts).
//
// Each run recovers stale claims, enqueues refunds for expired locked
// escrows, and drains pending outbox entries — performing the P2PK
// release/refund at the mint and finalizing with the claim fencing token.
// When escrow is not enabled and configured the sweep is a no-op, so this
// endpoint is safe to call unconditionally.

import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import {
  ESCROW_PAYOUT_BATCH_SIZE,
  runEscrowPayoutSweep,
} from "@/utils/cashu/escrow-payout-worker";
import { authorizeFlowJob, jobRequestAllowedMethod } from "@/utils/cron-auth";
import { withJobLease } from "@/utils/job-lock";

const MAX_BATCH_SIZE = 100;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (!jobRequestAllowedMethod(req)) {
    res.setHeader("Allow", "POST, GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const allowed = await applyRateLimit(req, res, "cashu-escrow-process", {
    limit: 10,
    windowMs: 60_000,
  });
  if (!allowed) return;

  if (!authorizeFlowJob(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const rawBatch = Number(req.body?.batch_size);
  const batchSize =
    Number.isSafeInteger(rawBatch) && rawBatch >= 1
      ? Math.min(rawBatch, MAX_BATCH_SIZE)
      : ESCROW_PAYOUT_BATCH_SIZE;

  try {
    const leased = await withJobLease("cashu-escrow-process", async () =>
      runEscrowPayoutSweep({ batchSize })
    );
    if ("reason" in leased && leased.reason === "overlap") {
      return res.status(200).json({ ok: true, skipped: true });
    }
    return res.status(200).json({ ok: true, ...leased });
  } catch (error) {
    console.error("cashu escrow payout sweep failed:", error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Escrow sweep failed",
    });
  }
}
