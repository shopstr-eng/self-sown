import type { NextApiRequest, NextApiResponse } from "next";
import { getUncachableSendGridClient } from "@/utils/email/sendgrid-client";
import { applyRateLimit } from "@/utils/rate-limit";

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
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

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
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
