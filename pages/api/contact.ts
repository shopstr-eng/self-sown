import type { NextApiRequest, NextApiResponse } from "next";
import { getUncachableSendGridClient } from "@/utils/email/sendgrid-client";
import { applyRateLimit } from "@/utils/rate-limit";

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isContactEmail(value: string): boolean {
  if (value.length === 0 || value.length > 254) return false;
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@") || at === value.length - 1) {
    return false;
  }
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || domain.startsWith(".") || domain.endsWith(".")) {
    return false;
  }
  if (!domain.includes(".")) return false;
  for (const char of value) {
    if (char <= " " || char === "\u007f") return false;
  }
  return true;
}

const RATE_LIMIT = { limit: 5, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!(await applyRateLimit(req, res, "contact", RATE_LIMIT))) return;

  const name = asText(req.body?.name).trim();
  const email = asText(req.body?.email).trim();
  const subject = asText(req.body?.subject).trim();
  const message = asText(req.body?.message);

  if (!name || !email || !message) {
    return res
      .status(400)
      .json({ error: "Name, email, and message are required" });
  }

  if (!isContactEmail(email)) {
    return res.status(400).json({ error: "Invalid email address" });
  }

  try {
    const { client, fromEmail } = await getUncachableSendGridClient();

    await client.send({
      to: "freemilk@self-sown.com",
      from: fromEmail,
      replyTo: email,
      subject: `[Contact Form] ${subject || "General Inquiry"} - from ${name}`,
      text: [
        "New Contact Form Submission",
        "Name: " + name,
        "Email: " + email,
        "Subject: " + (subject || "General Inquiry"),
        "",
        message,
      ].join("\n"),
    });

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Contact form email error:", error);
    return res
      .status(500)
      .json({ error: "Failed to send message. Please try again." });
  }
}
