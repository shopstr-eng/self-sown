import type { NextApiRequest, NextApiResponse } from "next";
import { normalizeUsPhone } from "@self-sown/domain";
import { applyRateLimit } from "@/utils/rate-limit";
import { savePhoneSmsConsent } from "@/utils/sms/sms-service";

const RATE_LIMIT = { limit: 20, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await applyRateLimit(req, res, "sms-guest-consent", RATE_LIMIT)))
    return;

  if (req.body?.consent !== true) {
    return res.status(200).json({ saved: false });
  }
  const phone = normalizeUsPhone(req.body?.phone);
  if (!phone) {
    return res.status(400).json({ error: "Enter a US phone number." });
  }
  const source =
    typeof req.body?.source === "string"
      ? req.body.source.slice(0, 200)
      : "guest";
  try {
    // sms_phone_consents is an audit record, not a send source.
    const saved = await savePhoneSmsConsent(phone, source);
    return res.status(200).json({ saved });
  } catch (error) {
    console.error("Guest SMS consent failed:", error);
    return res.status(500).json({ error: "Could not save text preference." });
  }
}
