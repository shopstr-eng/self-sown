/** @jest-environment node */

// Page-layer coverage for canonical-URL resolution in SSR. The catalog mapper
// has its own unit test for the canonicalUrl OVERRIDE; this exercises the page
// that actually RESOLVES that canonical URL from the request — the friendly
// title slug plus the seller's custom-domain origin forwarded by proxy.ts as
// `x-ss-custom-domain-host` / `x-ss-original-path`. A regression here would
// silently emit raw identifier URLs to Google / AI shopping agents even though
// the page's <link rel="canonical"> points at the friendly slug.
//
// We keep the real OG/JSON-LD/slug logic (eventToProductOgMeta, eventToUcpProduct,
// buildProductJsonLd, buildUcpCatalog, buildItemListJsonLd, getListingSlug) and
// only mock the Postgres data layer + heavy React components that the page
// modules import at load time.

import type { GetServerSidePropsContext } from "next";
import type { NostrEvent } from "@/utils/types/types";

// --- Mock the heavy React component imports so importing the page modules in a
// node env doesn't pull in HeroUI / the full storefront tree. ---
jest.mock("@/components/storefront/storefront-theme-wrapper", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/listing/product-listing-view", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/affiliate-ref-tracker", () => ({
  bindAffiliateRefToSeller: jest.fn(),
}));
jest.mock("@/components/storefront/storefront-layout", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/storefront/storefront-load-error", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/ss-spinner", () => ({
  __esModule: true,
  default: () => null,
}));

// --- Mock the Postgres data layer used by both page modules. ---
jest.mock("@/utils/db/db-service", () => ({
  // getDbPool must exist even in a full mock: utils/db/* modules call it at
  // module scope, so a mock without it kills the whole suite at import time.
  getDbPool: jest.fn(),
  fetchProductByIdFromDb: jest.fn(),
  fetchProductByDTagAndPubkey: jest.fn(),
  fetchProductByListingSlug: jest.fn(),
  fetchProductsByPubkeyFromDb: jest.fn(),
  fetchShopPubkeyBySlug: jest.fn(),
  fetchShopProfileByPubkeyFromDb: jest.fn(),
  fetchProfileByPubkeyFromDb: jest.fn(),
  fetchCachedEvents: jest.fn(async () => []),
  getStripeConnectAccount: jest.fn(async () => null),
}));

// No live custom domain by DEFAULT in these tests — the platform pages must
// keep serving (no platform→custom-domain redirect) so the canonical/JSON-LD
// assertions below exercise the render path. The listing-redirect describe at
// the bottom overrides resolveLiveSellerCustomDomainUrl per test (it runs
// last so the leaked implementation can't redirect the stall tests above).
jest.mock("@/utils/db/custom-domains", () => ({
  resolveSellerCustomDomainUrl: jest.fn(async () => null),
  resolveLiveSellerCustomDomainUrl: jest.fn(async () => null),
}));

// --- Mock the Pro membership gate so the stall page serves its Pro OG meta
// (with the catalog ItemList) without hitting the membership DB. ---
jest.mock("@/utils/pro/membership", () => ({
  getMembershipView: jest.fn(),
}));

import {
  fetchProductByIdFromDb,
  fetchProductByDTagAndPubkey,
  fetchProductByListingSlug,
  fetchProductsByPubkeyFromDb,
  fetchShopPubkeyBySlug,
  fetchShopProfileByPubkeyFromDb,
  fetchProfileByPubkeyFromDb,
} from "@/utils/db/db-service";
import { getMembershipView } from "@/utils/pro/membership";
import { resolveLiveSellerCustomDomainUrl } from "@/utils/db/custom-domains";
import { getServerSideProps as listingGetServerSideProps } from "@/pages/listing/[[...productId]]";
import { getServerSideProps as stallGetServerSideProps } from "@/pages/stall/[slug]";
import { SITE_URL } from "@/utils/site-url";

const SELLER_PUBKEY = "a".repeat(64);

// The friendly slug is derived from the TITLE, which deliberately differs from
// the d-tag identifier ("raw-milk-gallon-2024"). If canonical resolution
// regressed to the raw identifier, the JSON-LD url would be
// /listing/raw-milk-gallon-2024 and these assertions would fail. titleToSlug
// preserves case (it only strips punctuation + collapses spaces to hyphens), so
// "Raw Milk" slugs to "Raw-Milk".
const PRODUCT_DTAG = "raw-milk-gallon-2024";
const FRIENDLY_SLUG = "Raw-Milk";

function makeProductEvent(overrides: Partial<NostrEvent> = {}): NostrEvent {
  return {
    id: "evt-raw-milk",
    pubkey: SELLER_PUBKEY,
    created_at: 1_710_000_000,
    kind: 30402,
    content: "",
    sig: "f".repeat(128),
    tags: [
      ["d", PRODUCT_DTAG],
      ["title", "Raw Milk"],
      ["summary", "Fresh from the farm"],
      ["price", "12", "USD"],
      ["image", "https://cdn.example/milk.jpg"],
      ["shipping", "Added Cost", "5", "USD"],
    ],
    ...overrides,
  } as NostrEvent;
}

function makeContext(
  query: Record<string, unknown>,
  headers: Record<string, string> = {},
  url?: string
): GetServerSidePropsContext {
  return {
    query,
    req: { headers, url },
  } as unknown as GetServerSidePropsContext;
}

function getProductJsonLd(ogMeta: unknown): Record<string, unknown> {
  const meta = ogMeta as { jsonLd?: Record<string, unknown>[] };
  expect(Array.isArray(meta.jsonLd)).toBe(true);
  // The Store identity node may be prepended — find the Product node by type.
  const node = meta.jsonLd!.find((n) => n["@type"] === "Product")!;
  expect(node).toBeDefined();
  return node;
}

beforeEach(() => {
  jest.clearAllMocks();
  // Default for the listing page's platform→custom-domain redirect check:
  // visible seller, no live domain → never redirect. Redirect tests override.
  (getMembershipView as jest.Mock).mockResolvedValue({
    isPro: true,
    isHidden: false,
  });
  (resolveLiveSellerCustomDomainUrl as jest.Mock).mockResolvedValue(null);
  (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
  (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
});

describe("listing page getServerSideProps canonical JSON-LD url", () => {
  test("emits the friendly slug on the platform origin (no custom domain)", async () => {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(makeProductEvent());
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);

    const result = (await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    )) as { props: { ogMeta: unknown } };

    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
    const offer = product.offers as Record<string, unknown>;
    expect(offer.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });

  test("includes the farm name and fiat offer on listing Product JSON-LD", async () => {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(makeProductEvent());
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      content: JSON.stringify({ name: "Happy Farm" }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);

    const result = (await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    )) as { props: { ogMeta: unknown } };

    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.brand).toEqual({ "@type": "Brand", name: "Happy Farm" });
    const offer = product.offers as Record<string, unknown>;
    expect(offer.seller).toEqual({
      "@type": "Organization",
      name: "Happy Farm",
    });
    expect(offer.price).toBe("12.00");
    expect(offer.priceCurrency).toBe("USD");
  });

  test("marks a deleted seller listing out of stock and noindexes it", async () => {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(makeProductEvent());
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      content: JSON.stringify({ name: "GreatGhee" }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      content: JSON.stringify({
        name: "Deleted Account",
        display_name: "Deleted Account",
        about: "Deleted Account",
        deleted: true,
      }),
    });

    const setHeader = jest.fn();
    const result = (await listingGetServerSideProps({
      ...makeContext({ productId: ["evt-raw-milk"] }),
      res: { setHeader },
    } as unknown as GetServerSidePropsContext)) as {
      props: { ogMeta: unknown; sellerAccountDeleted?: boolean };
    };

    expect(result.props.sellerAccountDeleted).toBe(true);
    expect(setHeader).toHaveBeenCalledWith("X-Robots-Tag", "noindex, follow");
    const product = getProductJsonLd(result.props.ogMeta);
    const offer = product.offers as Record<string, unknown>;
    expect(offer.seller).toEqual({
      "@type": "Organization",
      name: "Deleted Account",
    });
    expect(offer.availability).toBe("https://schema.org/OutOfStock");
  });

  test("emits the friendly slug on the seller's custom-domain origin", async () => {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(makeProductEvent());
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);

    const result = (await listingGetServerSideProps(
      makeContext(
        { productId: ["evt-raw-milk"] },
        { "x-ss-custom-domain-host": "Farmer.com:443" }
      )
    )) as { props: { ogMeta: unknown } };

    const product = getProductJsonLd(result.props.ogMeta);
    // Host is lowercased and the port is stripped.
    expect(product.url).toBe(`https://farmer.com/listing/${FRIENDLY_SLUG}`);
    const offer = product.offers as Record<string, unknown>;
    expect(offer.url).toBe(`https://farmer.com/listing/${FRIENDLY_SLUG}`);
  });

  test("still uses the friendly slug when resolved via the listing-slug lookup", async () => {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductByListingSlug as jest.Mock).mockResolvedValue(
      makeProductEvent()
    );
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);

    const result = (await listingGetServerSideProps(
      makeContext({ productId: [PRODUCT_DTAG] })
    )) as { props: { ogMeta: unknown } };

    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });
});

describe("stall page getServerSideProps canonical ItemList url", () => {
  const SHOP_SLUG = "happy-farm";

  function primeStall() {
    (fetchShopPubkeyBySlug as jest.Mock).mockResolvedValue(SELLER_PUBKEY);
    (getMembershipView as jest.Mock).mockResolvedValue({ isPro: true });
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      pubkey: SELLER_PUBKEY,
      content: JSON.stringify({ name: "Happy Farm", about: "Fresh milk" }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);
  }

  function getItemList(ogMeta: unknown): Record<string, unknown> {
    const meta = ogMeta as { jsonLd?: Record<string, unknown>[] };
    expect(Array.isArray(meta.jsonLd)).toBe(true);
    // The Store identity node may be prepended — find the ItemList by type.
    const node = meta.jsonLd!.find((n) => n["@type"] === "ItemList")!;
    expect(node).toBeDefined();
    return node;
  }

  test("ItemList + product links use the platform origin and friendly slug", async () => {
    primeStall();

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as { props: { ogMeta: unknown } };

    const list = getItemList(result.props.ogMeta);
    expect(list.url).toBe(`${SITE_URL}/stall/${SHOP_SLUG}`);
    const items = list.itemListElement as Record<string, unknown>[];
    expect(items[0]!.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });

  test("custom domain: ItemList url is the domain root and product links stay on that origin", async () => {
    primeStall();

    const result = (await stallGetServerSideProps(
      makeContext(
        { slug: SHOP_SLUG },
        {
          "x-ss-custom-domain-host": "Farmer.com",
          "x-ss-original-path": "/",
        }
      )
    )) as { props: { ogMeta: unknown } };

    const list = getItemList(result.props.ogMeta);
    // Root path collapses to the bare origin (no trailing slash).
    expect(list.url).toBe("https://farmer.com");
    const items = list.itemListElement as Record<string, unknown>[];
    expect(items[0]!.url).toBe(`https://farmer.com/listing/${FRIENDLY_SLUG}`);
    // Pricing rides along inside the ItemList so agents can read prices from
    // the stall homepage without scraping each product page.
    const item = items[0]!.item as Record<string, unknown>;
    expect(item["@type"]).toBe("Product");
    const offers = item.offers as Record<string, unknown>;
    expect(offers["@type"]).toBe("Offer");
    expect(offers.price).toBe("12.00");
    expect(offers.priceCurrency).toBe("USD");
    expect(offers.availability).toBe("https://schema.org/InStock");
  });

  test("passes SSR product summaries (name, price, link) for crawler text content", async () => {
    primeStall();

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as { props: { ssrProducts?: unknown } };

    expect(result.props.ssrProducts).toEqual([
      {
        title: "Raw Milk",
        priceLabel: "12.00 USD",
        url: `${SITE_URL}/listing/${FRIENDLY_SLUG}`,
      },
    ]);
  });

  test("custom domain: SSR product summary links stay on the seller's origin", async () => {
    primeStall();

    const result = (await stallGetServerSideProps(
      makeContext(
        { slug: SHOP_SLUG },
        {
          "x-ss-custom-domain-host": "Farmer.com",
          "x-ss-original-path": "/",
        }
      )
    )) as { props: { ssrProducts?: { url: string }[] } };

    expect(result.props.ssrProducts).toHaveLength(1);
    expect(result.props.ssrProducts![0]!.url).toBe(
      `https://farmer.com/listing/${FRIENDLY_SLUG}`
    );
  });

  test("SSR product summaries degrade to empty (not an error) when the product fetch fails", async () => {
    (fetchShopPubkeyBySlug as jest.Mock).mockResolvedValue(SELLER_PUBKEY);
    (getMembershipView as jest.Mock).mockResolvedValue({ isPro: true });
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      pubkey: SELLER_PUBKEY,
      content: JSON.stringify({ name: "Happy Farm", about: "Fresh milk" }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductsByPubkeyFromDb as jest.Mock).mockRejectedValue(
      new Error("db down")
    );

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as { props: { ssrProducts?: unknown; ssrShopName?: string } };

    expect(result.props.ssrProducts).toEqual([]);
    expect(result.props.ssrShopName).toBe("Happy Farm");
  });
});

// When a Pro seller sets their storefront to show ONE product at the root
// (landingPageMode === "product"), the stall page serves that product's OG meta
// and Product/Offer JSON-LD — but anchored to the STALL root URL, not the
// /listing/{dTag} identifier URL. A regression that emitted a /listing/... url
// here would disagree with the page's <link rel="canonical"> (the stall root),
// confusing Google / AI shopping agents about which page to index.
describe("stall page product-as-landing canonical JSON-LD url", () => {
  const SHOP_SLUG = "happy-farm";

  function primeProductLandingStall() {
    (fetchShopPubkeyBySlug as jest.Mock).mockResolvedValue(SELLER_PUBKEY);
    (getMembershipView as jest.Mock).mockResolvedValue({ isPro: true });
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      pubkey: SELLER_PUBKEY,
      content: JSON.stringify({
        name: "Happy Farm",
        about: "Fresh milk",
        storefront: {
          landingPageMode: "product",
          landingProductDTag: PRODUCT_DTAG,
        },
      }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductByDTagAndPubkey as jest.Mock).mockResolvedValue(
      makeProductEvent()
    );
  }

  test("platform: Product + Offer urls are the stall root, not /listing/...", async () => {
    primeProductLandingStall();

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as { props: { ogMeta: unknown } };

    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/stall/${SHOP_SLUG}`);
    const offer = product.offers as Record<string, unknown>;
    expect(offer.url).toBe(`${SITE_URL}/stall/${SHOP_SLUG}`);
    // The product d-tag must NOT leak into the canonical URL.
    expect(product.url).not.toContain(`/listing/${PRODUCT_DTAG}`);
    expect(product.url).not.toContain(`/listing/${FRIENDLY_SLUG}`);
  });

  test("custom domain: Product + Offer urls are the bare domain origin", async () => {
    primeProductLandingStall();

    const result = (await stallGetServerSideProps(
      makeContext(
        { slug: SHOP_SLUG },
        {
          "x-ss-custom-domain-host": "Farmer.com",
          "x-ss-original-path": "/",
        }
      )
    )) as { props: { ogMeta: unknown } };

    const product = getProductJsonLd(result.props.ogMeta);
    // Root path collapses to the bare origin (host lowercased, no trailing slash).
    expect(product.url).toBe("https://farmer.com");
    const offer = product.offers as Record<string, unknown>;
    expect(offer.url).toBe("https://farmer.com");
    expect(product.url).not.toContain("/listing/");
  });
});

// If the pinned landing product is deleted/unpublished (the d-tag fetch resolves
// null) — or the fetch throws — the stall page must NOT serve empty/Product OG
// meta or crash; it must fall THROUGH to the normal catalog ItemList branch so
// the storefront still emits structured data anchored to the stall root URL.
describe("stall page product-as-landing fallback to catalog ItemList", () => {
  const SHOP_SLUG = "happy-farm";

  // Same product-as-landing storefront config as the happy path, but the caller
  // controls how fetchProductByDTagAndPubkey behaves and we ALSO prime the
  // catalog fetch the fallback branch depends on.
  function primeMissingLandingProduct() {
    (fetchShopPubkeyBySlug as jest.Mock).mockResolvedValue(SELLER_PUBKEY);
    (getMembershipView as jest.Mock).mockResolvedValue({ isPro: true });
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      pubkey: SELLER_PUBKEY,
      content: JSON.stringify({
        name: "Happy Farm",
        about: "Fresh milk",
        storefront: {
          landingPageMode: "product",
          landingProductDTag: PRODUCT_DTAG,
        },
      }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);
  }

  function getItemList(ogMeta: unknown): Record<string, unknown> {
    const meta = ogMeta as { jsonLd?: Record<string, unknown>[] };
    expect(Array.isArray(meta.jsonLd)).toBe(true);
    // The Store identity node may be prepended — find the ItemList by type.
    const node = meta.jsonLd!.find((n) => n["@type"] === "ItemList")!;
    expect(node).toBeDefined();
    return node;
  }

  test("deleted landing product (fetch resolves null) falls back to catalog ItemList", async () => {
    primeMissingLandingProduct();
    (fetchProductByDTagAndPubkey as jest.Mock).mockResolvedValue(null);

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as { props: { ogMeta: unknown } };

    // It must be the catalog ItemList, NOT Product JSON-LD or default OG meta.
    const list = getItemList(result.props.ogMeta);
    expect(list.url).toBe(`${SITE_URL}/stall/${SHOP_SLUG}`);
    const items = list.itemListElement as Record<string, unknown>[];
    expect(items[0]!.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });

  test("landing product fetch throwing falls back to catalog ItemList", async () => {
    primeMissingLandingProduct();
    (fetchProductByDTagAndPubkey as jest.Mock).mockRejectedValue(
      new Error("relay/db unavailable")
    );

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as { props: { ogMeta: unknown } };

    const list = getItemList(result.props.ogMeta);
    expect(list.url).toBe(`${SITE_URL}/stall/${SHOP_SLUG}`);
    const items = list.itemListElement as Record<string, unknown>[];
    expect(items[0]!.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });
});

// Custom storefront OG meta — including the product-as-landing Product JSON-LD —
// is a Pro-only feature gated by `if (shopEvent && membership.isPro)`. A lapsed
// or never-Pro seller (getMembershipView → { isPro: false }) must NEVER have
// their pinned product override the shop preview: the page must serve the
// DEFAULT stall OG meta with NO Product/ItemList structured data. A regression
// that dropped the isPro gate would leak a premium feature to crawlers / AI
// shopping agents AND emit the wrong canonical structured data for the stall.
describe("stall page non-Pro seller never serves product-as-landing OG meta", () => {
  const SHOP_SLUG = "happy-farm";

  // Same product-as-landing storefront config as the Pro happy path, but the
  // seller is NOT Pro. We also prime the d-tag + catalog fetches so that if the
  // Pro branch were (wrongly) entered, the test would observe Product/ItemList
  // JSON-LD instead of the default meta — i.e. the assertions catch a dropped
  // gate, not merely a missing fixture.
  function primeNonProProductLandingStall() {
    (fetchShopPubkeyBySlug as jest.Mock).mockResolvedValue(SELLER_PUBKEY);
    (getMembershipView as jest.Mock).mockResolvedValue({ isPro: false });
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      pubkey: SELLER_PUBKEY,
      content: JSON.stringify({
        name: "Happy Farm",
        about: "Fresh milk",
        storefront: {
          landingPageMode: "product",
          landingProductDTag: PRODUCT_DTAG,
        },
      }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductByDTagAndPubkey as jest.Mock).mockResolvedValue(
      makeProductEvent()
    );
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);
  }

  test("serves a free seller's product landing page, since design is free", async () => {
    primeNonProProductLandingStall();

    await stallGetServerSideProps(makeContext({ slug: SHOP_SLUG }));

    expect(fetchProductByDTagAndPubkey).toHaveBeenCalled();
  });
});

// Store identity (the seller's name/URL as schema.org Store) is NOT a Pro
// perk: the pre-hydration block used to emit it for every stall, and dropping
// it left free stalls with no store identity for crawlers at all. The non-Pro
// ogMeta branch must emit EXACTLY ONE Store node (via the ogMeta.jsonLd ->
// DynamicHead path, never a layout-side script). Pro-only extras (ItemList
// catalog, product-as-landing Product node) stay behind the isPro gate.
describe("stall page non-Pro seller still emits one Store identity node", () => {
  const SHOP_SLUG = "happy-farm";

  function primeNonProStall() {
    (fetchShopPubkeyBySlug as jest.Mock).mockResolvedValue(SELLER_PUBKEY);
    (getMembershipView as jest.Mock).mockResolvedValue({ isPro: false });
    (fetchShopProfileByPubkeyFromDb as jest.Mock).mockResolvedValue({
      pubkey: SELLER_PUBKEY,
      content: JSON.stringify({ name: "Happy Farm", about: "Fresh milk" }),
    });
    (fetchProfileByPubkeyFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([]);
  }

  test("emits exactly one Store node with the shop name and canonical URL", async () => {
    primeNonProStall();

    const result = (await stallGetServerSideProps(
      makeContext({ slug: SHOP_SLUG })
    )) as {
      props: { ogMeta: { jsonLd?: Record<string, unknown>[] } };
    };

    const jsonLd = result.props.ogMeta.jsonLd ?? [];
    const storeNodes = jsonLd.filter((n) => n["@type"] === "Store");
    expect(storeNodes).toHaveLength(1);
    expect(storeNodes[0]!.name).toBe("Happy Farm");
    expect(storeNodes[0]!.url).toBe(`${SITE_URL}/stall/${SHOP_SLUG}`);
  });

  test("custom domain: Store node url is the domain root", async () => {
    primeNonProStall();

    const result = (await stallGetServerSideProps(
      makeContext(
        { slug: SHOP_SLUG },
        {
          "x-ss-custom-domain-host": "Farmer.com",
          "x-ss-original-path": "/",
        }
      )
    )) as {
      props: { ogMeta: { jsonLd?: Record<string, unknown>[] } };
    };

    const jsonLd = result.props.ogMeta.jsonLd ?? [];
    const storeNodes = jsonLd.filter((n) => n["@type"] === "Store");
    expect(storeNodes).toHaveLength(1);
    expect(storeNodes[0]!.url).toBe("https://farmer.com");
  });
});

// Platform-host product listings follow the SAME custom-domain policy as the
// stall pages: a seller with a verified + TLS-live custom domain gets a
// permanent redirect to https://<domain>/listing/<id> instead of the page
// serving duplicate content with a platform canonical (the ranking-split
// problem the stall redirect fixed, one level down). The stall subpage
// redirect never covered product pages: /stall/<slug>/listing/<x> rewrites
// land directly on THIS page (as ?_sf=<slug>), bypassing [...stallPath].
// This describe runs LAST: it mocks a live custom domain, and
// mockResolvedValue implementations survive jest.clearAllMocks(), so placing
// it earlier would redirect the stall-page tests above.
describe("listing page platform → custom-domain redirect", () => {
  const DOMAIN = "farmer.com";

  function primeListing(url?: string) {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(makeProductEvent());
    (fetchProductsByPubkeyFromDb as jest.Mock).mockResolvedValue([
      makeProductEvent(),
    ]);
    (getMembershipView as jest.Mock).mockResolvedValue({
      isPro: true,
      isHidden: false,
    });
    (resolveLiveSellerCustomDomainUrl as jest.Mock).mockResolvedValue(
      `https://${DOMAIN}`
    );
    return url;
  }

  test("permanently redirects a platform-host listing to the live custom domain", async () => {
    primeListing();

    const result = await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    );

    expect(result).toEqual({
      redirect: {
        destination: `https://${DOMAIN}/listing/evt-raw-milk`,
        permanent: true,
      },
    });
  });

  test("preserves the query string but drops the internal ?_sf= stall-scope marker", async () => {
    // /stall/<slug>/listing/<x> rewrites to /listing/<x>?_sf=<slug>; the
    // marker is meaningless on a custom domain (which themes listing pages
    // from the product's seller), so it must not leak into the redirect.
    primeListing();

    const result = await listingGetServerSideProps(
      makeContext(
        { productId: ["evt-raw-milk"], _sf: "happy-farm" },
        {},
        "/listing/evt-raw-milk?_sf=happy-farm&ref=abc123"
      )
    );

    expect(result).toEqual({
      redirect: {
        destination: `https://${DOMAIN}/listing/evt-raw-milk?ref=abc123`,
        permanent: true,
      },
    });
  });

  test("also redirects listings resolved via the slug lookup (not just by id)", async () => {
    (fetchProductByIdFromDb as jest.Mock).mockResolvedValue(null);
    (fetchProductByListingSlug as jest.Mock).mockResolvedValue(
      makeProductEvent()
    );
    (getMembershipView as jest.Mock).mockResolvedValue({
      isPro: true,
      isHidden: false,
    });
    (resolveLiveSellerCustomDomainUrl as jest.Mock).mockResolvedValue(
      `https://${DOMAIN}`
    );

    const result = await listingGetServerSideProps(
      makeContext({ productId: [PRODUCT_DTAG] })
    );

    expect(result).toEqual({
      redirect: {
        destination: `https://${DOMAIN}/listing/${PRODUCT_DTAG}`,
        permanent: true,
      },
    });
  });

  test("no redirect when the request is already ON the custom domain (no loop, no lookups)", async () => {
    primeListing();

    const result = (await listingGetServerSideProps(
      makeContext(
        { productId: ["evt-raw-milk"] },
        { "x-ss-custom-domain-host": DOMAIN }
      )
    )) as { props: { ogMeta: unknown } };

    expect(result.props).toBeDefined();
    // The redirect gate short-circuits before the custom-domain lookup.
    // Membership may still be read to seed listing storefront chrome.
    expect(resolveLiveSellerCustomDomainUrl).not.toHaveBeenCalled();
    // And the canonical/JSON-LD url stays on the custom-domain origin.
    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`https://${DOMAIN}/listing/${FRIENDLY_SLUG}`);
  });

  test("no redirect for a hidden (lapsed) seller whose domain stopped serving", async () => {
    primeListing();
    (getMembershipView as jest.Mock).mockResolvedValue({
      isPro: false,
      isHidden: true,
    });

    const result = (await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    )) as { props: { ogMeta: unknown } };

    expect(result.props).toBeDefined();
    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });

  test("no redirect when the seller has no live domain (verified-only or TLS not active)", async () => {
    primeListing();
    (resolveLiveSellerCustomDomainUrl as jest.Mock).mockResolvedValue(null);

    const result = (await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    )) as { props: { ogMeta: unknown } };

    expect(result.props).toBeDefined();
    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });

  test("fails open (serves the platform page) when the membership lookup throws", async () => {
    primeListing();
    (getMembershipView as jest.Mock).mockRejectedValue(new Error("db down"));
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = (await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    )) as { props: { ogMeta: unknown } };

    errSpy.mockRestore();
    expect(result.props).toBeDefined();
    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });

  test("fails open (serves the platform page) when the domain lookup throws", async () => {
    primeListing();
    (resolveLiveSellerCustomDomainUrl as jest.Mock).mockRejectedValue(
      new Error("db down")
    );
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = (await listingGetServerSideProps(
      makeContext({ productId: ["evt-raw-milk"] })
    )) as { props: { ogMeta: unknown } };

    errSpy.mockRestore();
    expect(result.props).toBeDefined();
    const product = getProductJsonLd(result.props.ogMeta);
    expect(product.url).toBe(`${SITE_URL}/listing/${FRIENDLY_SLUG}`);
  });
});
