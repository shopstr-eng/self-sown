import { discoveryListingsSql } from "@/utils/server/discovery-listings";
import { isValidDomain } from "@/utils/db/custom-domains";
import { membershipView } from "@/utils/pro/membership-status";
import type { ProMembershipRow } from "@/utils/pro/constants";
import type { NextApiRequest, NextApiResponse } from "next";
import { getDbPool, fetchAllProductsFromDb } from "@/utils/db/db-service";
import parseTags, {
  ProductData,
} from "@/utils/parsers/product-parser-functions";
import {
  findListingBySlug,
  type ListingSlugCandidate,
  getListingSlug,
} from "@/utils/url-slugs";
import { SITE_URL } from "@/utils/site-url";
import { isOffTopicListingForSitemap } from "@/utils/seo/sitemap-listing-topic";
import { loadDeletedSellerPubkeys } from "@/utils/seo/deleted-seller-listings";
import {
  filterAllowedPublicEvents,
  MARKETPLACE_LIST_DEADLINE_MS,
} from "@/utils/server/content-moderation";

const BASE_URL = SITE_URL;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function feedOrigins(keys: string[]) {
  const origins = new Map<string, string>();
  try {
    const { rows } = await getDbPool().query<{
      pubkey: string;
      domain: string;
      membership: ProMembershipRow | null;
    }>(
      `SELECT d.pubkey, d.domain, row_to_json(m) AS membership FROM custom_domains d
       LEFT JOIN pro_memberships m ON m.pubkey=d.pubkey
       WHERE d.pubkey=ANY($1) AND d.verified=true AND d.tls_status='active'`,
      [keys]
    );
    for (const { pubkey, domain, membership } of rows) {
      if (isValidDomain(domain) && membershipView(pubkey, membership).isPro)
        origins.set(pubkey, `https://${domain.trim().toLowerCase()}`);
    }
  } catch (err) {
    console.error("RSS domain lookup failed; keeping platform links", err);
  }
  return origins;
}

export default async function handler(
  _req: NextApiRequest,
  res: NextApiResponse
) {
  let items = "";

  try {
    // The feed advertises the same listings as the sitemap: only ones the
    // listing page will serve (moderation, fail closed) and only local food
    // and artisan goods (off-topic tags are left out).
    const candidates = (await fetchAllProductsFromDb(80, 0)).filter(
      (event) => !isOffTopicListingForSitemap(event.tags)
    );
    const events = (
      await filterAllowedPublicEvents(candidates, {
        deadlineMs: MARKETPLACE_LIST_DEADLINE_MS,
      })
    ).slice(0, 50);
    const parsed = events
      .map((event) => ({ event, data: parseTags(event) }))
      .filter(
        (
          entry
        ): entry is { event: (typeof events)[number]; data: ProductData } =>
          !!entry.data
      );
    const keys = [...new Set(parsed.map(({ event }) => event.pubkey))];
    const origins = keys.length
      ? await feedOrigins(keys)
      : new Map<string, string>();
    // Include withheld listings in collision checks only, never in the feed.
    let catalog: ListingSlugCandidate[] = [];
    if (keys.length) {
      try {
        const { rows } = await getDbPool().query<ListingSlugCandidate>(
          `SELECT id, pubkey, title FROM (${discoveryListingsSql}) catalog ORDER BY created_at DESC, id DESC`
        );
        catalog = rows.map(({ id, pubkey, title }) => ({
          id,
          pubkey,
          title: title || "",
        }));
      } catch (err) {
        console.error("RSS slug lookup failed; using direct listing IDs", err);
      }
    }
    const deletedSellerPubkeys = keys.length
      ? await loadDeletedSellerPubkeys(
          (sql, params) => getDbPool().query(sql, params),
          keys
        )
      : new Set<string>();

    items = parsed
      .filter(({ event }) => !deletedSellerPubkeys.has(event.pubkey))
      .map(({ event, data }) => {
        const current = catalog.find((row) => row.id === event.id);
        const slug = current
          ? getListingSlug(
              current,
              catalog.filter((r) => r.pubkey === current.pubkey)
            )
          : event.id;
        const target =
          slug !== "." &&
          slug !== ".." &&
          findListingBySlug(slug, catalog)?.id === event.id
            ? slug
            : event.id;
        const link = escapeXml(
          `${origins.get(event.pubkey) ?? BASE_URL}/listing/${encodeURIComponent(target)}`
        );
        const title = escapeXml(data.title || "Untitled listing");
        const description = escapeXml(
          data.summary || "A local food listing on Self-sown."
        );
        const pubDate = new Date(
          (event.created_at || Math.floor(Date.now() / 1000)) * 1000
        ).toUTCString();
        const priceInfo =
          data.price != null
            ? ` (${data.price}${data.currency ? " " + escapeXml(data.currency) : ""})`
            : "";
        const image = data.images?.[0]
          ? `\n      <enclosure url="${escapeXml(data.images[0])}" type="image/jpeg" />`
          : "";
        return `    <item>
      <title>${title}${priceInfo}</title>
      <link>${link}</link>
      <guid isPermaLink="false">${escapeXml(event.id)}</guid>
      <description>${description}</description>
      <pubDate>${pubDate}</pubDate>${image}
    </item>`;
      })
      .join("\n");
  } catch (error) {
    console.error("Failed to build RSS feed:", error);
  }

  const lastBuild = new Date().toUTCString();
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Self-sown - Local Food Listings</title>
    <link>${escapeXml(BASE_URL)}/marketplace</link>
    <atom:link href="${escapeXml(BASE_URL)}/rss.xml" rel="self" type="application/rss+xml" />
    <description>Recent product listings from local food producers on Self-sown, where farmers and makers sell directly to their buyers.</description>
    <language>en-us</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <ttl>60</ttl>
${items}
  </channel>
</rss>`;

  res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, s-maxage=600");
  res.status(200).send(feed);
}
