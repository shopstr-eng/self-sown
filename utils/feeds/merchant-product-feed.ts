import { createHash } from "crypto";
import { merchantVariantListingUrl } from "@/utils/listing-variant-query";
import { SITE_URL } from "@/utils/site-url";
import { isBitcoinCurrency, SATS_PER_BTC, toUcpMoney } from "@/utils/ucp/money";
import {
  UCP_VENDOR_NAMESPACE,
  type UcpProduct,
  type UcpVariant,
} from "@/utils/ucp/types";

export const MERCHANT_FEED_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

export const MERCHANT_TITLE_MAX = 150;
export const MERCHANT_DESCRIPTION_MAX = 5000;
export const MERCHANT_ID_MAX = 100;
export const MERCHANT_BRAND_MAX = 100;

export type MerchantAvailability =
  | "in stock"
  | "available for order"
  | "preorder"
  | "out of stock"
  | "discontinued";

export interface MerchantFeedItem {
  id: string;
  title: string;
  description: string;
  availability: MerchantAvailability;
  condition: "new";
  price: string;
  link: string;
  image_link: string;
  brand: string;
  additional_image_link?: string[];
  product_type?: string;
  google_product_category?: string;
  item_group_id?: string;
  inventory?: number;
}

export interface MerchantFeedSkipCounts {
  noImage: number;
  unpriceable: number;
  bitcoinUnconverted: number;
}

export interface MerchantFeedBuildResult {
  items: MerchantFeedItem[];
  skipped: MerchantFeedSkipCounts;
}

interface VendorExt {
  nativeCurrency?: string;
  nativePrice?: number;
  status?: string;
}

const PLACEHOLDER_IMAGES = new Set([
  "/self-sown-black.png",
  "/no-image-placeholder.png",
]);

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function truncateField(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max);
}

/** Plain text for Merchant/X: strip HTML + markdown, collapse whitespace. */
export function toMerchantPlainText(raw: string): string {
  return (raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function mapMerchantAvailability(opts: {
  availability?: string | null;
  status?: string | null;
  quantity?: number | null;
  variantAvailable?: boolean;
}): MerchantAvailability {
  const status = (opts.status || "").trim().toLowerCase();
  if (status === "discontinued") return "discontinued";
  if (
    status === "preorder" ||
    status === "pre-order" ||
    opts.availability === "preorder"
  ) {
    return "preorder";
  }
  if (
    status === "available for order" ||
    status === "available_for_order" ||
    status === "available-for-order"
  ) {
    return "available for order";
  }
  if (opts.variantAvailable === false) return "out of stock";
  if (opts.availability === "out_of_stock" || status === "sold") {
    return "out of stock";
  }
  if (
    opts.quantity !== undefined &&
    opts.quantity !== null &&
    Number.isFinite(opts.quantity) &&
    opts.quantity <= 0
  ) {
    return "out of stock";
  }
  return "in stock";
}

export function formatMerchantPrice(
  amount: number,
  currency: string,
  usdPerSat?: number | null
): string | null {
  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return null;

  if (isBitcoinCurrency(currency) || currency.trim().toUpperCase() === "XBT") {
    if (usdPerSat == null || !Number.isFinite(usdPerSat) || usdPerSat <= 0) {
      return null;
    }
    const sats =
      currency.trim().toLowerCase() === "btc"
        ? Math.round(raw * SATS_PER_BTC)
        : Math.round(raw);
    const usd = sats * usdPerSat;
    if (!Number.isFinite(usd) || usd <= 0) return null;
    return `${usd.toFixed(2)} USD`;
  }

  const code = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  const money = toUcpMoney(raw, code);
  if (money.amount <= 0) return null;
  return `${money.display} ${money.currency}`;
}

export function merchantItemId(listingId: string, variantId?: string): string {
  const base = (listingId || "").trim();
  if (!variantId) return truncateField(base, MERCHANT_ID_MAX);
  const raw = `${base}:${variantId}`;
  if (raw.length <= MERCHANT_ID_MAX) return raw;
  const digest = createHash("sha256").update(raw).digest("hex").slice(0, 16);
  return truncateField(`${base}:${digest}`, MERCHANT_ID_MAX);
}

function vendorExt(product: UcpProduct): VendorExt {
  const block = product.ext?.[UCP_VENDOR_NAMESPACE];
  return block && typeof block === "object" ? (block as VendorExt) : {};
}

function isPlaceholderImage(url: string, platformUrl: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url, platformUrl);
    return PLACEHOLDER_IMAGES.has(parsed.pathname);
  } catch {
    return PLACEHOLDER_IMAGES.has(url);
  }
}

function realImages(product: UcpProduct, platformUrl: string): string[] {
  return (product.images || []).filter(
    (url) => url && !isPlaceholderImage(url, platformUrl)
  );
}

function nativePrice(product: UcpProduct): {
  amount: number;
  currency: string;
} {
  const ext = vendorExt(product);
  const currency = (ext.nativeCurrency || product.price.currency || "").trim();
  if (typeof ext.nativePrice === "number" && Number.isFinite(ext.nativePrice)) {
    return { amount: ext.nativePrice, currency };
  }
  if (product.price.currency === "XBT") {
    return { amount: product.price.amount, currency: currency || "sats" };
  }
  const major =
    product.price.exponent > 0
      ? product.price.amount / 10 ** product.price.exponent
      : product.price.amount;
  return { amount: major, currency: currency || product.price.currency };
}

function variantNativePrice(
  product: UcpProduct,
  variantAmount: number,
  variantCurrency: string,
  variantExponent: number
): { amount: number; currency: string } {
  const native = nativePrice(product);
  if (isBitcoinCurrency(native.currency) || variantCurrency === "XBT") {
    return { amount: variantAmount, currency: native.currency || "sats" };
  }
  const major =
    variantExponent > 0 ? variantAmount / 10 ** variantExponent : variantAmount;
  return { amount: major, currency: native.currency || variantCurrency };
}

function brandFor(product: UcpProduct, brands: Map<string, string>): string {
  const named =
    brands.get(product.seller.pubkey)?.trim() ||
    product.seller.name?.trim() ||
    "Self-sown";
  return truncateField(named, MERCHANT_BRAND_MAX);
}

const PLATFORM_PRODUCT_TYPE_TAGS = new Set([
  "shopstr",
  "milkmarket",
  "milk-market",
  "milk market",
  "freemilk",
  "self-sown",
  "selfsown",
  "self sown",
  "savebeef",
]);

export function merchantProductType(
  categories: string[] | undefined
): string | undefined {
  const seen = new Set<string>();
  const levels: string[] = [];
  for (const raw of categories || []) {
    const trimmed = (raw || "").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (PLATFORM_PRODUCT_TYPE_TAGS.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    levels.push(trimmed);
  }
  return levels.length > 0 ? levels.join(" > ") : undefined;
}

const LIVE_ANIMAL_FOOD_WORDS =
  /\b(eggs?|milk|cheese|meat|butter|yogurt|ghee|cream)\b/i;
const LIVE_ANIMAL_TITLE =
  /\b(does|bucks|hens?|roosters?|ducks?|chicks?|chickens?|livestock|live animals?)\b/i;

export function isLiveAnimalListing(product: {
  title?: string;
  categories?: string[];
}): boolean {
  const title = product.title || "";
  if (LIVE_ANIMAL_FOOD_WORDS.test(title)) return false;
  if (!LIVE_ANIMAL_TITLE.test(title)) return false;
  const cats = (product.categories || []).map((c) => c.trim().toLowerCase());
  return (
    cats.includes("pets") ||
    cats.includes("livestock") ||
    cats.includes("animals") ||
    cats.length === 0
  );
}

function listingLink(product: UcpProduct, platformUrl: string): string {
  return product.url.startsWith("http")
    ? product.url
    : `${platformUrl}${product.url.startsWith("/") ? "" : "/"}${product.url}`;
}

function variantLink(baseLink: string, variant: UcpVariant): string {
  return merchantVariantListingUrl(baseLink, variant.id);
}

export function mapUcpProductToMerchantItems(
  product: UcpProduct,
  opts: {
    brands?: Map<string, string>;
    usdPerSat?: number | null;
    platformUrl?: string;
  } = {}
): { items: MerchantFeedItem[]; skip?: keyof MerchantFeedSkipCounts } {
  const platformUrl = (opts.platformUrl || SITE_URL).replace(/\/$/, "");
  const images = realImages(product, platformUrl);
  if (images.length === 0) return { items: [], skip: "noImage" };

  const native = nativePrice(product);
  const bitcoin =
    isBitcoinCurrency(native.currency) || product.price.currency === "XBT";
  const basePrice = formatMerchantPrice(
    native.amount,
    native.currency,
    opts.usdPerSat
  );
  if (!basePrice) {
    return {
      items: [],
      skip: bitcoin ? "bitcoinUnconverted" : "unpriceable",
    };
  }

  const ext = vendorExt(product);
  const titleBase = truncateField(
    (product.title || "Untitled listing").trim() || "Untitled listing",
    MERCHANT_TITLE_MAX
  );
  const description = truncateField(
    toMerchantPlainText(product.description || product.title || titleBase) ||
      titleBase,
    MERCHANT_DESCRIPTION_MAX
  );
  const brand = brandFor(product, opts.brands || new Map());
  const extraImages = images.slice(1, 11);
  const type = merchantProductType(product.categories);
  const googleCategory = isLiveAnimalListing(product)
    ? undefined
    : product.taxonomy?.google;
  const quantity = product.inventory?.quantity ?? null;
  const baseLink = listingLink(product, platformUrl);

  const shared = {
    description,
    condition: "new" as const,
    link: baseLink,
    image_link: images[0]!,
    brand,
    ...(extraImages.length > 0 ? { additional_image_link: extraImages } : {}),
    ...(type ? { product_type: type } : {}),
    ...(googleCategory ? { google_product_category: googleCategory } : {}),
  };

  const variants = product.variants || [];
  if (variants.length === 0) {
    const availability = mapMerchantAvailability({
      availability: product.availability,
      status: ext.status,
      quantity,
    });
    const item: MerchantFeedItem = {
      id: merchantItemId(product.id),
      title: titleBase,
      availability,
      price: basePrice,
      ...shared,
    };
    if (
      product.inventory?.tracked &&
      quantity !== null &&
      Number.isFinite(quantity)
    ) {
      item.inventory = Math.max(0, Math.floor(quantity));
    }
    return { items: [item] };
  }

  const items: MerchantFeedItem[] = [];
  for (const variant of variants) {
    const priced = variantNativePrice(
      product,
      variant.price.amount,
      variant.price.currency,
      variant.price.exponent
    );
    const price = formatMerchantPrice(
      priced.amount,
      priced.currency,
      opts.usdPerSat
    );
    if (!price) continue;
    const variantTitle = truncateField(
      `${product.title || titleBase} - ${variant.title}`.trim(),
      MERCHANT_TITLE_MAX
    );
    items.push({
      id: merchantItemId(product.id, variant.id),
      title: variantTitle,
      availability: mapMerchantAvailability({
        availability: product.availability,
        status: ext.status,
        quantity,
        variantAvailable: variant.available,
      }),
      price,
      item_group_id: truncateField(product.id, MERCHANT_ID_MAX),
      ...shared,
      link: variantLink(baseLink, variant),
    });
  }

  if (items.length === 0) {
    return {
      items: [],
      skip: bitcoin ? "bitcoinUnconverted" : "unpriceable",
    };
  }
  return { items };
}

export function buildMerchantFeedItems(
  products: UcpProduct[],
  opts: {
    brands?: Map<string, string>;
    usdPerSat?: number | null;
    platformUrl?: string;
  } = {}
): MerchantFeedBuildResult {
  const skipped: MerchantFeedSkipCounts = {
    noImage: 0,
    unpriceable: 0,
    bitcoinUnconverted: 0,
  };
  const items: MerchantFeedItem[] = [];
  const seen = new Set<string>();

  for (const product of products) {
    const mapped = mapUcpProductToMerchantItems(product, opts);
    if (mapped.skip) skipped[mapped.skip] += 1;
    for (const item of mapped.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }

  return { items, skipped };
}

export function renderMerchantFeedXml(
  items: MerchantFeedItem[],
  opts: { platformUrl?: string } = {}
): string {
  const platformUrl = (opts.platformUrl || SITE_URL).replace(/\/$/, "");
  const body = items
    .map((item) => {
      const extras = (item.additional_image_link || [])
        .map(
          (url) =>
            `      <g:additional_image_link>${escapeXml(url)}</g:additional_image_link>`
        )
        .join("\n");
      return `    <item>
      <g:id>${escapeXml(item.id)}</g:id>
      <title>${escapeXml(item.title)}</title>
      <g:title>${escapeXml(item.title)}</g:title>
      <description>${escapeXml(item.description)}</description>
      <g:description>${escapeXml(item.description)}</g:description>
      <link>${escapeXml(item.link)}</link>
      <g:link>${escapeXml(item.link)}</g:link>
      <g:image_link>${escapeXml(item.image_link)}</g:image_link>
      <g:availability>${escapeXml(item.availability)}</g:availability>
      <g:condition>${escapeXml(item.condition)}</g:condition>
      <g:price>${escapeXml(item.price)}</g:price>
      <g:brand>${escapeXml(item.brand)}</g:brand>${
        extras ? `\n${extras}` : ""
      }${
        item.product_type
          ? `\n      <g:product_type>${escapeXml(item.product_type)}</g:product_type>`
          : ""
      }${
        item.google_product_category
          ? `\n      <g:google_product_category>${escapeXml(item.google_product_category)}</g:google_product_category>`
          : ""
      }${
        item.item_group_id
          ? `\n      <g:item_group_id>${escapeXml(item.item_group_id)}</g:item_group_id>`
          : ""
      }${
        item.inventory !== undefined
          ? `\n      <g:inventory>${item.inventory}</g:inventory>`
          : ""
      }
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Self-sown product feed</title>
    <link>${escapeXml(platformUrl)}/marketplace</link>
    <description>Public marketplace listings on Self-sown for X Shopping Manager and Google Merchant Center scheduled feeds.</description>
${body}
  </channel>
</rss>
`;
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function renderMerchantFeedCsv(items: MerchantFeedItem[]): string {
  const headers = [
    "id",
    "title",
    "description",
    "availability",
    "condition",
    "price",
    "link",
    "image_link",
    "brand",
    "additional_image_link",
    "product_type",
    "google_product_category",
    "item_group_id",
    "inventory",
  ];
  const rows = items.map((item) =>
    [
      item.id,
      item.title,
      item.description,
      item.availability,
      item.condition,
      item.price,
      item.link,
      item.image_link,
      item.brand,
      (item.additional_image_link || []).join(","),
      item.product_type || "",
      item.google_product_category || "",
      item.item_group_id || "",
      item.inventory !== undefined ? String(item.inventory) : "",
    ]
      .map(csvCell)
      .join(",")
  );
  return `${headers.join(",")}\n${rows.join("\n")}${rows.length ? "\n" : ""}`;
}

export function catalogNeedsBitcoinConversion(products: UcpProduct[]): boolean {
  return products.some((product) => {
    const native = nativePrice(product);
    return (
      isBitcoinCurrency(native.currency) || product.price.currency === "XBT"
    );
  });
}
