import type { NextApiRequest, NextApiResponse } from "next";
import { authorizeFlowJob, jobRequestAllowedMethod } from "@/utils/cron-auth";
import { pollPendingVercelDomains } from "@/utils/custom-domain-vercel";
import { withJobLease } from "@/utils/job-lock";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (!jobRequestAllowedMethod(req)) {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!authorizeFlowJob(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const leased = await withJobLease("custom-domain-poll", () =>
    pollPendingVercelDomains()
  );
  if (typeof leased === "object" && leased && "skipped" in leased) {
    return res.status(200).json({ checked: 0, skipped: true });
  }
  return res.status(200).json({ checked: leased });
}
