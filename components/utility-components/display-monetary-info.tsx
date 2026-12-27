import { ShippingOptionsType } from "@/utils/STATIC-VARIABLES";

type ProductMonetaryInfo = {
  shippingType?: ShippingOptionsType;
  shippingCost?: number;
  shippingCurrency?: string;
  price: number;
  currency: string;
};

export default function CompactPriceDisplay({
  monetaryInfo,
}: {
  monetaryInfo: ProductMonetaryInfo;
}) {
  const { shippingType, price, currency } = monetaryInfo;

  const getShippingLabel = () => {
    if (shippingType === "Added Cost") return "+ shipping";
    else if (shippingType === "Free") return "Free Ship";
    else if (shippingType === "Pickup") return "Pickup Only";
    else if (shippingType == "Free/Pickup") return "Free/Pickup";
    else if (shippingType == "Added Cost/Pickup") return "+ shipping";
    else return "";
  };

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <div className="shadow-neo inline-flex items-center rounded-md border-2 border-black bg-black px-2 py-1">
        <span className="text-xs font-bold whitespace-nowrap text-white">
          {formatWithCommas(Number(price), currency)}
        </span>
      </div>
      {monetaryInfo.shippingType && (
        <div className="w-full max-w-[120px] text-left text-xs font-semibold text-black">
          <span className="block truncate px-1">{getShippingLabel()}</span>
        </div>
      )}
    </div>
  );
}

export function DisplayCheckoutCost({
  monetaryInfo,
  satsEstimate,
}: {
  monetaryInfo: ProductMonetaryInfo;
  satsEstimate?: number | null;
}) {
  const { shippingType, price, currency } = monetaryInfo;

  const formattedPrice = formatWithCommas(price, currency);
  const isSats =
    currency.toLowerCase() === "sats" || currency.toLowerCase() === "sat";

  return (
    <div className="shadow-neo rounded-md border-2 border-black bg-white p-4">
      <p className="text-2xl font-bold text-black">{formattedPrice}</p>
      {!isSats && satsEstimate != null && (
        <p className="mt-1 text-sm text-gray-500">
          ≈ {formatWithCommas(satsEstimate, "sats")}
        </p>
      )}
      {shippingType && (
        <p className="mt-1 text-sm font-semibold text-blue-600">
          Shipping: {shippingType}
        </p>
      )}
    </div>
  );
}

export const calculateTotalCost = (
  productMonetaryInfo: ProductMonetaryInfo
) => {
  const { price, shippingCost, shippingCurrency, currency } =
    productMonetaryInfo;
  let total = price;
  // Only add shipping if its currency matches the product currency. Adding a
  // sats-denominated shipping cost to a USD price (or vice versa) produces
  // wildly inflated totals (e.g. $30 + 38000 sats rendered as $38,030). When
  // the currencies don't match, fall back to treating shipping as 0 here so
  // downstream display code doesn't render the bogus total. The cart handles
  // cross-currency shipping conversion separately.
  if (shippingCost) {
    const productCur = (currency || "").toLowerCase();
    const shipCur = (shippingCurrency || productCur).toLowerCase();
    if (!shipCur || shipCur === productCur) {
      total += shippingCost;
    } else if (
      // Treat "sats"/"sat"/"satoshi" as equivalent so legacy data doesn't
      // get silently dropped just because of a label variant.
      (["sats", "sat", "satoshi"].includes(productCur) &&
        ["sats", "sat", "satoshi"].includes(shipCur)) ||
      productCur === shipCur
    ) {
      total += shippingCost;
    }
  }
  return total;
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

// One price format app-wide: "$1,250.00" for fiat, "1,250 sats" for bitcoin.
export function formatWithCommas(amount: number, currency: string) {
  const cur = (currency || "").toLowerCase();
  const isSats = SATS_CURRENCIES.has(cur);
  const isBtc = cur === "btc";
  const isZeroDecimal = ZERO_DECIMAL_FIAT.has(cur);
  const digits = isSats || isZeroDecimal ? 0 : isBtc ? 8 : 2;
  // Round prices up to the currency's smallest unit, ignoring float noise
  // (1.1 * 100 is 110.00000000000001, which must not become $1.11).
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
