import { timingSafeEqual } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { isVercelCronRequest } from "@/utils/cron-auth";
import { withJobLease } from "@/utils/job-lock";

function bearerMatches(supplied: unknown, secret: string): boolean {
  const expected = `Bearer ${secret}`;
  return (
    secret.length >= 32 &&
    typeof supplied === "string" &&
    supplied.length <= 4096 &&
    Buffer.byteLength(supplied) === Buffer.byteLength(expected) &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
  );
}

export function createNotificationProcessorHandler(deps: {
  secret: () => string;
  enabled: () => boolean;
  process: () => Promise<unknown>;
}) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader("Cache-Control", "no-store");
    if (
      req.method !== "POST" &&
      !(req.method === "GET" && isVercelCronRequest(req))
    ) {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method not allowed" });
    }
    const secret = deps.secret();
    const cronOk = req.method === "GET" && isVercelCronRequest(req);
    if (!cronOk && !bearerMatches(req.headers.authorization, secret))
      return res.status(401).json({ error: "Unauthorized" });
    if (!deps.enabled()) return res.status(200).json({ enabled: false });
    try {
      const leased = await withJobLease("mobile-push-process", () =>
        deps.process()
      );
      if (leased && typeof leased === "object" && "skipped" in leased) {
        return res.status(200).json({ enabled: true, skipped: true });
      }
      return res.status(200).json({ enabled: true, result: leased });
    } catch {
      return res
        .status(503)
        .json({ error: "Notification processing unavailable" });
    }
  };
}
