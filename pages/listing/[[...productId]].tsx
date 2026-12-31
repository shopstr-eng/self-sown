import { useState, useEffect, useContext, useMemo } from "react";
import { useRouter } from "next/router";
import { isOffTopicListingForSitemap } from "@/utils/seo/sitemap-listing-topic";
import parseTags, {
  ProductData,
} from "@/utils/parsers/product-parser-functions";
import { parseZapsnagNote } from "@/utils/parsers/zapsnag-parser";
import { ProductContext } from "../../utils/context/context";
import { nip19 } from "nostr-tools";
import {
  findProductBySlug,
  getListingSlug,
  type ListingSlugCandidate,
} from "@/utils/url-slugs";
import {
  eventMatchesListingIdentifier,
  getListingRouteIdentifier,
} from "@/utils/listing-identifiers";
import StorefrontThemeWrapper from "@/components/storefront/storefront-theme-wrapper";
import ProductListingView from "@/components/listing/product-listing-view";
import { GetServerSideProps } from "next";
import { OgMetaProps, DEFAULT_OG } from "@/components/og-head";
import {
  fetchProductByIdFromDb,
  fetchProductByDTagAndPubkey,
  fetchProductByListingSlug,
  fetchProductsByPubkeyFromDb,
  fetchShopProfileByPubkeyFromDb,
  fetchProfileByPubkeyFromDb,
} from "@/utils/db/db-service";
import { eventToProductOgMeta } from "@/utils/og/product-og";
import { NostrEvent } from "@/utils/types/types";
import { bindAffiliateRefToSeller } from "@/components/utility-components/affiliate-ref-tracker";
import { listingPathWithQuery } from "@/utils/listing-variant-query";
import { resolvePlatformStallRedirect } from "@/utils/storefront/stall-custom-domain-redirect";
import { getMembershipView } from "@/utils/pro/membership";
import { SITE_URL, customDomainHostFromHeader } from "@/utils/site-url";
import { setPublicCatalogCacheHeaders } from "@/utils/seo/public-cache-headers";
import {
  loadListingStorefrontChrome,
  type ListingStorefrontChrome,
} from "@/utils/listing-storefront-chrome";
import {
  DELETED_ACCOUNT_LABEL,
  isDeletedNostrProfile,
} from "@/utils/profile-display";

type ListingPageProps = {
  ogMeta: OgMetaProps;
  initialProductEvent: NostrEvent | null;
  ssrListingStorefrontChrome?: ListingStorefrontChrome | null;
  ssrListingHidesPlatformNav?: boolean;
  sellerAccountDeleted?: boolean;
};

type ResolvedListingState = {
  productData: ProductData;
  rawEvent: NostrEvent;
  isZapsnag: boolean;
};

async function listingSellerName(pubkey: string): Promise<string | undefined> {
  try {
    const shopEvent = await fetchShopProfileByPubkeyFromDb(pubkey);
    if (shopEvent?.content) {
      const shop = JSON.parse(shopEvent.content) as { name?: unknown };
      if (typeof shop.name === "string" && shop.name.trim()) {
        return shop.name.trim();
      }
    }
  } catch {
    // Fall through to the kind:0 profile name.
  }
  try {
    const profileEvent = await fetchProfileByPubkeyFromDb(pubkey);
    if (profileEvent?.content) {
      const profile = JSON.parse(profileEvent.content) as {
        display_name?: unknown;
        name?: unknown;
      };
      const name =
        (typeof profile.display_name === "string" && profile.display_name) ||
        (typeof profile.name === "string" && profile.name) ||
        "";
      if (name.trim()) return name.trim();
    }
  } catch {
    // JSON-LD falls back to the generic seller label.
  }
  return undefined;
}

async function listingSellerAccountDeleted(pubkey: string): Promise<boolean> {
  try {
    const profileEvent = await fetchProfileByPubkeyFromDb(pubkey);
    return isDeletedNostrProfile(profileEvent?.content);
  } catch {
    return false;
  }
}

function resolveListingStateFromEvent(
  event: NostrEvent | null | undefined
): ResolvedListingState | undefined {
  if (!event) {
    return;
  }

  if (event.kind === 1) {
    const productData = parseZapsnagNote(event);
    if (!productData) {
      return;
    }

    return {
      productData,
      rawEvent: event,
      isZapsnag: true,
    };
  }

  const productData = parseTags(event);
  if (!productData) {
    return;
  }

  return {
    productData,
    rawEvent: event,
    isZapsnag: false,
  };
}

const LISTING_FALLBACK: OgMetaProps = {
  ...DEFAULT_OG,
  title: "Self-sown Listing",
  description: "Check out this listing on Self-sown!",
};

const PLATFORM_ORIGIN = SITE_URL;

// Resolve the exact canonical URL this listing page settles on so the JSON-LD
// Product/Offer link matches the page's canonical link tag. That means the
// friendly title slug (the client redirects raw id/dTag/naddr routes to it) on
// the correct origin (the seller's custom domain when the request arrives via
// one, forwarded by proxy.ts as `x-ss-custom-domain-host`, else the platform).
async function resolveListingCanonicalUrl(
  event: NostrEvent,
  headers: { [key: string]: string | string[] | undefined }
): Promise<string> {
  const customHost = customDomainHostFromHeader(
    headers["x-ss-custom-domain-host"]
  );
  const origin = customHost ? `https://${customHost}` : PLATFORM_ORIGIN;
  const title = event.tags?.find((t) => t[0] === "title")?.[1] || "";
  const candidate: ListingSlugCandidate = {
    id: event.id,
    title,
    pubkey: event.pubkey,
  };

  // Disambiguate against the seller's other products (same set the stall page
  // uses) so the JSON-LD link matches the suffixed slug the client redirects
  // to when two of the seller's products slug to the same title. On the common
  // no-collision path the suffix isn't added, so this only affects the rare
  // duplicate-title case. Any DB hiccup falls back to the lone candidate (base
  // slug), which is already correct whenever there's no collision.
  let candidates: ListingSlugCandidate[] = [candidate];
  try {
    const siblings = await fetchProductsByPubkeyFromDb(event.pubkey);
    if (siblings.length > 0) {
      const mapped: ListingSlugCandidate[] = siblings.map((sibling) => ({
        id: sibling.id,
        title: sibling.tags?.find((t) => t[0] === "title")?.[1] || "",
        pubkey: sibling.pubkey,
      }));
      candidates = mapped.some((c) => c.id === candidate.id)
        ? mapped
        : [...mapped, candidate];
    }
  } catch (error) {
    console.error(
      "Failed to load seller products for listing canonical URL:",
      error
    );
  }

  const slug = getListingSlug(candidate, candidates);
  return `${origin}/listing/${slug}`;
}

/**
 * Platform-host product listings follow the SAME custom-domain policy as the
 * stall pages — a permanent redirect, not a canonical-only hint. The
 * duplicate-content/ranking-split problem is identical one level down, and
 * listing pages are intentionally reachable on custom domains (the proxy's
 * CUSTOM_DOMAIN_PLATFORM_PASSTHROUGH passes /listing/* through and this page
 * wraps itself in StorefrontThemeWrapper), so https://<domain>/listing/<id>
 * is a valid serving target. This also covers /stall/<slug>/listing/<x> on
 * the platform host: the next.config beforeFiles rewrite lands those requests
 * HERE (as ?_sf=<slug>), bypassing the [...stallPath] redirect entirely.
 *
 * The gate is inherited unchanged from resolvePlatformStallRedirect (verified
 * domain + live TLS certificate + seller not hidden + fail-open on lookup
 * errors); only the public path differs: /listing/<id> is NOT root-mapped on
 * a custom domain, so it carries over verbatim with no /stall/<slug> prefix
 * stripping. The internal ?_sf=<slug> stall-scope marker is dropped from the
 * redirect target — custom domains theme listing pages from the product's
 * seller, so the marker is meaningless there.
 */
async function resolvePlatformListingRedirect(args: {
  event: NostrEvent;
  identifier: string;
  headers: { [key: string]: string | string[] | undefined };
  rawUrl: string;
}): Promise<string | null> {
  const { event, identifier, headers, rawUrl } = args;
  const servedOnCustomDomain = !!customDomainHostFromHeader(
    headers["x-ss-custom-domain-host"]
  );
  // Already on the custom domain (or a self-host tenant) — never redirect
  // back onto ourselves, and skip the membership/domain lookups entirely.
  if (servedOnCustomDomain) return null;

  let sellerHidden: boolean;
  try {
    sellerHidden = (await getMembershipView(event.pubkey)).isHidden;
  } catch (error) {
    // Fail OPEN (no redirect): a membership-lookup blip must not take down
    // the platform listing page, which is still a perfectly good response.
    console.error(
      "Listing custom-domain redirect: membership lookup failed:",
      error
    );
    return null;
  }

  const qIdx = rawUrl.indexOf("?");
  const rawQuery = (qIdx >= 0 ? rawUrl.slice(qIdx + 1) : "")
    .split("&")
    .filter((part) => part && !part.startsWith("_sf="))
    .join("&");

  return resolvePlatformStallRedirect({
    servedOnCustomDomain: false,
    sellerHidden,
    pubkey: event.pubkey,
    publicPath: `/listing/${identifier}`,
    rawQuery,
  });
}

export const getServerSideProps: GetServerSideProps<ListingPageProps> = async (
  context
) => {
  const { productId } = context.query;
  const identifier = getListingRouteIdentifier(productId);

  if (!identifier) {
    // No listing identifier at all — this is a bare /listing/ URL with nothing
    // following it. Return a real 404 rather than a generic fallback page.
    return { notFound: true };
  }

  const urlPath = `/listing/${identifier}`;

  try {
    // Response for a resolved listing event: a permanent redirect to the
    // seller's live custom domain when the platform-host gate passes,
    // otherwise the normal SSR props with canonical OG/JSON-LD meta.
    const respondWithListing = async (event: NostrEvent) => {
      const redirectDest = await resolvePlatformListingRedirect({
        event,
        identifier,
        headers: context.req.headers,
        rawUrl: context.req.url ?? "",
      });
      if (redirectDest) {
        return {
          redirect: { destination: redirectDest, permanent: true },
        } as const;
      }
      // Off-topic listings (software, services, printables, pet gifts) stay
      // live in the marketplace but are kept out of search indexes, matching
      // their exclusion from the sitemap and RSS feed.
      const sellerAccountDeleted = await listingSellerAccountDeleted(
        event.pubkey
      );
      if (isOffTopicListingForSitemap(event.tags) || sellerAccountDeleted) {
        context.res.setHeader("X-Robots-Tag", "noindex, follow");
      }
      setPublicCatalogCacheHeaders(context.req, context.res);
      const ssrListingStorefrontChrome = await loadListingStorefrontChrome(
        event.pubkey
      );
      return {
        props: {
          ogMeta: eventToProductOgMeta(
            event,
            urlPath,
            await resolveListingCanonicalUrl(event, context.req.headers),
            sellerAccountDeleted
              ? DELETED_ACCOUNT_LABEL
              : await listingSellerName(event.pubkey),
            { sellerUnavailable: sellerAccountDeleted }
          ),
          initialProductEvent: event,
          ssrListingStorefrontChrome,
          ssrListingHidesPlatformNav: !!ssrListingStorefrontChrome,
          sellerAccountDeleted,
        },
      };
    };

    if (identifier.startsWith("naddr1")) {
      try {
        const decoded = nip19.decode(identifier);
        if (decoded.type === "naddr") {
          const event = await fetchProductByDTagAndPubkey(
            decoded.data.identifier,
            decoded.data.pubkey
          );
          if (event) {
            // `return await` so async throws stay inside this try/catch.
            return await respondWithListing(event);
          }
        }
      } catch {}
      // naddr decoded but no event found — this listing doesn't exist.
      return { notFound: true };
    }

    const eventById = await fetchProductByIdFromDb(identifier);
    if (eventById) {
      return await respondWithListing(eventById);
    }

    const eventBySlug = await fetchProductByListingSlug(identifier);
    if (eventBySlug) {
      return await respondWithListing(eventBySlug);
    }

    // Identifier provided but no matching listing in the DB — hard 404.
    return { notFound: true };
  } catch (error) {
    console.error("SSR OG fetch error for listing:", error);
  }

  return {
    props: {
      ogMeta: { ...LISTING_FALLBACK, url: urlPath },
      initialProductEvent: null,
      ssrListingStorefrontChrome: null,
      ssrListingHidesPlatformNav: false,
      sellerAccountDeleted: false,
    },
  };
};

const Listing = ({
  initialProductEvent,
  ssrListingStorefrontChrome = null,
  sellerAccountDeleted = false,
}: ListingPageProps) => {
  const router = useRouter();
  const seededListing = useMemo(
    () => resolveListingStateFromEvent(initialProductEvent),
    [initialProductEvent]
  );
  const [productData, setProductData] = useState<ProductData | undefined>(
    seededListing?.productData
  );
  const [isZapsnag, setIsZapsnag] = useState(seededListing?.isZapsnag ?? false);
  const [productIdString, setProductIdString] = useState("");
  const [rawEvent, setRawEvent] = useState<NostrEvent | undefined>(
    seededListing?.rawEvent
  );
  const [sfSellerPubkey, setSfSellerPubkey] = useState("");
  const [isListingNotFound, setIsListingNotFound] = useState(false);

  const productContext = useContext(ProductContext);

  // When the listing was opened via a stall-scoped URL
  // (e.g. /stall/<slug>/listing/<productSlug>, internally rewritten with
  // ?_sf=<slug>), eagerly resolve the shop pubkey + slug so the storefront
  // theme wraps the page even on direct loads / refreshes / shared links.
  useEffect(() => {
    if (!router.isReady) return;
    const sfParam = router.query._sf;
    const sfSlug = Array.isArray(sfParam) ? sfParam[0] : sfParam;
    if (!sfSlug) return;
    if (sfSellerPubkey) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/storefront/lookup?slug=${encodeURIComponent(sfSlug)}`
        );
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (data?.pubkey) {
            sessionStorage.setItem("sf_seller_pubkey", data.pubkey);
            sessionStorage.setItem("sf_shop_slug", sfSlug);
            setSfSellerPubkey(data.pubkey);
          }
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [router.isReady, router.query._sf, sfSellerPubkey]);

  useEffect(() => {
    if (router.isReady) {
      const { productId } = router.query;
      const resolvedProductId = getListingRouteIdentifier(productId);
      setProductIdString(resolvedProductId);
      if (!resolvedProductId) {
        router.push("/marketplace");
      }
    }
  }, [router, router.isReady, router.query.productId]);

  useEffect(() => {
    if (seededListing) {
      setProductData(seededListing.productData);
      setRawEvent(seededListing.rawEvent);
      setIsZapsnag(seededListing.isZapsnag);
    } else {
      setProductData(undefined);
      setRawEvent(undefined);
      setIsZapsnag(false);
    }
    setIsListingNotFound(false);
  }, [seededListing]);

  useEffect(() => {
    if (!router.isReady || !productIdString) {
      return;
    }

    if (productContext.isLoading || !productContext.productEvents) {
      setIsListingNotFound(false);
      return;
    }

    if (!productContext.isLoading && productContext.productEvents) {
      const allParsed = productContext.productEvents
        .filter((e: NostrEvent) => e.kind !== 1)
        .map((e: NostrEvent) => parseTags(e))
        .filter((p: ProductData | undefined): p is ProductData => !!p);

      let matchingEvent: NostrEvent | undefined;

      const slugMatch = findProductBySlug(productIdString, allParsed);
      if (slugMatch) {
        matchingEvent = productContext.productEvents.find(
          (e: NostrEvent) => e.id === slugMatch.id
        );
      }

      if (!matchingEvent) {
        matchingEvent = productContext.productEvents.find((event: NostrEvent) =>
          eventMatchesListingIdentifier(event, productIdString)
        );
      }

      if (matchingEvent) {
        if (sfSellerPubkey && matchingEvent.pubkey !== sfSellerPubkey) {
          setSfSellerPubkey("");
          sessionStorage.removeItem("sf_seller_pubkey");
          sessionStorage.removeItem("sf_shop_slug");
          localStorage.removeItem("sf_seller_pubkey");
          localStorage.removeItem("sf_shop_slug");
        }
        // Bind any pending `?ref=CODE` to the actual product seller now that
        // we know who they are. This catches direct listing visits (including
        // from custom domains) where the affiliate tracker only had the
        // wildcard slot to work with at first paint.
        bindAffiliateRefToSeller(matchingEvent.pubkey, router.asPath);
        // Also seed sf_seller_pubkey so the cart / checkout pick up the
        // seller for per-seller cookie + affiliate lookups.
        try {
          if (typeof window !== "undefined" && window.sessionStorage) {
            const existing = window.sessionStorage.getItem("sf_seller_pubkey");
            if (!existing) {
              window.sessionStorage.setItem(
                "sf_seller_pubkey",
                matchingEvent.pubkey
              );
            }
          }
        } catch {
          // sessionStorage unavailable; ignore.
        }
        const resolvedListing = resolveListingStateFromEvent(matchingEvent);
        if (resolvedListing) {
          setRawEvent(resolvedListing.rawEvent);
          setProductData(resolvedListing.productData);
          setIsZapsnag(resolvedListing.isZapsnag);
          setIsListingNotFound(false);
          return;
        }

        setRawEvent(matchingEvent);
        setProductData(undefined);
        setIsZapsnag(false);
        setIsListingNotFound(!seededListing);
      } else if (!seededListing && productContext.productEvents.length > 0) {
        setRawEvent(undefined);
        setProductData(undefined);
        setIsZapsnag(false);
        setIsListingNotFound(true);
      }
    }
  }, [
    productContext.isLoading,
    productContext.productEvents,
    productIdString,
    router,
    router.isReady,
    seededListing,
    sfSellerPubkey,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      !productIdString ||
      !productData ||
      isZapsnag ||
      productContext.isLoading
    ) {
      return;
    }

    const allParsed = productContext.productEvents
      .filter((event: NostrEvent) => event.kind !== 1)
      .map((event: NostrEvent) => parseTags(event))
      .filter(
        (parsed: ProductData | undefined): parsed is ProductData => !!parsed
      );

    if (
      rawEvent &&
      rawEvent.kind !== 1 &&
      !allParsed.some((parsed: ProductData) => parsed.id === rawEvent.id)
    ) {
      const parsedRawEvent = parseTags(rawEvent);
      if (parsedRawEvent) {
        allParsed.push(parsedRawEvent);
      }
    }

    const canonicalSlug = getListingSlug(productData, allParsed);
    if (canonicalSlug && productIdString !== canonicalSlug) {
      const sfParam = router.query._sf;
      const sfSlug = Array.isArray(sfParam) ? sfParam[0] : sfParam;
      const target = sfSlug
        ? `/stall/${sfSlug}/listing/${canonicalSlug}`
        : `/listing/${canonicalSlug}`;
      router.replace(listingPathWithQuery(target, router.asPath), undefined, {
        shallow: true,
      });
    }
  }, [
    productContext.isLoading,
    productContext.productEvents,
    productData,
    productIdString,
    rawEvent,
    router,
    router.asPath,
    router.isReady,
    isZapsnag,
  ]);

  const sellerPubkey = productData?.pubkey || "";

  const view = (
    <ProductListingView
      productData={productData}
      rawEvent={rawEvent}
      isZapsnag={isZapsnag}
      isListingNotFound={isListingNotFound}
      sellerAccountDeleted={sellerAccountDeleted}
    />
  );

  if (sellerPubkey) {
    return (
      <StorefrontThemeWrapper
        sellerPubkey={sellerPubkey}
        renderChrome={true}
        initialChrome={ssrListingStorefrontChrome}
      >
        {view}
      </StorefrontThemeWrapper>
    );
  }

  return view;
};

export default Listing;
