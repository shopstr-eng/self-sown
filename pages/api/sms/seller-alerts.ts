import type { NextApiRequest, NextApiResponse } from "next";
import { SMS_CONSENT, normalizeUsPhone } from "@self-sown/domain";
import { verifyNip98Request } from "@/utils/nostr/nip98-auth";
import { applyRateLimit } from "@/utils/rate-limit";
import {
  confirmSellerVerification,
  disableSellerAlerts,
  getSellerAlerts,
  getUserSmsConsent,
  savePendingSellerConsent,
  saveUserSmsConsent,
  smsAlertsEnabled,
  startSellerVerification,
} from "@/utils/sms/sms-service";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };
// Code texts cost money and can be abused, so they get a much tighter budget.
const CODE_LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 };

async function sellerAlertPayload(pubkey: string) {
  const [alerts, consent] = await Promise.all([
    getSellerAlerts(pubkey),
    getUserSmsConsent(pubkey),
  ]);
  return {
    available: true,
    sending: smsAlertsEnabled(),
    ...alerts,
    optedIn: consent.optedIn,
    consentPhone: consent.phone,
  };
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  // GET stays unauthenticated so older clients can still ask about sending.
  if (req.method === "GET") {
    return res.status(200).json({
      available: smsAlertsEnabled(),
      sending: smsAlertsEnabled(),
    });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await applyRateLimit(req, res, "sms-seller-alerts", RATE_LIMIT)))
    return;

  const auth = await verifyNip98Request(req, "POST", req.body);
  if (!auth.ok) return res.status(401).json({ error: auth.error });
  const { action, phone, code, consent, source } = req.body ?? {};
  const recordedSource =
    typeof source === "string" ? source.slice(0, 200) : "/settings/stall";

  try {
    if (action === "disable") {
      await disableSellerAlerts(auth.pubkey);
    } else if (action === "save") {
      const optedIn = consent === true || consent === "true";
      const number = optedIn ? normalizeUsPhone(phone) : null;
      if (optedIn && !number) {
        return res.status(400).json({ error: "Enter a US phone number." });
      }
      if (optedIn && number) {
        await savePendingSellerConsent(auth.pubkey, number, recordedSource);
      } else {
        await saveUserSmsConsent(auth.pubkey, {
          optedIn: false,
          phone: typeof phone === "string" ? normalizeUsPhone(phone) : null,
          source: recordedSource,
          consentText: SMS_CONSENT,
        });
      }
    } else if (action === "start") {
      if (!smsAlertsEnabled()) {
        return res.status(200).json(await sellerAlertPayload(auth.pubkey));
      }
      const number = normalizeUsPhone(phone);
      if (!number) {
        return res.status(400).json({ error: "Enter a US phone number." });
      }
      if (!(await applyRateLimit(req, res, "sms-code:ip", CODE_LIMIT))) return;
      if (
        !(await applyRateLimit(
          req,
          res,
          "sms-code:pubkey",
          CODE_LIMIT,
          auth.pubkey
        ))
      )
        return;
      if (!(await startSellerVerification(auth.pubkey, number))) {
        return res
          .status(502)
          .json({ error: "The code could not be sent. Try again later." });
      }
    } else if (action === "verify") {
      if (
        typeof code !== "string" ||
        !(await confirmSellerVerification(
          auth.pubkey,
          code.trim(),
          recordedSource
        ))
      ) {
        return res
          .status(400)
          .json({ error: "That code is wrong or has expired." });
      }
    } else if (action !== "status") {
      return res.status(400).json({ error: "Unknown action" });
    }
    return res.status(200).json(await sellerAlertPayload(auth.pubkey));
  } catch (error) {
    console.error("Text alert settings failed:", error);
    return res.status(500).json({ error: "Text alert settings failed." });
  }
}
