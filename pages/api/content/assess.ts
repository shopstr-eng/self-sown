import type { NextApiRequest, NextApiResponse } from "next";
import { assessPublicEvent } from "@/utils/server/content-moderation";
import { checkRateLimit, getRequestIp } from "@/utils/rate-limit";

export const config = { api: { bodyParser: { sizeLimit: "700kb" } } };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (
    !(
      await checkRateLimit(
        "content-assess",
        getRequestIp(req),
        { limit: 150, windowMs: 60_000 },
        res
      )
    ).ok ||
    !(
      await checkRateLimit(
        "content-assess-global",
        "all",
        { limit: 300, windowMs: 60_000 },
        res
      )
    ).ok
  ) {
    return res
      .status(429)
      .json({ error: "Content checks are busy. Please try again." });
  }
  const events = req.body?.events;
  if (
    !Array.isArray(events) ||
    !events.length ||
    events.length > 10 ||
    events.some((event) => !event || typeof event.kind !== "number")
  ) {
    return res.status(400).json({ error: "Provide up to 10 events." });
  }
  // Concurrency is bounded inside the moderation layer.
  const allowed = await Promise.all(
    events.map((event) => assessPublicEvent(event))
  );
  return res.status(200).json({ allowed });
}
