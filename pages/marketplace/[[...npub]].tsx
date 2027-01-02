import { joinClassNames } from "@/utils/class-names";
import Head from "next/head";
import HomeFeed from "@/components/home/home-feed";
import { useEffect } from "react";
import { GetServerSideProps } from "next";
import { OgMetaProps, DEFAULT_OG } from "@/components/og-head";
import { nip19 } from "nostr-tools";
import {
  fetchShopProfileByPubkeyFromDb,
  fetchProfilePubkeyByNameSlug,
  fetchShopPubkeyBySlug,
  fetchProductsByPubkeyFromDb,
  getShopSlugByPubkey,
} from "@/utils/db/db-service";
import parseTags from "@/utils/parsers/product-parser-functions";
import { buildStallMetaDescription } from "@/utils/storefront/stall-branding";
import { setPublicCatalogCacheHeaders } from "@/utils/seo/public-cache-headers";
import { getMembershipView } from "@/utils/pro/membership";
import { resolvePlatformStallRedirect } from "@/utils/storefront/stall-custom-domain-redirect";
import { customDomainHostFromHeader } from "@/utils/site-url";
import { isThinSellerMarketplaceSlug } from "@/utils/seo/thin-seller-pages";
import { markStorefrontUnavailable } from "@/utils/storefront/unavailable";

type SsrProduct = { id: string; title: string };

type MarketplacePageProps = {
  ogMeta: OgMetaProps;
  initialFocusedPubkey: string;
  ssrSellerName: string;
  ssrSellerAbout: string;
  ssrProducts: SsrProduct[];
  noindex?: boolean;
  focusedPubkey: string;
  setFocusedPubkey: (value: string) => void;
  selectedSection: string;
  setSelectedSection: (value: string) => void;
};

function shopEventToOgMeta(
  shopEvent: import("@/utils/types/types").NostrEvent,
  urlPath: string,
  productTitles?: string[]
): OgMetaProps {
  try {
    const content = JSON.parse(shopEvent.content);
    return {
      title: content.name ? `${content.name} Stall` : "Self-sown Stall",
      description: buildStallMetaDescription({
        about: content.about,
        shopName: content.name,
        productTitles,
      }),
      image: content.ui?.picture || "/self-sown-black.png",
      url: urlPath,
    };
  } catch {
    return {
      ...DEFAULT_OG,
      title: "Self-sown Stall",
      description: buildStallMetaDescription({ productTitles }),
      url: urlPath,
    };
  }
}

export const getServerSideProps: GetServerSideProps = async (context) => {
  const { npub } = context.query;
  const identifier = Array.isArray(npub) ? npub[0] : npub;

  if (!identifier) {
    setPublicCatalogCacheHeaders(context.req, context.res);
    return {
      props: {
        ogMeta: {
          title: "Browse Local Farm Food & Handmade Goods | Self-sown",
          description:
            "Shop eggs, meat, dairy, produce, honey, baked goods and handmade goods direct from independent local producers. Pay the maker directly.",
          image: "/self-sown-black.png",
          url: "/marketplace",
        } as OgMetaProps,
        initialFocusedPubkey: "",
        ssrSellerName: "",
        ssrSellerAbout: "",
        ssrProducts: [],
        noindex: false,
      },
    };
  }

  const urlPath = `/marketplace/${identifier}`;

  try {
    let pubkey: string | null = null;

    if (identifier.startsWith("npub1")) {
      try {
        const decoded = nip19.decode(identifier);
        if (decoded.type === "npub") {
          pubkey = decoded.data as string;
        }
      } catch {}

      // Redirect npub URLs to their canonical slug so crawlers always land on
      // the stable slug URL instead of the raw public key.
      if (pubkey) {
        const canonicalSlug = await getShopSlugByPubkey(pubkey);
        if (canonicalSlug) {
          return {
            redirect: {
              destination: `/marketplace/${canonicalSlug}`,
              permanent: true,
            },
          };
        }
      }
    } else {
      // The registered shop slug is what the sitemap and stall links emit, so
      // resolve it first; the profile-name slug is a legacy fallback. A seller
      // whose display name differs from their shop slug would otherwise 404.
      try {
        pubkey =
          (await fetchShopPubkeyBySlug(identifier)) ??
          (await fetchProfilePubkeyByNameSlug(identifier));
      } catch (error) {
        console.error("SSR marketplace slug lookup failed:", error);
        markStorefrontUnavailable(context.res);
        return {
          props: {
            ogMeta: {
              ...DEFAULT_OG,
              title: "Self-sown Stall",
              description: buildStallMetaDescription({}),
              url: urlPath,
            },
            initialFocusedPubkey: "",
            ssrSellerName: "",
            ssrSellerAbout: "",
            ssrProducts: [],
            noindex: false,
          },
        };
      }
    }

    if (!pubkey) {
      return { notFound: true };
    }

    // For slug-based identifiers, check whether the request used the canonical
    // registered shop slug. If not, redirect to it so all seller marketplace
    // pages consolidate authority onto one stable URL.
    if (!identifier.startsWith("npub1")) {
      const canonicalShopSlug = await getShopSlugByPubkey(pubkey);
      if (canonicalShopSlug && canonicalShopSlug !== identifier) {
        return {
          redirect: {
            destination: `/marketplace/${canonicalShopSlug}`,
            permanent: true,
          },
        };
      }
    }

    const shopEvent = await fetchShopProfileByPubkeyFromDb(pubkey);

    let ssrSellerName = "";
    let ssrSellerAbout = "";
    if (shopEvent) {
      try {
        const c = JSON.parse(shopEvent.content);
        ssrSellerName = c.name || "";
        ssrSellerAbout = c.about || "";
      } catch {}
    }

    // Fetch a slice of the seller's products for the SSR HTML so crawlers
    // and bots that don't run JavaScript see real listing links immediately.
    let ssrProducts: SsrProduct[] = [];
    try {
      const productEvents = await fetchProductsByPubkeyFromDb(pubkey, 24);
      ssrProducts = productEvents
        .map((e) => {
          const parsed = parseTags(e);
          return parsed ? { id: e.id, title: parsed.title || "" } : null;
        })
        .filter((p): p is SsrProduct => !!p && !!p.title)
        .slice(0, 24);
    } catch {
      // Non-fatal: SSR product slice is best-effort.
    }

    // Vendors without a shop profile still get a vendor page when they have
    // listings — the client renders the filtered vendor view for them. With
    // no shop profile AND no listings, there is nothing to show.
    if (!shopEvent && ssrProducts.length === 0) {
      return { notFound: true };
    }

    // Platform seller profiles share their content with /stall/<slug>; use the
    // stall URL unless that stall redirects to a verified active custom domain.
    const canonicalSlug = identifier.startsWith("npub1") ? null : identifier;
    let canonicalUrl = canonicalSlug ? `/stall/${canonicalSlug}` : urlPath;
    if (canonicalSlug) {
      try {
        const membership = await getMembershipView(pubkey);
        const customDomainRedirect = await resolvePlatformStallRedirect({
          servedOnCustomDomain: !!customDomainHostFromHeader(
            context.req.headers["x-ss-custom-domain-host"]
          ),
          sellerHidden: membership.isHidden,
          pubkey,
          publicPath: "",
          rawQuery: "",
        });
        if (customDomainRedirect)
          canonicalUrl = `/marketplace/${canonicalSlug}`;
      } catch (error) {
        console.error("Marketplace canonical lookup failed:", error);
      }
    }
    const noindex = isThinSellerMarketplaceSlug(canonicalSlug || identifier);
    const productTitles = ssrProducts.map((p) => p.title);
    setPublicCatalogCacheHeaders(context.req, context.res);
    return {
      props: {
        ogMeta: shopEvent
          ? shopEventToOgMeta(shopEvent, canonicalUrl, productTitles)
          : ({
              ...DEFAULT_OG,
              title: ssrSellerName
                ? `${ssrSellerName} | Self-sown`
                : "Self-sown Stall",
              description: buildStallMetaDescription({
                about: ssrSellerAbout,
                shopName: ssrSellerName || canonicalSlug || undefined,
                productTitles,
              }),
              url: canonicalUrl,
            } as OgMetaProps),
        initialFocusedPubkey: pubkey,
        ssrSellerName,
        ssrSellerAbout,
        ssrProducts,
        noindex,
      },
    };
  } catch (error) {
    console.error("SSR OG fetch error for marketplace:", error);
  }

  return {
    props: {
      ogMeta: {
        ...DEFAULT_OG,
        title: "Self-sown Stall",
        description: buildStallMetaDescription({}),
        url: urlPath,
      },
      initialFocusedPubkey: "",
      ssrSellerName: "",
      ssrSellerAbout: "",
      ssrProducts: [],
      noindex: false,
    },
  };
};

export default function SellerView({
  focusedPubkey,
  setFocusedPubkey,
  selectedSection,
  setSelectedSection,
  ssrSellerName = "",
  ssrSellerAbout = "",
  ssrProducts = [],
  initialFocusedPubkey = "",
  noindex = false,
}: MarketplacePageProps) {
  // Seed the client focus from the SSR-resolved pubkey. The client-side
  // slug→pubkey resolution in MarketplacePage depends on the seller's profile
  // being present in the relay-loaded profile map, which vendors without a
  // kind:0 profile (or with relays still loading) never satisfy — leaving
  // focusedPubkey empty and the grid showing the full unfiltered marketplace
  // (other sellers' products). The server already resolved the pubkey
  // authoritatively, so trust it.
  useEffect(() => {
    if (initialFocusedPubkey && initialFocusedPubkey !== focusedPubkey) {
      setFocusedPubkey(initialFocusedPubkey);
      setSelectedSection("shop");
    }
  }, [
    initialFocusedPubkey,
    focusedPubkey,
    setFocusedPubkey,
    setSelectedSection,
  ]);

  const isSeller = !!(focusedPubkey || initialFocusedPubkey);
  return (
    <>
      {noindex && (
        <Head>
          <meta name="robots" content="noindex, follow" key="robots" />
        </Head>
      )}
      {isSeller && ssrSellerName ? (
        <h1 className="sr-only">{ssrSellerName} — Self-sown Stall</h1>
      ) : (
        <h1
          className={
            isSeller
              ? "sr-only"
              : "bg-white px-4 pt-24 text-3xl font-bold text-black sm:text-4xl"
          }
        >
          <span className="sr-only">
            Self-sown — local food &amp; artisan goods{" "}
          </span>
          Marketplace
        </h1>
      )}
      {/* SSR-rendered seller intro: in the initial HTML for crawlers and bots
          that don't execute JavaScript. Contains the seller description and
          crawlable listing links so search engines can index the stall's
          catalog from the first response. Hidden after JS hydrates since
          HomeFeed renders the full interactive product grid. */}
      {isSeller && ssrSellerName && (
        <section
          aria-label={`${ssrSellerName} products`}
          className="w-full border-b border-gray-100 bg-white px-4 pt-24 pb-6"
          suppressHydrationWarning
        >
          <div className="mx-auto max-w-6xl">
            <p className="text-base text-gray-700">{ssrSellerAbout}</p>
            {ssrProducts.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
                {ssrProducts.map((p) => (
                  <li key={p.id}>
                    <a
                      href={`/listing/${p.id}`}
                      className="text-sm font-medium text-blue-700 hover:underline"
                    >
                      {p.title}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
      <div
        className={joinClassNames(
          "flex min-h-screen flex-col bg-white",
          isSeller && "pt-20"
        )}
      >
        <HomeFeed
          focusedPubkey={focusedPubkey}
          setFocusedPubkey={setFocusedPubkey}
          selectedSection={selectedSection}
          setSelectedSection={setSelectedSection}
          ssrSellerName={ssrSellerName}
        />
      </div>
    </>
  );
}
