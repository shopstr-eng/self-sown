// SMS consent wording shared by the web app, the mobile app and the server,
// which stores the exact text a person agreed to.

export const SMS_CONSENT_LEAD =
  "Yes, text me order and account updates from Self-sown, such as new order alerts, order confirmations, pickup or delivery notices, and security alerts. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. See our";

export const SMS_CONSENT = `${SMS_CONSENT_LEAD} Terms and Privacy Policy.`;

export const CALENDAR_SMS_CONSENT_LEAD =
  "Yes, text me booking verification codes and reminders from Self-sown. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. See our";

export const CALENDAR_SMS_CONSENT = `${CALENDAR_SMS_CONSENT_LEAD} Terms and Privacy Policy.`;

export const SELLER_SMS_CONSENT = SMS_CONSENT;

export const BUYER_SMS_CONSENT = SMS_CONSENT;

// Caribbean and premium-rate codes that share the +1 prefix.
const BLOCKED_AREA_CODES = new Set(
  "242 246 264 268 284 345 441 473 649 658 664 721 758 767 784 809 829 849 868 869 876 900".split(
    " "
  )
);

/** Returns the number as +1XXXXXXXXXX, or null if it isn't a usable US number. */
export function normalizeUsPhone(input: unknown): string | null {
  if (typeof input !== "string" || !/^\+?[\d\s().-]{10,20}$/.test(input.trim()))
    return null;
  let digits = input.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return BLOCKED_AREA_CODES.has(digits.slice(0, 3)) ? null : `+1${digits}`;
}
