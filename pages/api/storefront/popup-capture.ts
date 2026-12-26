import { isPubkeyProEntitled } from "@/utils/pro/membership";
import { randomInt } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { parseSellerShopProfileEvent } from "@self-sown/domain";
import {
  fetchShopProfileByPubkeyFromDb,
  savePopupEmailCapture,
  addDiscountCode,
  getPopupEmailCapture,
  getPopupEmailCaptureByPhone,
} from "@/utils/db/db-service";
import { sendEmail } from "@/utils/email/email-service";
import { popupDiscountEmail } from "@/utils/email/email-templates";
import { applyRateLimit } from "@/utils/rate-limit";

const RATE_LIMIT = { limit: 10, windowMs: 60 * 1000 };
const MAX_EMAIL = 254;
const MAX_PHONE = 50;
const PUBKEY_RE = /^[0-9a-f]{64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_SHIP_TYPES = ["none", "free", "percent", "fixed"] as const;
type AllowedShipType = (typeof ALLOWED_SHIP_TYPES)[number];

function generateDiscountCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "WELCOME";
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(randomInt(0, chars.length));
  }
  return code;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!(await applyRateLimit(req, res, "storefront-popup-capture", RATE_LIMIT)))
    return;

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const { sellerPubkey } = body;
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";

  if (typeof sellerPubkey !== "string" || !PUBKEY_RE.test(sellerPubkey)) {
    return res.status(400).json({ error: "Invalid seller" });
  }
  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: "Invalid email address" });
  }
  if (email.length > MAX_EMAIL || phone.length > MAX_PHONE) {
    return res.status(400).json({ error: "One or more fields are too long" });
  }

  try {
    // Load the seller's authoritative kind-30019 profile from Postgres and
    // derive all welcome-offer terms server-side. Never trust client-supplied
    // discountPercentage, shippingDiscountType, shippingDiscountValue, or
    // shopName — otherwise any caller could mint arbitrary 100%-off codes for
    // sellers who disabled the popup or offered a smaller discount.
    const profileEvent = await fetchShopProfileByPubkeyFromDb(sellerPubkey);
    const profile = profileEvent
      ? parseSellerShopProfileEvent(profileEvent)
      : null;
    const popup = profile?.content?.storefront?.emailPopup;

    if (!popup?.enabled) {
      return res
        .status(403)
        .json({ error: "This seller does not have an active welcome offer" });
    }

    // The welcome popup and its discount code are paid features.
    if (!(await isPubkeyProEntitled(sellerPubkey))) {
      return res
        .status(403)
        .json({ error: "This seller does not have an active welcome offer" });
    }

    if (popup.requirePhone && !phone) {
      return res.status(400).json({ error: "Phone number is required" });
    }

    const pct = Number(popup.discountPercentage) || 0;
    const rawShipType = popup.shippingDiscountType;
    if (
      rawShipType !== undefined &&
      !ALLOWED_SHIP_TYPES.includes(rawShipType as AllowedShipType)
    ) {
      return res
        .status(403)
        .json({ error: "This seller does not have a valid welcome offer" });
    }
    const shipType: AllowedShipType = rawShipType ?? "none";
    const shipVal = Number(popup.shippingDiscountValue) || 0;

    if (
      !Number.isFinite(pct) ||
      pct < 0 ||
      pct > 100 ||
      (shipType === "percent" &&
        (!Number.isFinite(shipVal) || shipVal <= 0 || shipVal > 100)) ||
      (shipType === "fixed" && (!Number.isFinite(shipVal) || shipVal <= 0)) ||
      (pct <= 0 && shipType === "none")
    ) {
      return res
        .status(403)
        .json({ error: "This seller does not have a valid welcome offer" });
    }

    // Reject duplicate submissions instead of silently re-issuing the existing
    // welcome code. The popup is meant for FIRST-TIME contact capture only;
    // returning the same code to a repeat submission both undermines the
    // "welcome" framing and lets one buyer farm the same incentive across
    // sessions. We check email AND phone (when provided) so a buyer can't
    // dodge by re-entering with a different email but the same phone.
    const existingByEmail = await getPopupEmailCapture(sellerPubkey, email);
    const existingByPhone = phone
      ? await getPopupEmailCaptureByPhone(sellerPubkey, phone)
      : null;
    if (existingByEmail || existingByPhone) {
      return res.status(409).json({
        error:
          "This contact info has already been used to claim a welcome offer. Please sign in or create an account to continue.",
        alreadyCaptured: true,
      });
    }

    const discountCode = generateDiscountCode();
    const resolvedShipVal = shipType === "free" ? 0 : shipVal;

    const expiration = Math.floor(Date.now() / 1000) + 90 * 24 * 60 * 60;
    await addDiscountCode(
      discountCode,
      sellerPubkey,
      pct,
      expiration,
      1,
      shipType,
      resolvedShipVal
    );

    await savePopupEmailCapture(
      sellerPubkey,
      email,
      phone || null,
      discountCode,
      pct
    );

    const shopName =
      typeof profile?.content?.name === "string" && profile.content.name.trim()
        ? profile.content.name.trim()
        : "our store";

    try {
      // The welcome offer is sent from the platform's global verified sender,
      // NOT the seller's custom domain. This endpoint is public and buyer-driven
      // (no seller proof) with a caller-supplied recipient, so sending from a
      // seller's DKIM-authenticated domain here would let anyone emit spoofed
      // mail from that domain to arbitrary addresses.
      const { subject, html } = popupDiscountEmail({
        discountCode,
        discountPercentage: pct,
        shopName,
        shippingDiscountType: shipType,
        shippingDiscountValue: resolvedShipVal,
      });
      await sendEmail(email, subject, html);
    } catch (emailErr) {
      console.error("Failed to send popup discount email:", emailErr);
    }

    return res.status(200).json({
      discountCode,
      discountPercentage: pct,
      alreadyCaptured: false,
    });
  } catch (error) {
    console.error("Popup capture error:", error);
    return res.status(500).json({ error: "Failed to process" });
  }
}
