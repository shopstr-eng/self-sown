import sharp from "sharp";
import type { NextApiRequest, NextApiResponse } from "next";
import {
  assessPublicUpload,
  MAX_CONTENT_BYTES,
} from "@/utils/server/content-moderation";
import { CONTENT_POLICY_MESSAGE } from "@/utils/content-policy";
import { checkRateLimit, getRequestIp } from "@/utils/rate-limit";

export const config = { api: { bodyParser: false } };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (
    !(
      await checkRateLimit(
        "content-upload",
        getRequestIp(req),
        { limit: 20, windowMs: 60_000 },
        res
      )
    ).ok ||
    !(
      await checkRateLimit(
        "content-upload-global",
        "all",
        { limit: 100, windowMs: 60_000 },
        res
      )
    ).ok
  ) {
    return res
      .status(429)
      .json({ error: "Content checks are busy. Please try again." });
  }
  const mime = req.headers["content-type"]?.split(";")[0]?.trim() ?? "";
  if (
    !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime)
  ) {
    return res.status(415).json({
      error:
        "Public uploads must be JPEG, PNG, WebP or PDF files that can be assessed.",
    });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  const timer = setTimeout(() => req.destroy(), 15_000);
  try {
    for await (const chunk of req) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_CONTENT_BYTES)
        return res
          .status(413)
          .json({ error: "Images must be 5 MB or smaller for safety checks." });
      chunks.push(bytes);
    }
    clearTimeout(timer);
    const bytes = Buffer.concat(chunks);
    const allowed = await assessPublicUpload(bytes, mime);
    if (allowed) return res.status(200).json({ allowed: true });
    let advice =
      "We couldn't approve this image. Try a different photo or retry if the check was interrupted.";
    if (mime === "application/pdf")
      advice = "Use a readable, unencrypted PDF with 1–20 pages.";
    else {
      // Inspect headers only on rejection. Don't attribute a classifier outage to a policy violation.
      try {
        const info = await sharp(bytes, {
          animated: true,
          limitInputPixels: 20_000_000,
        }).metadata();
        if ((info.pages ?? 1) > 1)
          advice =
            "Animated images aren't supported. Export one frame as a still JPEG, PNG or WebP.";
      } catch (error) {
        advice =
          error instanceof Error && /pixel limit/i.test(error.message)
            ? "The image exceeds 20 megapixels. Resize it and try again."
            : "The image could not be read. Re-export it as a still JPEG, PNG or WebP under 20 megapixels.";
      }
    }
    return res
      .status(422)
      .json({ allowed: false, error: `${advice} ${CONTENT_POLICY_MESSAGE}` });
  } catch {
    return res
      .status(503)
      .json({ allowed: false, error: CONTENT_POLICY_MESSAGE });
  } finally {
    clearTimeout(timer);
  }
}
