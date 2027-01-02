import type { NextApiRequest, NextApiResponse } from "next";
import { getUncachableSendGridClient } from "@/utils/email/sendgrid-client";
import { applyRateLimit } from "@/utils/rate-limit";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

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

  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeSubject = escapeHtml(subject || "General Inquiry");
  const safeMessage = escapeHtml(message);

  try {
    const { client, fromEmail } = await getUncachableSendGridClient();

    await client.send({
      to: "freemilk@self-sown.com",
      from: fromEmail,
      replyTo: email,
      subject: `[Contact Form] ${subject || "General Inquiry"} - from ${name}`,
      html: [
        '<div style="font-family: sans-serif; max-width: 600px;">',
        '<h2 style="border-bottom: 2px solid #000; padding-bottom: 8px;">New Contact Form Submission</h2>',
        // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format -- Contact form fields are HTML-escaped before they are interpolated.
        `<p><strong>Name:</strong> ${safeName}</p>`,
        // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format -- Contact form fields are HTML-escaped before they are interpolated.
        `<p><strong>Email:</strong> <a href="mailto:${safeEmail}">${safeEmail}</a></p>`,
        // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format -- Contact form fields are HTML-escaped before they are interpolated.
        `<p><strong>Subject:</strong> ${safeSubject}</p>`,
        '<hr style="border: 1px solid #eee;" />',
        "<p><strong>Message:</strong></p>",
        // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format -- Contact form fields are HTML-escaped before they are interpolated.
        `<p style="white-space: pre-wrap;">${safeMessage}</p>`,
        "</div>",
      ].join(""),
    });

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Contact form email error:", error);
    return res
      .status(500)
      .json({ error: "Failed to send message. Please try again." });
  }
}
