import { publicView } from "@/utils/calendar/store";
import { useCallback, useContext } from "react";
import { useRouter } from "next/router";
import { ShopMapContext } from "@/utils/context/context";
import StorefrontLayout, {
  type SsrProductSummary,
} from "@/components/storefront/storefront-layout";
import StorefrontLoadError from "@/components/storefront/storefront-load-error";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import { useStorefrontLookup } from "@/utils/storefront/use-storefront-lookup";
import { matchShopSlug } from "@/utils/storefront/match-shop-slug";
import { GetServerSideProps } from "next";
import { OgMetaProps, DEFAULT_OG } from "@/components/og-head";
import {
  fetchShopPubkeyBySlug,
  fetchShopProfileByPubkeyFromDb,
  fetchProfileByPubkeyFromDb,
  fetchProductByDTagAndPubkey,
} from "@/utils/db/db-service";
import {
  correctKnownStallCopy,
  resolveStallBranding,
  buildStallMetaTitle,
  buildStallDocumentTitle,
  buildStallOgMeta,
  buildStallMetaDescription,
} from "@/utils/storefront/stall-branding";
import { setPublicCatalogCacheHeaders } from "@/utils/seo/public-cache-headers";
import { getMembershipView } from "@/utils/pro/membership";
import { eventToProductOgMeta } from "@/utils/og/product-og";
import { buildUcpCatalog } from "@/utils/ucp/catalog";
import {
  fetchSsrStallCatalog,
  toSsrSummary,
} from "@/utils/storefront/ssr-products";
import {
  buildItemListJsonLd,
  buildStallStoreIdentityJsonLd,
} from "@/utils/geo/product-jsonld";
import { tryWriteAgentNotFound } from "@/utils/api/agent-error";
import {
  SITE_URL,
  originFromHostHeader,
  customDomainHostFromHeader,
} from "@/utils/site-url";
import { resolvePlatformStallRedirect } from "@/utils/storefront/stall-custom-domain-redirect";
import { markStorefrontUnavailable } from "@/utils/storefront/unavailable";

type ShopPageProps = {
  ogMeta: OgMetaProps;
  shopPubkey: string;
  ssrShopName: string;
  ssrShopAbout: string;
  ssrStoreUrl: string;
  calendar?: Awaited<ReturnType<typeof publicView>>;
  ssrProducts: SsrProductSummary[];
  unavailable?: boolean;
};

export const getServerSideProps: GetServerSideProps<ShopPageProps> = async (
  context
) => {
  const { slug } = context.query;
  const shopSlug = typeof slug === "string" ? slug : "";

  // Resolve the origin + canonical path this stall page actually settles on so
  // structured-data links match the page's canonical link tag. When the request
  // arrives via a seller custom domain the proxy forwards the original host +
  // public path (e.g. "https://farmer.com/"); otherwise it's the platform stall
  // URL. Mirrors the canonical logic in DynamicHead.
  const rawHost = context.req.headers["x-ss-custom-domain-host"];
  const customHost = customDomainHostFromHeader(rawHost);
  const rawOriginalPath = context.req.headers["x-ss-original-path"];
  const originalPath =
    typeof rawOriginalPath === "string" ? rawOriginalPath : "";
  // Scheme/port must match the serving origin (loopback self-host → http,
  // non-default ports preserved) so SSR JSON-LD/canonical URLs agree with
  // the RFC 9728 metadata origin.
  const stallOrigin = customHost ? originFromHostHeader(rawHost) : SITE_URL;
  const stallPath = customHost ? originalPath || "/" : `/stall/${shopSlug}`;
  const canonicalStallUrl = `${stallOrigin}${stallPath === "/" ? "" : stallPath}`;

  // Raw query string (no leading "?") so a platform→custom-domain redirect
  // preserves it verbatim.
  const stallQIdx = (context.req.url ?? "").indexOf("?");
  const stallRawQuery =
    stallQIdx >= 0 ? (context.req.url ?? "").slice(stallQIdx + 1) : "";

  // Content-negotiated 404: agents asking for markdown/JSON get a structured
  // body with discovery hints (on custom domains the message names the public
  // path, not the internal /stall/* rewrite); browsers fall through to the
  // standard HTML 404 page.
  const stallNotFound = () => {
    const notFoundPath = customHost
      ? originalPath || "/"
      : `/stall/${shopSlug}`;
    if (tryWriteAgentNotFound(context.req, context.res, notFoundPath)) {
      return { props: {} as ShopPageProps };
    }
    return { notFound: true } as const;
  };

  if (!shopSlug) {
    return {
      props: {
        ogMeta: DEFAULT_OG,
        shopPubkey: "",
        ssrShopName: "",
        ssrShopAbout: "",
        ssrStoreUrl: "",
        ssrProducts: [],
      },
    };
  }

  try {
    let pubkey: string | null;
    try {
      pubkey = await fetchShopPubkeyBySlug(shopSlug);
    } catch (error) {
      console.error("SSR stall slug lookup failed:", error);
      markStorefrontUnavailable(context.res);
      return {
        props: {
          ogMeta: {
            ...DEFAULT_OG,
            title: "Self-sown Stall",
            description: buildStallMetaDescription({ shopName: shopSlug }),
            url: `/stall/${shopSlug}`,
          },
          shopPubkey: "",
          ssrShopName: "",
          ssrShopAbout: "",
          ssrStoreUrl: "",
          ssrProducts: [],
          unavailable: true,
        },
      };
    }
    if (pubkey) {
      // Stall branding is free; membership only affects the paid switches and
      // the custom-domain redirect.
      const membership = await getMembershipView(pubkey);

      // Platform-host visits to a seller with a verified custom domain get a
      // permanent redirect to that domain so search ranking consolidates on
      // ONE host instead of splitting between it and /stall/<slug>. Runs
      // before the catalog/profile fetches below — a redirected request needs
      // none of that work.
      const redirectDest = await resolvePlatformStallRedirect({
        servedOnCustomDomain: !!customHost,
        sellerHidden: membership.isHidden,
        pubkey,
        publicPath: "",
        rawQuery: stallRawQuery,
      });
      if (redirectDest) {
        return { redirect: { destination: redirectDest, permanent: true } };
      }

      const [shopEvent, profileEvent, calendar] = await Promise.all([
        fetchShopProfileByPubkeyFromDb(pubkey),
        fetchProfileByPubkeyFromDb(pubkey),
        publicView(pubkey).catch(() => null),
      ]);

      // Always extract shop name/about for SSR content (crawlers + bots)
      let ssrShopName = "";
      let ssrShopAbout = "";
      if (shopEvent) {
        try {
          const c = JSON.parse(shopEvent.content);
          ssrShopName = c.name || "";
          ssrShopAbout = correctKnownStallCopy(c.about || "");
        } catch {}
      }
      if ((!ssrShopName || !ssrShopAbout) && profileEvent) {
        try {
          const c = JSON.parse(profileEvent.content);
          if (!ssrShopName) ssrShopName = c.display_name || c.name || "";
          if (!ssrShopAbout)
            ssrShopAbout = correctKnownStallCopy(c.about || "");
        } catch {}
      }

      // Bounded product fetch shared by every branch below: the crawler-facing
      // ItemList (Pro) and the SSR text block's product names/prices (all
      // sellers). Same helper the subpages use, so homepage and subpages emit
      // identical pre-hydration text; failure degrades to empty lists.
      const { productEvents, catalogProducts, ssrProducts } =
        await fetchSsrStallCatalog(
          pubkey,
          customHost ? stallOrigin : undefined
        );

      if (shopEvent) {
        const content = JSON.parse(shopEvent.content);
        let profileContent: Record<string, unknown> | null = null;
        if (profileEvent) {
          try {
            profileContent = JSON.parse(profileEvent.content);
          } catch {
            profileContent = null;
          }
        }

        // Resolved Pro branding, shared by the product-landing branch and the
        // standard Pro branch below so BOTH feed the same Store identity
        // builder (buildStallStoreIdentityJsonLd) with the same inputs.
        const branding = resolveStallBranding(content, profileContent);

        // When this Pro seller serves a single product at their storefront
        // root, emit that product's OG meta so social/crawler previews show
        // the product (not the generic stall). The URL stays at the stall root.
        const sf = content?.storefront;
        if (
          sf?.landingPageMode === "product" &&
          typeof sf?.landingProductDTag === "string" &&
          sf.landingProductDTag
        ) {
          try {
            const productEvent = await fetchProductByDTagAndPubkey(
              sf.landingProductDTag,
              pubkey
            );
            if (productEvent) {
              const baseOg = eventToProductOgMeta(
                productEvent,
                `/stall/${shopSlug}`,
                canonicalStallUrl,
                branding.shopName || ssrShopName
              );
              // Add the seller Store node alongside the Product node — the
              // SAME builder + inputs as the standard Pro root below, so the
              // two branches can't drift apart.
              // The root serves just this one product, so the SSR text block
              // should too (its summary keeps the catalog's friendly slug).
              const landingIdx = productEvents.findIndex(
                (e) => e.id === productEvent.id
              );
              const landingSsrProducts =
                landingIdx >= 0 && ssrProducts[landingIdx]
                  ? [ssrProducts[landingIdx]]
                  : buildUcpCatalog(
                      [productEvent],
                      customHost ? { sellerOrigin: stallOrigin } : {}
                    ).map(toSsrSummary);
              setPublicCatalogCacheHeaders(context.req, context.res);
              return {
                props: {
                  // The product is served AT the stall root, so its canonical
                  // (and thus JSON-LD) URL is the stall URL, not /listing/...
                  ogMeta: {
                    ...baseOg,
                    documentTitle: buildStallDocumentTitle(ssrShopName),
                    jsonLd: [
                      buildStallStoreIdentityJsonLd({
                        url: canonicalStallUrl,
                        branding,
                        ssrShopName,
                        ssrShopAbout,
                        nameFallback: shopSlug,
                        pubkey,
                      }),
                      ...(baseOg.jsonLd ?? []),
                    ],
                  },
                  shopPubkey: pubkey,
                  calendar,
                  ssrShopName,
                  ssrShopAbout,
                  ssrStoreUrl: canonicalStallUrl,
                  ssrProducts: landingSsrProducts,
                },
              };
            }
          } catch (err) {
            console.error("SSR product OG fetch error for stall root:", err);
          }
        }

        const title = buildStallMetaTitle({
          shopName: branding.shopName,
          metaTitle: branding.seo?.metaTitle,
        });

        // schema.org ItemList of the storefront's products so crawlers + AI
        // shopping agents can discover the stall's catalog from the SSR HTML,
        // plus a Store node identifying the SELLER (their name/about/image and
        // Nostr identity) — the custom-domain counterpart of the platform's
        // Organization node. Bounded fetch (no full feed); failure never
        // breaks the stall OG meta.
        let jsonLd: Record<string, unknown>[] | undefined;
        try {
          const sellerNode = buildStallStoreIdentityJsonLd({
            url: canonicalStallUrl,
            branding,
            ssrShopName,
            ssrShopAbout,
            nameFallback: title,
            pubkey,
          });
          if (catalogProducts.length > 0) {
            jsonLd = [
              sellerNode,
              buildItemListJsonLd(catalogProducts, {
                url: canonicalStallUrl,
                name: title,
              }),
            ];
          } else {
            jsonLd = [sellerNode];
          }
        } catch (err) {
          console.error("SSR ItemList build error for stall:", err);
        }

        setPublicCatalogCacheHeaders(context.req, context.res);
        return {
          props: {
            ogMeta: {
              ...buildStallOgMeta({
                branding,
                title,
                url: `/stall/${shopSlug}`,
                keywordSeed: shopSlug,
                productTitles: ssrProducts.map((p) => p.title),
              }),
              documentTitle: buildStallDocumentTitle(ssrShopName),
              ...(jsonLd ? { jsonLd } : {}),
            },
            shopPubkey: pubkey,
            calendar,
            ssrShopName: branding.shopName || ssrShopName,
            ssrShopAbout: branding.about || ssrShopAbout,
            ssrStoreUrl: canonicalStallUrl,
            ssrProducts,
          },
        };
      }
      // Non-Pro sellers: still emit unique per-seller metadata so search engines
      // can distinguish stalls from each other (title/description based on the
      // resolved shop name/about rather than generic placeholder copy), plus a
      // minimal Store identity node so every stall keeps basic structured data.
      // Store identity is NOT a Pro perk — the pre-hydration block used to emit
      // it for all stalls; the Pro-only extras are the ItemList catalog and
      // product-as-landing Product node, which stay behind the gate above.
      let identityJsonLd: Record<string, unknown> | undefined;
      try {
        identityJsonLd = buildStallStoreIdentityJsonLd({
          url: canonicalStallUrl,
          ssrShopName,
          ssrShopAbout,
          nameFallback: shopSlug,
          pubkey,
        });
      } catch (err) {
        console.error("SSR Store identity build error for stall:", err);
      }
      setPublicCatalogCacheHeaders(context.req, context.res);
      return {
        props: {
          ogMeta: {
            ...DEFAULT_OG,
            title: buildStallDocumentTitle(ssrShopName),
            description: buildStallMetaDescription({
              about: ssrShopAbout,
              shopName: ssrShopName || shopSlug,
              productTitles: ssrProducts.map((p) => p.title),
            }),
            url: `/stall/${shopSlug}`,
            ...(identityJsonLd ? { jsonLd: [identityJsonLd] } : {}),
          },
          shopPubkey: pubkey,
          calendar,
          ssrShopName,
          ssrShopAbout,
          ssrStoreUrl: canonicalStallUrl,
          ssrProducts,
        },
      };
    }
    // Slug found no matching pubkey — this stall doesn't exist.
    return stallNotFound();
  } catch (error) {
    console.error("SSR OG fetch error for shop:", error);
  }

  return {
    props: {
      ogMeta: {
        ...DEFAULT_OG,
        title: "Self-sown Stall",
        description: buildStallMetaDescription({ shopName: shopSlug }),
        url: `/stall/${shopSlug}`,
      },
      shopPubkey: "",
      ssrShopName: "",
      ssrShopAbout: "",
      ssrStoreUrl: "",
      ssrProducts: [],
    },
  };
};

export default function ShopPage({
  shopPubkey: ssrShopPubkey,
  ssrShopName,
  ssrShopAbout,
  ssrStoreUrl,
  ssrProducts,
  calendar,
  unavailable,
}: ShopPageProps) {
  const router = useRouter();
  const { slug } = router.query;
  const slugStr = typeof slug === "string" ? slug : "";
  const shopMapContext = useContext(ShopMapContext);

  const resolveLocal = useCallback(
    () => matchShopSlug(shopMapContext.shopData, slugStr),
    [shopMapContext.shopData, slugStr]
  );

  const { state, retry } = useStorefrontLookup({
    kind: "slug",
    value: slugStr,
    ssrPubkey: ssrShopPubkey,
    resolveLocal,
    localPending: shopMapContext.isLoading,
    ready: router.isReady,
  });

  if (state.phase === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center pt-20">
        <SelfSownSpinner />
      </div>
    );
  }

  if (unavailable || state.phase === "error") {
    return (
      <StorefrontLoadError
        onRetry={unavailable ? () => router.reload() : retry}
        label="stall"
      />
    );
  }

  if (state.phase === "not_found") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center pt-20">
        <h1 className="text-3xl font-bold">Stall Not Found</h1>
        <p className="mt-4 text-gray-500">
          This shop doesn&apos;t exist or hasn&apos;t been set up yet.
        </p>
        <a
          href="/marketplace"
          className="bg-primary-green mt-6 rounded-lg px-6 py-3 font-bold text-white transition-transform hover:-translate-y-0.5"
        >
          Browse Marketplace
        </a>
      </div>
    );
  }

  return (
    <StorefrontLayout
      shopPubkey={state.pubkey}
      ssrShopName={ssrShopName}
      ssrShopAbout={ssrShopAbout}
      ssrStoreUrl={ssrStoreUrl || undefined}
      ssrProducts={ssrProducts}
      calendar={calendar}
    />
  );
}
