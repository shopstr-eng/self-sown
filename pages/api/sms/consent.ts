import type { NextApiRequest, NextApiResponse } from "next";
import { SMS_CONSENT, normalizeUsPhone } from "@self-sown/domain";
import { verifyNip98Request } from "@/utils/nostr/nip98-auth";
import { applyRateLimit } from "@/utils/rate-limit";
import { getUserSmsConsent, saveUserSmsConsent } from "@/utils/sms/sms-service";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await applyRateLimit(req, res, "sms-consent", RATE_LIMIT))) return;

  const auth = await verifyNip98Request(
    req,
    req.method,
    req.method === "POST" ? req.body : undefined
  );
  if (!auth.ok) return res.status(401).json({ error: auth.error });

  try {
    if (req.method === "GET") {
      return res.status(200).json(await getUserSmsConsent(auth.pubkey));
    }

    const optedIn = req.body?.optedIn === true;
    const source =
      typeof req.body?.source === "string" ? req.body.source.slice(0, 200) : "";
    const phone =
      typeof req.body?.phone === "string"
        ? normalizeUsPhone(req.body.phone)
        : null;
    if (optedIn && !phone) {
      return res.status(400).json({ error: "Enter a US phone number." });
    }
    await saveUserSmsConsent(auth.pubkey, {
      optedIn,
      phone,
      source: source || "/settings/user-profile",
      consentText: SMS_CONSENT,
    });
    return res.status(200).json(await getUserSmsConsent(auth.pubkey));
  } catch (error) {
    console.error("SMS consent update failed:", error);
    return res.status(500).json({ error: "SMS consent update failed." });
  }
}
