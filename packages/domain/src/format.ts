// Shared date and price display for web and mobile.
// Dates: "Jan 4, 2027" and "Jan 4, 2027, 3:15 PM".
// Prices: "$1,250.00" for fiat, "1,250 sats" for bitcoin.

const DATE: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
};

const SATS_CURRENCIES = new Set(["sats", "sat", "satoshi"]);
const ZERO_DECIMAL_FIAT = new Set([
  "bif",
  "clp",
  "djf",
  "gnf",
  "jpy",
  "kmf",
  "krw",
  "mga",
  "pyg",
  "rwf",
  "ugx",
  "vnd",
  "vuv",
  "xaf",
  "xof",
  "xpf",
]);

export function formatDate(value: number | string | Date): string {
  return new Date(value).toLocaleDateString("en-US", DATE);
}

export function formatDateTime(value: number | string | Date): string {
  return new Date(value).toLocaleString("en-US", {
    ...DATE,
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatPrice(amount: number, currency: string): string {
  const cur = (currency || "").toLowerCase();
  const isSats = SATS_CURRENCIES.has(cur);
  const isBtc = cur === "btc";
  const isZeroDecimal = ZERO_DECIMAL_FIAT.has(cur);
  const digits = isSats || isZeroDecimal ? 0 : isBtc ? 8 : 2;
  const scale = 10 ** digits;
  const value = amount
    ? Math.ceil(Number((amount * scale).toFixed(6))) / scale
    : 0;

  if (!isSats && !isBtc && /^[a-z]{3}$/.test(cur)) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: cur.toUpperCase(),
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }

  const number = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: digits,
  }).format(value);
  const unit = isSats ? "sats" : currency;
  return `${number} ${unit}`;
}
