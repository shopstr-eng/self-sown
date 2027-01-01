import { discoveryListingsSql } from "@/utils/server/discovery-listings";
import { indexableCommunity } from "@/utils/seo/community-index";
import type { NextApiRequest, NextApiResponse } from "next";
import {
  getDbPool,
  fetchStorefrontBlogPostEventsForSitemap,
} from "@/utils/db/db-service";
import { parseBlogPostEvent, type BlogPost } from "@self-sown/domain";
import {
  findListingBySlug,
  getBlogPostSlug,
  getListingSlug,
  titleToSlug,
  type ListingSlugCandidate,
} from "@/utils/url-slugs";
import { publicCommunities } from "@/utils/server/public-communities";
import { nip19 } from "nostr-tools";
import { SITE_URL } from "@/utils/site-url";
import { SEO_PAGE_PATHS, sitemapLastmod } from "@/utils/seo";
import { isOffTopicListingForSitemap } from "@/utils/seo/sitemap-listing-topic";
import { loadDeletedSellerPubkeys } from "@/utils/seo/deleted-seller-listings";
import { isThinSellerMarketplaceSlug } from "@/utils/seo/thin-seller-pages";
import { getMembershipView } from "@/utils/pro/membership";
import {
  filterAllowedPublicEvents,
  MARKETPLACE_LIST_DEADLINE_MS,
} from "@/utils/server/content-moderation";

const BASE_URL = SITE_URL;

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function urlEntry(
  loc: string,
  lastmod: string | undefined,
  changefreq: string,
  priority: string
): string {
  return `  <url>
    <loc>${xmlEscape(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

// Nostr epoch seconds come back as strings for PostgreSQL BIGINT.
function toDate(value: unknown): string | undefined {
  const seconds =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  const ms =
    seconds instanceof Date
      ? seconds.getTime()
      : typeof seconds === "number" && Number.isSafeInteger(seconds)
        ? seconds * 1000
        : NaN;
  if (ms > 0 && ms <= Date.now())
    return new Date(ms).toISOString().slice(0, 10);
  return undefined;
}

function laterDate(
  a: string | undefined,
  b: string | undefined
): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export default async function handler(
  _req: NextApiRequest,
  res: NextApiResponse
) {
  const entries: string[] = [];
  // Sellers with a LIVE custom domain (verified + TLS active + not hidden),
  // filled by the queries below. Their content is EXCLUDED from this sitemap:
  // their platform stall/listing URLs 308 to the custom domain (a sitemap
  // should list final URLs, not redirects), and Google rejects cross-domain
  // sitemap entries outright ("URL not allowed for a Sitemap at this
  // location"). Their content stays discoverable via the custom domain's own
  // /sitemap.xml, which the proxy serves per-domain. The sets stay empty when
  // the lookups fail → everyone keeps platform URLs (fail open).
  const customDomainSlugs = new Set<string>();
  const customDomainPubkeys = new Set<string>();

  const staticPages: Array<{
    url: string;
    changefreq: string;
    priority: string;
  }> = [
    { url: "/", changefreq: "daily", priority: "1.0" },
    { url: "/marketplace", changefreq: "daily", priority: "0.9" },
    { url: "/vendor-guide", changefreq: "weekly", priority: "0.8" },
    { url: "/about", changefreq: "monthly", priority: "0.7" },
    { url: "/manifesto", changefreq: "yearly", priority: "0.7" },
    { url: "/contact", changefreq: "monthly", priority: "0.7" },
    { url: "/faq", changefreq: "weekly", priority: "0.6" },
    { url: "/sprout", changefreq: "monthly", priority: "0.7" },
    { url: "/developers", changefreq: "monthly", priority: "0.6" },
    {
      url: "/tools/farm-fee-calculator",
      changefreq: "monthly",
      priority: "0.7",
    },
    { url: "/tap-to-pay", changefreq: "monthly", priority: "0.6" },
    { url: "/terms", changefreq: "monthly", priority: "0.3" },
    { url: "/privacy", changefreq: "monthly", priority: "0.3" },
    { url: "/communities", changefreq: "daily", priority: "0.7" },
  ];

  for (const p of staticPages) {
    entries.push(
      urlEntry(
        `${BASE_URL}${p.url}`,
        sitemapLastmod(p.url),
        p.changefreq,
        p.priority
      )
    );
  }

  // Programmatic comparison/guide pages (/vs/*, /alternatives/*, /best/*) —
  // enumerated from the content registry so new pages appear automatically.
  for (const path of SEO_PAGE_PATHS) {
    entries.push(
      urlEntry(`${BASE_URL}${path}`, sitemapLastmod(path), "monthly", "0.5")
    );
  }

  // Stall rows and live custom-domain candidates are fetched on the pooled
  // client below, but the membership gate runs and the stall entries are
  // emitted only AFTER the client is released: getMembershipView acquires
  // its own pool connection, and nesting that acquisition inside ours can
  // starve the pool (max 10) when concurrent sitemap requests each hold a
  // client while their membership lookups queue for one.
  let stallRows: Array<{
    slug?: string | null;
    pubkey?: string | null;
    created_at?: unknown;
  }> = [];
  let domainRows: Array<{ pubkey?: string | null; domain?: string | null }> =
    [];
  // Listing rows are emitted only AFTER the membership gate resolves
  // customDomainPubkeys (below the client release), so the query here just
  // collects them.
  let listingRows: Array<{
    id?: string | null;
    pubkey?: string | null;
    title?: string | null;
    created_at?: unknown;
    kind?: number;
    tags?: string[][];
    content?: string;
  }> = [];
  let deletedSellerPubkeys = new Set<string>();

  try {
    const pool = getDbPool();
    const client = await pool.connect();
    try {
      // Stall / storefront pages — one entry per registered slug. Sellers
      // with a LIVE custom domain are identified here so their content can be
      // EXCLUDED at emission (see the customDomainSlugs declaration for why).
      // The gate mirrors utils/storefront/stall-custom-domain-redirect.ts
      // exactly — verified AND tls_status "active" AND membership not hidden.
      // The TLS half matters: a verified-only bar would drop a seller whose
      // certificate may not exist yet while their platform URL still serves.
      const stallsResult = await client.query(
        `SELECT slug, s.pubkey,
           (SELECT max(p.created_at) FROM profile_events p WHERE p.pubkey=s.pubkey AND p.kind IN (0,30019)) AS created_at
         FROM shop_slugs s ORDER BY s.created_at DESC LIMIT 2000`
      );
      stallRows = stallsResult.rows;
      const stallPubkeys = [
        ...new Set(
          stallRows
            .map((r) => r.pubkey)
            .filter((p): p is string => typeof p === "string" && !!p)
        ),
      ];
      if (stallPubkeys.length > 0) {
        try {
          const domainsResult = await client.query(
            `SELECT pubkey, domain FROM custom_domains
               WHERE pubkey = ANY($1) AND verified = true AND tls_status = 'active'`,
            [stallPubkeys]
          );
          domainRows = domainsResult.rows;
        } catch (err) {
          // Fail toward platform URLs: a domain-lookup blip must not drop the
          // already-fetched stall entries (or the listings/communities below)
          // from a sitemap that gets cached for an hour.
          console.error("sitemap.xml custom-domain query failed:", err);
        }
      }

      // Listing pages — the LATEST version per (pubkey, d-tag), mirroring
      // fetchAllProductsFromDb's dedup (product_events keeps every version;
      // deleted listings are physically removed by deleteCachedEventsByIds,
      // so presence in this table IS the deletion gate). The title comes
      // along so the emission below can build the same canonical title-slug
      // URL the listing page itself settles on — a raw d-tag URL 404s there
      // (SSR resolves only naddr / event id / title slug), which is exactly
      // the dead-sitemap-entries bug this query shape fixes.
      const listingsResult = await client.query(discoveryListingsSql);
      listingRows = listingsResult.rows;
      deletedSellerPubkeys = await loadDeletedSellerPubkeys(
        (sql, params) => client.query(sql, params),
        listingRows
          .map((row) => row.pubkey)
          .filter((pubkey): pubkey is string => typeof pubkey === "string")
      );
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("sitemap.xml DB query failed:", err);
    // Fall through — static pages were already added above.
  }

  // The community feed loads client-side. Only advertise detail pages
  // with a public description in the initial HTML.
  for (const community of await publicCommunities()) {
    if (!indexableCommunity(community)) continue;
    const naddr = nip19.naddrEncode({
      kind: 34550,
      pubkey: community.pubkey,
      identifier: community.d,
      relays: [],
    });
    entries.push(
      urlEntry(
        `${BASE_URL}/communities/${naddr}`,
        toDate(community.createdAt),
        "weekly",
        "0.6"
      )
    );
  }

  // Resolve the membership half of the custom-domain gate. Deliberately AFTER
  // the pooled client is released (see above): getMembershipView checks out
  // its own connection per call. The candidate set is bounded to sellers with
  // a live verified domain, so the sequential lookups stay few.
  for (const row of domainRows) {
    const pubkey = row.pubkey;
    const domain = row.domain;
    if (!pubkey || !domain) continue;
    try {
      // Hidden sellers (lapsed past the read-only window) stop resolving on
      // their custom domain entirely — keep their platform URLs, same as the
      // redirect gate.
      const view = await getMembershipView(pubkey);
      if (!view.isPro) continue;
    } catch (err) {
      // Fail toward platform URLs: a membership-lookup blip must not drop the
      // seller's content from a sitemap that gets cached for an hour.
      console.error("sitemap.xml membership lookup failed:", err);
      continue;
    }
    for (const stall of stallRows) {
      if (stall.slug && stall.pubkey === pubkey) {
        customDomainSlugs.add(stall.slug);
      }
    }
    customDomainPubkeys.add(pubkey);
  }

  // Listing pages — the LATEST version per (pubkey, d-tag) is already in
  // listingRows. The page serves only listings that pass the public content
  // check, so lastmod uses those same servable events.
  let servableListingIds = new Set<string>();
  try {
    const allowed = await filterAllowedPublicEvents(
      listingRows.map((row) => ({
        id: row.id,
        kind: typeof row.kind === "number" ? row.kind : 30402,
        tags: Array.isArray(row.tags) ? row.tags : [],
        content: typeof row.content === "string" ? row.content : "",
      })),
      { deadlineMs: MARKETPLACE_LIST_DEADLINE_MS }
    );
    servableListingIds = new Set(
      allowed.map((row) => row.id).filter((id): id is string => !!id)
    );
  } catch (err) {
    console.error("sitemap.xml listing content check failed:", err);
  }

  const profileDateByPubkey = new Map<string, string>();
  for (const row of stallRows) {
    if (!row.pubkey) continue;
    const date = toDate(row.created_at);
    if (date)
      profileDateByPubkey.set(
        row.pubkey,
        laterDate(profileDateByPubkey.get(row.pubkey), date) ?? date
      );
  }
  const listingDateByPubkey = new Map<string, string>();
  for (const row of listingRows) {
    const pubkey = row.pubkey as string | null | undefined;
    const id = row.id as string | null | undefined;
    if (!pubkey || !id || !servableListingIds.has(id)) continue;
    if (customDomainPubkeys.has(pubkey)) continue;
    if (isOffTopicListingForSitemap(row.tags)) continue;
    if (deletedSellerPubkeys.has(pubkey)) continue;
    const date = toDate(row.created_at);
    if (!date) continue;
    listingDateByPubkey.set(
      pubkey,
      laterDate(listingDateByPubkey.get(pubkey), date) ?? date
    );
  }

  for (const row of stallRows) {
    const slug = row.slug as string | null | undefined;
    if (!slug) continue;
    const lastmod = laterDate(
      toDate(row.created_at),
      row.pubkey ? listingDateByPubkey.get(row.pubkey) : undefined
    );
    // Live-custom-domain stalls are excluded: /stall/<slug> 308s to their
    // domain (sitemaps list final URLs, and GSC rejects cross-domain
    // entries). Only use the vendor view when the platform stall redirects.
    if (!customDomainSlugs.has(slug)) {
      entries.push(
        urlEntry(
          `${BASE_URL}/stall/${encodeURIComponent(slug)}`,
          lastmod,
          "weekly",
          "0.8"
        )
      );
      continue;
    }
    if (isThinSellerMarketplaceSlug(slug)) continue;
    entries.push(
      urlEntry(
        `${BASE_URL}/marketplace/${encodeURIComponent(slug)}`,
        lastmod,
        "weekly",
        "0.7"
      )
    );
  }

  // Listing entries — one platform /listing/<slug> per product, EXCEPT for
  // sellers with a live custom domain: their platform listing URLs 308 to
  // their domain (a sitemap lists final URLs, not redirects) and cross-domain
  // entries are rejected by Google outright, so their products are omitted
  // here and advertised by the custom domain's own sitemap.
  //
  // The slug is computed EXACTLY like the listing page's own canonical URL
  // (resolveListingCanonicalUrl in pages/listing/[[...productId]].tsx):
  // getListingSlug over the seller's other latest-version products, so title
  // collisions get the same pubkey-suffix disambiguation and the sitemap URL
  // matches the canonical the page itself settles on. Emitting the raw d-tag
  // instead 404s — SSR resolves only naddr, event id, or the title slug. A
  // title-less product falls back to its event id, which
  // fetchProductByIdFromDb serves.
  const listingsBySeller = new Map<string, ListingSlugCandidate[]>();
  // Every candidate in the query's newest-first order — the SAME set and
  // order the listing page's slug scan uses (fetchProductByListingSlug
  // dedups latest-per-address and scans created_at DESC), INCLUDING
  // custom-domain sellers' products, because the page's scan includes them
  // too. findListingBySlug over this list returns the exact product the page
  // would SERVE for a slug.
  const allListingCandidates: ListingSlugCandidate[] = [];
  for (const row of listingRows) {
    const pubkey = row.pubkey as string | null | undefined;
    const id = row.id as string | null | undefined;
    if (!pubkey || !id) continue;
    const candidate: ListingSlugCandidate = {
      id,
      title: (row.title as string | null) ?? "",
      pubkey,
    };
    allListingCandidates.push(candidate);
    const siblings = listingsBySeller.get(pubkey) ?? [];
    siblings.push(candidate);
    listingsBySeller.set(pubkey, siblings);
  }
  // The listing page serves only listings that pass the public content
  // check (fetchProductByIdFromDb / fetchProductByListingSlug run
  // assessPublicEvent and 404 otherwise), so advertising a withheld listing
  // sends crawlers to a 404. The check ran above, after the pooled client
  // was released. Slug winners still use the unfiltered set, because the
  // page's slug scan picks its match before the check runs.
  // Anything still unassessed at the deadline is left out this hour and
  // picked up once its decision is stored.
  for (const row of listingRows) {
    const pubkey = row.pubkey as string | null | undefined;
    const id = row.id as string | null | undefined;
    if (!pubkey || !id) continue;
    if (customDomainPubkeys.has(pubkey)) continue;
    if (!servableListingIds.has(id)) continue;
    if (isOffTopicListingForSitemap(row.tags)) continue;
    if (deletedSellerPubkeys.has(pubkey)) continue;
    const siblings = listingsBySeller.get(pubkey);
    if (!siblings) continue;
    const candidate: ListingSlugCandidate = {
      id,
      title: (row.title as string | null) ?? "",
      pubkey,
    };
    const slug = getListingSlug(candidate, siblings);
    if (!slug) continue;
    // Title slugs resolve GLOBALLY: the page serves the newest product whose
    // title slug matches, regardless of seller. Advertise the URL only for
    // the product the page would actually serve — otherwise the sitemap
    // points at a different seller's product, or at a 308 off-platform when
    // the winner belongs to a custom-domain seller. (Title-less products
    // skip this check: their slug IS the event id, resolved by direct id
    // lookup, so they always serve themselves.)
    if (titleToSlug(candidate.title)) {
      const winner = findListingBySlug(slug, allListingCandidates);
      if (!winner || winner.id !== id) continue;
    }
    const lastmod = laterDate(
      toDate(row.created_at),
      profileDateByPubkey.get(pubkey)
    );
    entries.push(
      urlEntry(
        `${BASE_URL}/listing/${encodeURIComponent(slug)}`,
        lastmod,
        "weekly",
        "0.8"
      )
    );
  }

  // Blog posts — one entry per published post under its stall's blog path. Done
  // outside the client block above so a blog query failure can't drop the rest
  // of the sitemap. Posts are grouped per stall slug so collision-resolved
  // readable slugs match what the storefront actually serves.
  try {
    const blogRows = await fetchStorefrontBlogPostEventsForSitemap(2000);
    const postsBySlug = new Map<string, BlogPost[]>();
    for (const { slug, event } of blogRows) {
      if (!slug) continue;
      const post = parseBlogPostEvent(event);
      if (!post) continue;
      const arr = postsBySlug.get(slug) ?? [];
      arr.push(post);
      postsBySlug.set(slug, arr);
    }
    for (const [slug, posts] of postsBySlug) {
      // Custom-domain stalls are excluded: their blog URLs 308 to the domain
      // like the stall itself, and the domain's own sitemap covers the posts.
      if (customDomainSlugs.has(slug)) continue;
      for (const post of posts) {
        const postSlug = getBlogPostSlug(post, posts);
        const lastmod = toDate(post.updatedAt);
        entries.push(
          urlEntry(
            `${BASE_URL}/stall/${encodeURIComponent(
              slug
            )}/blog/${encodeURIComponent(postSlug)}`,
            lastmod,
            "monthly",
            "0.6"
          )
        );
      }
    }
  } catch (err) {
    console.error("sitemap.xml blog query failed:", err);
    // Fall through — the rest of the sitemap is already built.
  }

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</urlset>`;

  res.setHeader("Content-Type", "application/xml");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
  res.status(200).send(sitemap);
}
