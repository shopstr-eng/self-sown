// SMS consent wording shared by the web app, the mobile app and the server,
// which stores the exact text a person agreed to.

export const SELLER_SMS_CONSENT =
  "I agree to get new order texts from Self-sown at this number. Message and data rates may apply. Message frequency varies. Reply STOP to opt out or HELP for help.";

export const BUYER_SMS_CONSENT =
  "Text me updates about this order from Self-sown. Message and data rates may apply. Message frequency varies. Reply STOP to opt out or HELP for help.";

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
