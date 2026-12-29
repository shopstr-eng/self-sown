import { createHmac, timingSafeEqual } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { normalizeUsPhone } from "@self-sown/domain";
import { applyRateLimit } from "@/utils/rate-limit";
import { recordCarrierSmsKeyword } from "@/utils/sms/sms-service";

const RATE_LIMIT = { limit: 60, windowMs: 60 * 1000 };
const HELP_REPLY =
  "Self-sown: order and account texts. Help: support@self-sown.com. Reply STOP to opt out.";

function webhookUrl(req: NextApiRequest): string {
  if (process.env.TWILIO_WEBHOOK_URL) return process.env.TWILIO_WEBHOOK_URL;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || "https";
  return `${proto}://${host}${req.url?.split("?")[0] ?? "/api/sms/inbound"}`;
}

function validTwilioSignature(
  token: string,
  signature: string,
  url: string,
  params: Record<string, string>
): boolean {
  const payload =
    url +
    Object.keys(params)
      .sort()
      .map((key) => key + params[key])
      .join("");
  const expected = createHmac("sha1", token).update(payload).digest("base64");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function formParams(body: unknown): Record<string, string> {
  if (!body || typeof body !== "object") return {};
  return Object.fromEntries(
    Object.entries(body as Record<string, unknown>).map(([key, value]) => [
      key,
      typeof value === "string" ? value : "",
    ])
  );
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const token = process.env.TWILIO_AUTH_TOKEN;
  const signature = req.headers["x-twilio-signature"];
  const params = formParams(req.body);
  const signed =
    Boolean(token) &&
    typeof signature === "string" &&
    validTwilioSignature(token!, signature, webhookUrl(req), params);
  if (!signed) {
    if (!(await applyRateLimit(req, res, "sms-inbound", RATE_LIMIT))) return;
    return res.status(403).json({ error: "Invalid Twilio signature." });
  }

  const phone = normalizeUsPhone(params.From);
  if (!phone) return res.status(200).send("<Response></Response>");

  try {
    const action = await recordCarrierSmsKeyword(
      phone,
      params.Body ?? "",
      params.OptOutType
    );
    res.setHeader("Content-Type", "text/xml");
    // Advanced Opt-Out already replied when OptOutType is present.
    if (action === "help" && !params.OptOutType) {
      return res
        .status(200)
        .send(`<Response><Message>${HELP_REPLY}</Message></Response>`);
    }
    return res.status(200).send("<Response></Response>");
  } catch (error) {
    console.error("Inbound SMS handling failed:", error);
    return res.status(500).json({ error: "Inbound SMS handling failed." });
  }
}
