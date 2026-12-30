import Head from "next/head";
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { NostrEvent, ProfileData, ShopProfile } from "@/utils/types/types";
import parseTags, {
  ProductData,
} from "@/utils/parsers/product-parser-functions";
import { nip19 } from "nostr-tools";
import {
  eventMatchesListingIdentifier,
  getListingRouteIdentifier,
} from "@/utils/listing-identifiers";
import {
  findProductBySlug,
  getListingSlug,
  isNpub,
  findPubkeyByProfileSlug,
  getProfileSlug,
} from "@/utils/url-slugs";
import { OgMetaProps, DEFAULT_OG } from "@/components/og-head";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { SEO_PAGE_META } from "@/utils/seo/meta";
import { toOptimizedOgImageUrl } from "@/utils/og/optimize-og-image";
import { SITE_HOST, SITE_URL, originFromHostHeader } from "@/utils/site-url";
import { buildStallMetaDescription } from "@/utils/storefront/stall-branding";
import { getRobotsDirective } from "@/utils/seo/robots";

type MetaTagsType = {
  title: string;
  description: string;
  image: string;
  url: string;
};

const BASE_URL = SITE_URL;

function ensureAbsoluteUrl(url: string, base: string): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
}

const STATIC_PAGE_META: Record<string, { title: string; description: string }> =
  {
    "/about": {
      title: "About Self-sown | Local Farms & Makers Marketplace",
      description:
        "Self-sown is a free online marketplace and store builder for independent farmers, food makers and artisans, based in Port Angeles, Washington.",
    },
    "/contact": {
      title: "Contact Self-sown | Email or Message the Team",
      description:
        "Questions about selling your farm food or handmade goods on Self-sown? Email hello@self-sown.com or send a message, and Cristian and Zoé will get back to you.",
    },
    "/sprout": {
      title: "Chat with Sprout: Find Local Food | Self-sown",
      description:
        "Ask Sprout, Self-sown's AI market helper, to find local food, artisan goods, shops, reviews and discount codes. Free to use, no account needed.",
    },
    "/developers": {
      title: "Developers & AI Agents | Self-sown",
      description:
        "Build on Self-sown: MCP server for AI agents, terminal CLI, and UCP REST catalog and checkout, with OpenAPI docs, error model, and rate-limit conventions.",
    },
    "/map": {
      title: "Producer Map: Find Local Farms | Self-sown",
      description:
        "Find Self-sown producers by public location, category, pickup and delivery. Locations stay at the same coarse labels the marketplace shows.",
    },
    "/tools/farm-fee-calculator": {
      title: "Farm Fee Calculator: Self-sown vs Other Farm Stores",
      description:
        "See what a small farm would pay on Self-sown Free, Herd and Wrangler next to Barn2Door, Local Line, GrazeCart, Shopify and other stores with sourced fees.",
    },
    "/faq": {
      title: "Self-sown FAQ: Fees, Payments, Selling & Privacy",
      description:
        "Answers on selling fees, accepted payments (cards, Bitcoin, cash), sales tax, shipping, privacy and who owns your store data.",
    },
    "/communities": {
      title: "Local Food Communities | Self-sown",
      description:
        "Discover and join local food buying clubs and producer communities on Self-sown. Connect with farms, dairies, and local food producers near you.",
    },
    "/privacy": {
      title: "Privacy Policy - Self-sown | Data Protection & Privacy",
      description:
        "Learn how Self-sown handles your data: a decentralized Nostr and Bitcoin core plus a hosted backend for payments, email, and analytics. Read what we store and how it is protected.",
    },
    "/delete-account": {
      title: "Delete Account or Data | Self-sown",
      description:
        "Request deletion of your Self-sown account or selected data, review retention and relay status, and keep a copy of your signed deletion receipt.",
    },
    "/terms": {
      title: "Terms of Service - Self-sown | User Agreement",
      description:
        "Read Self-sown's Terms of Service. Understand user responsibilities, prohibited items, transaction risks, and platform guidelines for our decentralized marketplace.",
    },
    "/vendor-guide": {
      title: "Vendor Guide: How to Open a Farm Store on Self-sown",
      description:
        "Step-by-step guide to opening a free stall on Self-sown: set up your account, list products, take orders, ship and grow your customer list.",
    },
    "/manifesto": {
      title: "Free Food Manifesto: Why We Built Self-sown",
      description:
        "Why food systems are broken and how direct sales, open networks and Bitcoin can put producers back in charge. The Self-sown manifesto.",
    },
    // Names Apple Pay in advertising copy, so it carries Apple's sanctioned
    // short-form disclaimer "Terms apply." — legal because /tap-to-pay (the
    // page it describes and links to) shows the full notices including
    // APPLE_PAY_SERVICE_DISCLAIMER (see __tests__/pages/apple-pay-marks.test.ts).
    "/tap-to-pay": {
      title: "Tap to Pay on iPhone | Self-sown",
      description:
        "Accept contactless payments right on your iPhone with the Self-sown app — physical debit and credit cards, Apple Pay, and other digital wallets. Terms apply.",
    },
  };

const getMetaTags = (
  canonicalOrigin: string,
  pathname: string,
  asPath: string,
  query: { productId?: string[]; npub?: string[] },
  productEvents: NostrEvent[],
  shopEvents: Map<string, ShopProfile>,
  profileData: Map<string, ProfileData>
): MetaTagsType => {
  // Strip query string and hash from asPath so the canonical is the bare page
  // URL (Lighthouse flags canonicals pointing to "/" for non-root pages, and
  // we don't want tracking params in canonicals). Canonical URL must always
  // point to the production domain (canonicalOrigin), regardless of which
  // host the page is currently being served from (e.g. a *.replit.app preview).
  const cleanPath = (asPath || "/").split("?")[0]!.split("#")[0] || "/";
  const defaultTags = {
    title: DEFAULT_OG.title,
    description: DEFAULT_OG.description,
    image: ensureAbsoluteUrl(DEFAULT_OG.image, canonicalOrigin),
    url: `${canonicalOrigin}${cleanPath === "/" ? "" : cleanPath}`,
  };

  const staticMeta = STATIC_PAGE_META[pathname];
  if (staticMeta) {
    return {
      ...defaultTags,
      title: staticMeta.title,
      description: staticMeta.description,
    };
  }

  // Programmatic comparison/guide pages (/vs/*, /alternatives/*, /best/*).
  // These are dynamic routes, so router.pathname is the pattern
  // ("/vs/[slug]") — match on cleanPath (the real URL) instead. Kept in a
  // lightweight map (utils/seo/meta.ts) so this client-bundled module never
  // imports the full page bodies.
  const seoMeta = SEO_PAGE_META[cleanPath];
  if (seoMeta) {
    return {
      ...defaultTags,
      title: seoMeta.title,
      description: seoMeta.description,
    };
  }

  if (pathname.startsWith("/listing/")) {
    const productId = getListingRouteIdentifier(query.productId);
    if (!productId) return defaultTags;

    const allParsed = productEvents
      .filter((e) => e.kind !== 1)
      .map((e) => parseTags(e))
      .filter((p): p is ProductData => !!p);

    let productData: ProductData | undefined;

    productData = findProductBySlug(productId, allParsed);

    if (!productData) {
      const product = productEvents.find((event) =>
        eventMatchesListingIdentifier(event, productId)
      );
      if (product) {
        productData = parseTags(product);
      }
    }

    if (productData) {
      const slug = getListingSlug(productData, allParsed);
      return {
        title: productData.title || "Self-sown Listing",
        description:
          productData.summary || "Check out this product on Self-sown.",
        image: ensureAbsoluteUrl(
          productData.images?.[0] || DEFAULT_OG.image,
          canonicalOrigin
        ),
        url: `${canonicalOrigin}/listing/${slug || productId}`,
      };
    }

    return {
      ...defaultTags,
      title: "Self-sown Listing",
      description: "Check out this listing on Self-sown.",
    };
  } else if (pathname.startsWith("/marketplace/") && query.npub?.[0]) {
    const slug = query.npub[0];
    let shopInfo: ShopProfile | undefined;

    if (isNpub(slug)) {
      shopInfo = Array.from(shopEvents.values()).find(
        (event) => nip19.npubEncode(event.pubkey) === slug
      );
    } else {
      const pubkey = findPubkeyByProfileSlug(slug, profileData);
      if (pubkey) {
        shopInfo = shopEvents.get(pubkey);
      }
    }

    if (shopInfo) {
      const profileSlug = getProfileSlug(shopInfo.pubkey, profileData);
      return {
        title: `${shopInfo.content.name} Stall` || "Self-sown Stall",
        description: buildStallMetaDescription({
          about: shopInfo.content.about,
          shopName: shopInfo.content.name,
        }),
        image: ensureAbsoluteUrl(
          shopInfo.content.ui.picture || DEFAULT_OG.image,
          canonicalOrigin
        ),
        url: `${canonicalOrigin}/marketplace/${profileSlug}`,
      };
    }
    return {
      ...defaultTags,
      title: "Self-sown Stall",
      description: buildStallMetaDescription({}),
    };
  }

  return defaultTags;
};

const DynamicHead = ({
  productEvents,
  shopEvents,
  profileData,
  ssrOgMeta,
  isCustomDomain,
  customDomainShopPubkey,
  customDomainHost,
  customDomainOriginalPath,
}: {
  productEvents: NostrEvent[];
  shopEvents: Map<string, ShopProfile>;
  profileData: Map<string, ProfileData>;
  ssrOgMeta?: OgMetaProps | null;
  isCustomDomain?: boolean;
  customDomainShopPubkey?: string | null;
  customDomainHost?: string | null;
  customDomainOriginalPath?: string | null;
}) => {
  const router = useRouter();
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  // For seller custom domains the canonical origin is the seller's own domain,
  // not the platform host. This ensures crawlers attribute the storefront to the
  // seller's branded domain rather than the platform, and that og:url in social
  // previews points back to the correct host.
  //
  // For all other pages (platform, Replit preview, localhost) we always
  // canonicalize to the platform origin so Lighthouse doesn't flag mismatched origins.
  // Same validated scheme/port authority as the RFC 9728 metadata and the
  // SSR JSON-LD origin (loopback self-host → http, non-default ports kept),
  // so the HTML canonical/OG tags never disagree with the structured data.
  const canonicalOrigin =
    isCustomDomain && customDomainHost
      ? originFromHostHeader(customDomainHost)
      : BASE_URL;
  // Display origin (used only for the twitter:domain meta) can fall back
  // to the live request origin when available.
  const displayOrigin = origin || canonicalOrigin;

  // For custom-domain pages the public URL the visitor sees (e.g. "/") is
  // different from the internal Next.js rewrite target ("/stall/<slug>"). Use
  // the original path forwarded by the proxy as the canonical path so we emit
  // "https://farmer.com/" rather than "https://farmer.com/stall/farmname".
  //
  // The x-ss-original-path header is normally always set by proxy.ts, but that
  // invariant is implicit: if a future rewrite path or reverse-proxy change
  // forgets the header, falling through to ssrOgMeta.url would emit
  // "https://farmer.com/stall/farmname" — the internal platform path leaking
  // onto the seller's branded domain. So a missing header fails safe to the
  // domain ROOT, never to the internal path.
  const customDomainCanonicalUrl =
    isCustomDomain && customDomainHost
      ? `${canonicalOrigin}${
          customDomainOriginalPath && customDomainOriginalPath !== "/"
            ? customDomainOriginalPath
            : ""
        }`
      : null;

  const metaTags = ssrOgMeta
    ? {
        title: ssrOgMeta.title,
        description: ssrOgMeta.description,
        image: ensureAbsoluteUrl(ssrOgMeta.image, canonicalOrigin),
        url: customDomainCanonicalUrl
          ? customDomainCanonicalUrl
          : ensureAbsoluteUrl(ssrOgMeta.url, canonicalOrigin),
      }
    : getMetaTags(
        canonicalOrigin,
        router.pathname,
        router.asPath,
        router.query,
        productEvents,
        shopEvents,
        profileData
      );
  const robotsDirective = getRobotsDirective(router.pathname);

  // Serve crawlers a compressed, right-sized copy of the OG image via the
  // /api/og-image proxy instead of the (often multi-MB) uploaded original.
  const optimizedImage = toOptimizedOgImageUrl(metaTags.image, canonicalOrigin);

  // For custom stalls and custom domains, prefer the seller's storefront logo
  // as the browser tab favicon (and apple-touch-icon) so the tab matches their
  // brand instead of showing the Self-sown icon.
  //
  // The SSR favicon (from getServerSideProps' ogMeta) is used first so that
  // search-engine crawlers and social-preview bots — which don't run the
  // client-side Nostr fetches — see the seller's icon in the initial HTML.
  // The client-side custom-domain logo is a fallback for routes without SSR
  // ogMeta (e.g. rewritten /listing or /cart pages on a custom domain).
  const ssrFavicon = ssrOgMeta?.favicon
    ? ensureAbsoluteUrl(ssrOgMeta.favicon, canonicalOrigin)
    : "";
  const customDomainShopLogo =
    isCustomDomain && customDomainShopPubkey
      ? shopEvents.get(customDomainShopPubkey)?.content?.ui?.picture ||
        profileData.get(customDomainShopPubkey)?.content?.picture ||
        ""
      : "";
  const faviconUrl = ssrFavicon || customDomainShopLogo || "/self-sown.ico";
  const appleTouchIconUrl =
    ssrFavicon || customDomainShopLogo || "/self-sown-black.png";
  // Only advertise the SVG favicon on the default (un-branded) Self-sown
  // chrome. Custom stalls/domains set their own logo as the favicon, so we must
  // not add an SVG icon that browsers might prefer over the seller's brand.
  const useDefaultFavicon = !ssrFavicon && !customDomainShopLogo;

  // OG/Twitter facets that describe the storefront itself. When SSR ogMeta is
  // present (custom stalls + custom domains) these come from the seller's
  // storefront settings so the social preview reflects the stall, not the
  // platform defaults.
  const ogType = ssrOgMeta?.type || "website";
  const ogSiteName = ssrOgMeta?.siteName || "Self-sown";
  const ogLocale = ssrOgMeta?.locale || "en_US";
  const keywords =
    ssrOgMeta?.keywords ||
    "self-sown, sell food online, local food marketplace, local artisans, food producers, farm to table, sustainable food, decentralized commerce, nostr marketplace, bitcoin payments, lightning network, cashu, peer-to-peer commerce, shopify alternative, barn2door alternative";
  const geoRegion = ssrOgMeta?.locationRegion || "";
  const geoCity = ssrOgMeta?.locationCity || "";
  const geoPlaceName = [geoCity, geoRegion].filter(Boolean).join(", ");

  return (
    <Head>
      <meta
        name="viewport"
        content="width=device-width, initial-scale=1, maximum-scale=1"
      />
      <title>{ssrOgMeta?.documentTitle || metaTags.title}</title>
      <meta name="description" content={metaTags.description} />
      {robotsDirective && (
        <meta name="robots" content={robotsDirective} key="robots" />
      )}
      <link rel="canonical" href={metaTags.url} key="canonical" />
      {useDefaultFavicon && (
        <link
          rel="icon"
          type="image/svg+xml"
          key="favicon-svg"
          href="/favicon.svg"
        />
      )}
      <link rel="icon" key="favicon" href={faviconUrl} />
      <link
        rel="apple-touch-icon"
        key="apple-touch-icon"
        href={appleTouchIconUrl}
      />
      <link
        rel="apple-touch-icon"
        key="apple-touch-icon-152"
        sizes="152x152"
        href={appleTouchIconUrl}
      />
      <link
        rel="apple-touch-icon"
        key="apple-touch-icon-180"
        sizes="180x180"
        href={appleTouchIconUrl}
      />
      <meta property="og:url" content={metaTags.url} key="og:url" />
      <meta property="og:type" content={ogType} key="og:type" />
      <meta property="og:title" content={metaTags.title} key="og:title" />
      <meta
        property="og:description"
        content={metaTags.description}
        key="og:description"
      />
      <meta property="og:image" content={optimizedImage} key="og:image" />
      {metaTags.image ===
        ensureAbsoluteUrl(DEFAULT_OG.image, canonicalOrigin) && (
        <>
          <meta property="og:image:width" content="1200" key="og:image:width" />
          <meta
            property="og:image:height"
            content="630"
            key="og:image:height"
          />
          <meta
            property="og:image:type"
            content="image/png"
            key="og:image:type"
          />
          <meta
            property="og:image:alt"
            content="Self-sown logo and name"
            key="og:image:alt"
          />
        </>
      )}
      <meta property="og:site_name" content={ogSiteName} key="og:site_name" />
      <meta property="og:locale" content={ogLocale} key="og:locale" />
      <meta
        name="twitter:card"
        content="summary_large_image"
        key="twitter:card"
      />
      <meta
        property="twitter:domain"
        key="twitter:domain"
        content={
          displayOrigin.replace(/^https?:\/\//, "").split("/")[0] || SITE_HOST
        }
      />
      <meta property="twitter:url" content={metaTags.url} key="twitter:url" />
      <meta name="twitter:title" content={metaTags.title} key="twitter:title" />
      <meta
        name="twitter:description"
        content={metaTags.description}
        key="twitter:description"
      />
      <meta name="twitter:image" content={optimizedImage} key="twitter:image" />
      <meta name="keywords" content={keywords} key="keywords" />
      {geoRegion && (
        <meta name="geo.region" content={geoRegion} key="geo.region" />
      )}
      {geoCity && (
        <meta name="geo.placename" content={geoCity} key="geo.placename" />
      )}
      {geoPlaceName && (
        <meta property="og:locality" content={geoPlaceName} key="og:locality" />
      )}
      {ssrOgMeta?.jsonLd?.map((node, i) => (
        <script
          type="application/ld+json"
          key={`jsonld-${i}`}
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(node) }}
        />
      ))}
    </Head>
  );
};

export default DynamicHead;
