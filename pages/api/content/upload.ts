import type { NextApiRequest, NextApiResponse } from "next";
import { assessPublicUpload, MAX_CONTENT_BYTES } from "@/utils/server/content-moderation";
import { CONTENT_POLICY_MESSAGE } from "@/utils/content-policy";
import { checkRateLimit, getRequestIp } from "@/utils/rate-limit";

export const config = { api: { bodyParser: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!(await checkRateLimit("content-upload", getRequestIp(req), { limit: 20, windowMs: 60_000 }, res)).ok ||
      !(await checkRateLimit("content-upload-global", "all", { limit: 100, windowMs: 60_000 }, res)).ok) {
    return res.status(429).json({ error: "Content checks are busy. Please try again." });
  }
  const mime = req.headers["content-type"]?.split(";")[0]?.trim() ?? "";
  if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime)) {
    return res.status(415).json({ error: "Public uploads must be JPEG, PNG, WebP or PDF files that can be assessed." });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  const timer = setTimeout(() => req.destroy(), 15_000);
  try {
    for await (const chunk of req) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_CONTENT_BYTES) return res.status(413).json({ error: "Images must be 5 MB or smaller for safety checks." });
      chunks.push(bytes);
    }
    clearTimeout(timer);
    const allowed = await assessPublicUpload(Buffer.concat(chunks), mime);
    return res.status(allowed ? 200 : 422).json(allowed ? { allowed: true } : { allowed: false, error: CONTENT_POLICY_MESSAGE });
  } catch {
    return res.status(503).json({ allowed: false, error: CONTENT_POLICY_MESSAGE });
  } finally {
    clearTimeout(timer);
  }
}
