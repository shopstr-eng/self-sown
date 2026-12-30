// Shared producer-map query for /map, GET /api/map/search, MCP search_map,
// and the CLI. Listings and location labels are the same public marketplace
// data; pickup street addresses are never returned.

import { nip19 } from "nostr-tools";
import { isPickupShippingOption } from "@self-sown/domain";
import parseTags, {
  type ProductData,
} from "@/utils/parsers/product-parser-functions";
import {
  isMarketplaceListing,
  productSatisfiesCategoryFilter,
  productSatisfiesLocationFilter,
  productSatisfiesSearchFilter,
} from "@/utils/parsers/product-filter-helpers";
import {
  fetchAllProductsPageFromDb,
  fetchAllProfilesFromDb,
  getAuthedSellerPubkeys,
} from "@/utils/db/db-service";
import { getSiteUrl } from "@/utils/site-url";
import type { NostrEvent } from "@/utils/types/types";
import {
  haversineMiles,
  pointInRegion,
  regionForPublicLocation,
  resolveQueryPoint,
  type GeoPoint,
} from "./location-geo";

export const MAP_PATH = "/map";
export const MAP_SEARCH_PATH = "/api/map/search";
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;
const PAGE_SIZE = 500;
const MAX_SCAN = 5000;

export type MapSearchInput = {
  location?: string;
  lat?: number;
  lng?: number;
  radiusMiles?: number;
  category?: string;
  query?: string;
  pickup?: boolean;
  delivery?: boolean;
  limit?: number;
};

export type MapProducer = {
  name: string;
  pubkey: string;
  location: string;
  distanceMiles: number | null;
  categories: string[];
  pickup: boolean;
  delivery: boolean;
  stallUrl: string;
  listingCount: number;
};

export type MapSearchResult = {
  query: MapSearchInput;
  resolvedLocation: string | null;
  origin: GeoPoint | null;
  locationPrecision: "public-label";
  mapUrl: string;
  producers: MapProducer[];
  total: number;
};

export type MapListing = ProductData & {
  stallName?: string;
  stallUrl?: string;
};

function asBool(value: unknown): boolean | undefined {
  if (value === true || value === "true" || value === "1") return true;
  if (value === false || value === "false" || value === "0") return false;
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function parseMapSearchInput(
  raw: Record<string, unknown>
): MapSearchInput {
  const limit = asNumber(raw.limit);
  return {
    location:
      typeof raw.location === "string" ? raw.location.trim() : undefined,
    lat: asNumber(raw.lat),
    lng: asNumber(raw.lng),
    radiusMiles: asNumber(raw.radiusMiles ?? raw.radius),
    category:
      typeof raw.category === "string" ? raw.category.trim() : undefined,
    query:
      typeof raw.query === "string"
        ? raw.query.trim()
        : typeof raw.q === "string"
          ? raw.q.trim()
          : undefined,
    pickup: asBool(raw.pickup),
    delivery: asBool(raw.delivery),
    limit:
      limit === undefined
        ? DEFAULT_LIMIT
        : Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit))),
  };
}

export function mapSearchQueryString(input: MapSearchInput): string {
  const params = new URLSearchParams();
  if (input.location) params.set("location", input.location);
  if (input.lat !== undefined) params.set("lat", String(input.lat));
  if (input.lng !== undefined) params.set("lng", String(input.lng));
  if (input.radiusMiles !== undefined)
    params.set("radiusMiles", String(input.radiusMiles));
  if (input.category) params.set("category", input.category);
  if (input.query) params.set("q", input.query);
  if (input.pickup) params.set("pickup", "1");
  if (input.delivery) params.set("delivery", "1");
  const qs = params.toString();
  return qs ? `${MAP_PATH}?${qs}` : MAP_PATH;
}

function listingOffersPickup(product: ProductData): boolean {
  return !!product.shippingType && isPickupShippingOption(product.shippingType);
}

function listingOffersDelivery(product: ProductData): boolean {
  const type = product.shippingType;
  return (
    type === "Free" ||
    type === "Added Cost" ||
    type === "Free/Pickup" ||
    type === "Added Cost/Pickup"
  );
}

function locationMatches(
  product: ProductData,
  input: MapSearchInput,
  origin: GeoPoint | undefined,
  regionName: string | undefined
): boolean {
  if (regionName) {
    return productSatisfiesLocationFilter(product, regionName);
  }
  if (input.location && !origin) {
    const selected = input.location;
    if (productSatisfiesLocationFilter(product, selected)) return true;
    return product.location.toLowerCase().includes(selected.toLowerCase());
  }
  return true;
}

function distanceFor(
  location: string,
  origin: GeoPoint | undefined
): number | null {
  if (!origin) return null;
  const region = regionForPublicLocation(location);
  if (!region || (region.centroid.lat === 0 && region.centroid.lng === 0)) {
    return null;
  }
  if (pointInRegion(origin, region)) return 0;
  return Math.round(haversineMiles(origin, region.centroid) * 10) / 10;
}

function withinRadius(
  location: string,
  origin: GeoPoint | undefined,
  radiusMiles: number | undefined
): boolean {
  if (!origin || radiusMiles === undefined) return true;
  const distance = distanceFor(location, origin);
  if (distance === null) return false;
  return distance <= radiusMiles;
}

export function searchMapListings(
  listings: MapListing[],
  raw: MapSearchInput
): MapSearchResult {
  const input = parseMapSearchInput(raw as Record<string, unknown>);
  const resolved = resolveQueryPoint(input);
  const origin = resolved.point;
  const categories = new Set(
    input.category ? input.category.split(",").filter(Boolean) : []
  );

  const matched = listings.filter((product) => {
    if (!productSatisfiesCategoryFilter(product, categories)) return false;
    if (!productSatisfiesSearchFilter(product, input.query ?? "")) return false;
    if (!locationMatches(product, input, origin, resolved.region?.name))
      return false;
    if (!withinRadius(product.location, origin, input.radiusMiles))
      return false;
    if (input.pickup && !listingOffersPickup(product)) return false;
    if (input.delivery && !listingOffersDelivery(product)) return false;
    return true;
  });

  const grouped = new Map<string, MapListing[]>();
  for (const listing of matched) {
    const rows = grouped.get(listing.pubkey) ?? [];
    rows.push(listing);
    grouped.set(listing.pubkey, rows);
  }

  const producers: MapProducer[] = [...grouped.entries()].map(
    ([pubkey, rows]) => {
      const location =
        rows.find((row) => row.location)?.location || rows[0]?.location || "";
      const cats = [
        ...new Set(rows.flatMap((row) => row.categories ?? []).filter(Boolean)),
      ].sort();
      return {
        name: rows[0]?.stallName || pubkey.slice(0, 12),
        pubkey,
        location,
        distanceMiles: distanceFor(location, origin),
        categories: cats,
        pickup: rows.some(listingOffersPickup),
        delivery: rows.some(listingOffersDelivery),
        stallUrl:
          rows[0]?.stallUrl ||
          `${getSiteUrl()}/marketplace/${nip19.npubEncode(pubkey)}`,
        listingCount: rows.length,
      };
    }
  );

  producers.sort((a, b) => {
    if (a.distanceMiles !== null && b.distanceMiles !== null) {
      return a.distanceMiles - b.distanceMiles || a.name.localeCompare(b.name);
    }
    return a.name.localeCompare(b.name);
  });

  const limit = input.limit ?? DEFAULT_LIMIT;
  const query = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  ) as MapSearchInput;
  return {
    query,
    resolvedLocation: resolved.label ?? input.location ?? null,
    origin: origin ?? null,
    locationPrecision: "public-label",
    mapUrl: `${getSiteUrl()}${mapSearchQueryString(input)}`,
    producers: producers.slice(0, limit),
    total: producers.length,
  };
}

async function loadMarketplaceListings(): Promise<NostrEvent[]> {
  const events: NostrEvent[] = [];
  let offset: number | null = 0;
  while (offset !== null && events.length < MAX_SCAN) {
    const page = await fetchAllProductsPageFromDb(PAGE_SIZE, offset);
    events.push(...page.events);
    offset = page.nextOffset;
  }
  return events;
}

function shopName(event: NostrEvent | undefined): string | undefined {
  if (!event) return undefined;
  try {
    const content = JSON.parse(event.content) as { name?: string };
    return content.name?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function loadMapListings(): Promise<MapListing[]> {
  const [events, sellers] = await Promise.all([
    loadMarketplaceListings(),
    getAuthedSellerPubkeys(),
  ]);
  const sellerSet = new Set(sellers);
  const parsed = events
    .map((event) => parseTags(event))
    .filter((product): product is ProductData => !!product)
    .filter((product) => isMarketplaceListing(product, sellerSet));

  const pubkeys = [...new Set(parsed.map((product) => product.pubkey))];
  const profiles = pubkeys.length
    ? await fetchAllProfilesFromDb({ pubkeys, kinds: [0, 30019] })
    : [];
  const shops = new Map<string, NostrEvent>();
  const people = new Map<string, NostrEvent>();
  for (const event of profiles) {
    if (event.kind === 30019 && !shops.has(event.pubkey)) {
      shops.set(event.pubkey, event);
    }
    if (event.kind === 0 && !people.has(event.pubkey)) {
      people.set(event.pubkey, event);
    }
  }

  const { resolveSellerStorefrontUrl } = await import(
    "@/utils/db/custom-domains"
  );
  const stallUrls = new Map<string, string>();
  await Promise.all(
    pubkeys.map(async (pubkey) => {
      stallUrls.set(pubkey, await resolveSellerStorefrontUrl(pubkey));
    })
  );

  return parsed.map((product) => ({
    ...product,
    stallName:
      shopName(shops.get(product.pubkey)) ||
      shopName(people.get(product.pubkey)),
    stallUrl:
      stallUrls.get(product.pubkey) ||
      `${getSiteUrl()}/marketplace/${nip19.npubEncode(product.pubkey)}`,
  }));
}

export async function searchMap(
  raw: MapSearchInput | Record<string, unknown>
): Promise<MapSearchResult> {
  const listings = await loadMapListings();
  return searchMapListings(
    listings,
    parseMapSearchInput(raw as Record<string, unknown>)
  );
}
