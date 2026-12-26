import type { NextApiRequest, NextApiResponse } from "next";
import { normalizeUsPhone } from "@self-sown/domain";
import { verifyNip98Request } from "@/utils/nostr/nip98-auth";
import { applyRateLimit } from "@/utils/rate-limit";
import {
  confirmSellerVerification,
  disableSellerAlerts,
  getSellerAlerts,
  smsAlertsEnabled,
  startSellerVerification,
} from "@/utils/sms/sms-service";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };
// Code texts cost money and can be abused, so they get a much tighter budget.
const CODE_LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  // GET says only whether texting is switched on, so forms can hide it.
  if (req.method === "GET") {
    return res.status(200).json({ available: smsAlertsEnabled() });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await applyRateLimit(req, res, "sms-seller-alerts", RATE_LIMIT)))
    return;

  const auth = await verifyNip98Request(req, "POST", req.body);
  if (!auth.ok) return res.status(401).json({ error: auth.error });
  const { action, phone, code } = req.body ?? {};

  try {
    if (action === "disable") {
      await disableSellerAlerts(auth.pubkey);
    } else if (!smsAlertsEnabled()) {
      return res.status(200).json({ available: false });
    } else if (action === "start") {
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
        !(await confirmSellerVerification(auth.pubkey, code.trim()))
      ) {
        return res
          .status(400)
          .json({ error: "That code is wrong or has expired." });
      }
    } else if (action !== "status") {
      return res.status(400).json({ error: "Unknown action" });
    }
    return res.status(200).json({
      available: smsAlertsEnabled(),
      ...(await getSellerAlerts(auth.pubkey)),
    });
  } catch (error) {
    console.error("Text alert settings failed:", error);
    return res.status(500).json({ error: "Text alert settings failed." });
  }
}
