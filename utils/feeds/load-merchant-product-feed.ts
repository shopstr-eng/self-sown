import type { NextApiResponse } from "next";
import { getDbPool } from "@/utils/db/db-service";
import { fetchMarketplaceCatalogEvents } from "@/utils/server/public-catalog";
import { loadDeletedSellerPubkeys } from "@/utils/seo/deleted-seller-listings";
import { SITE_URL } from "@/utils/site-url";
import { resolveStallBranding } from "@/utils/storefront/stall-branding";
import { satsToUSD } from "@/utils/stripe/currency";
import { buildUcpCatalog } from "@/utils/ucp/catalog";
import {
  buildMerchantFeedItems,
  catalogNeedsBitcoinConversion,
  MERCHANT_FEED_CACHE_CONTROL,
  renderMerchantFeedCsv,
  renderMerchantFeedXml,
  type MerchantFeedItem,
} from "./merchant-product-feed";

const SATS_PER_BTC = 100_000_000;

function parseProfileContent(content: unknown): Record<string, unknown> | null {
  if (content && typeof content === "object" && !Array.isArray(content)) {
    return content as Record<string, unknown>;
  }
  if (typeof content !== "string" || !content.trim()) return null;
  try {
    const parsed = JSON.parse(content) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Skip malformed profile JSON; brand falls back later.
  }
  return null;
}

function stringField(
  content: Record<string, unknown> | null,
  key: string
): string | undefined {
  const value = content?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function loadSellerBrands(
  pubkeys: string[]
): Promise<Map<string, string>> {
  const brands = new Map<string, string>();
  const unique = [...new Set(pubkeys.filter(Boolean))];
  if (unique.length === 0) return brands;

  try {
    const { rows } = await getDbPool().query<{
      pubkey: string;
      kind: number;
      content: unknown;
    }>(
      `SELECT DISTINCT ON (pubkey, kind) pubkey, kind, content
       FROM profile_events
       WHERE pubkey = ANY($1) AND kind IN (0, 30019)
       ORDER BY pubkey, kind, created_at DESC`,
      [unique]
    );

    const shops = new Map<string, { name?: string }>();
    const profiles = new Map<
      string,
      { name?: string; display_name?: string }
    >();
    for (const row of rows) {
      const content = parseProfileContent(row.content);
      if (!content) continue;
      if (row.kind === 30019) {
        shops.set(row.pubkey, { name: stringField(content, "name") });
      } else if (row.kind === 0) {
        profiles.set(row.pubkey, {
          name: stringField(content, "name"),
          display_name: stringField(content, "display_name"),
        });
      }
    }

    for (const pubkey of unique) {
      const shopName = resolveStallBranding(
        shops.get(pubkey),
        profiles.get(pubkey)
      ).shopName;
      if (shopName && shopName !== "Stall") brands.set(pubkey, shopName);
    }
  } catch (error) {
    console.error("Merchant feed seller brand lookup failed:", error);
  }

  return brands;
}

async function usdPerSatOrNull(): Promise<number | null> {
  try {
    const usd = await satsToUSD(SATS_PER_BTC);
    if (!Number.isFinite(usd) || usd <= 0) return null;
    return usd / SATS_PER_BTC;
  } catch (error) {
    console.error("Merchant feed sats→USD conversion failed:", error);
    return null;
  }
}

export async function loadMerchantProductFeedItems(): Promise<
  MerchantFeedItem[]
> {
  const events = await fetchMarketplaceCatalogEvents();
  const keys = [...new Set(events.map((event) => event.pubkey))];
  const deleted = keys.length
    ? await loadDeletedSellerPubkeys(
        (sql, params) => getDbPool().query(sql, params),
        keys
      )
    : new Set<string>();
  const live = events.filter((event) => !deleted.has(event.pubkey));
  const brands = await loadSellerBrands(live.map((event) => event.pubkey));
  const products = buildUcpCatalog(live, {
    platformUrl: SITE_URL,
    sellerNames: brands,
  });

  const usdPerSat = catalogNeedsBitcoinConversion(products)
    ? await usdPerSatOrNull()
    : null;
  const { items, skipped } = buildMerchantFeedItems(products, {
    brands,
    usdPerSat,
    platformUrl: SITE_URL,
  });

  if (skipped.noImage || skipped.unpriceable || skipped.bitcoinUnconverted) {
    console.warn(
      "Merchant feed skipped listings:",
      JSON.stringify({
        noImage: skipped.noImage,
        unpriceable: skipped.unpriceable,
        bitcoinUnconverted: skipped.bitcoinUnconverted,
      })
    );
  }

  return items;
}

export async function serveMerchantProductFeed(
  res: NextApiResponse,
  format: "xml" | "csv"
): Promise<void> {
  let items: MerchantFeedItem[] = [];
  try {
    items = await loadMerchantProductFeedItems();
  } catch (error) {
    console.error("Failed to build merchant product feed:", error);
  }

  res.setHeader("Cache-Control", MERCHANT_FEED_CACHE_CONTROL);
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.status(200).send(renderMerchantFeedCsv(items));
    return;
  }
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.status(200).send(renderMerchantFeedXml(items, { platformUrl: SITE_URL }));
}
