// Agent-facing farm map search. Reuses the public /farms query, URL filters,
// privacy-rounded coordinates, and geocoder. Does not add claim or pin writes.

import {
  FARM_MAP_DISTANCES,
  isFarmMapProduct,
  type FarmMapListResponse,
  type FarmMapPin,
} from "@self-sown/domain";
import { getSiteUrl } from "@/utils/site-url";
import { geocodeAddress } from "./geocode";
import { listPublicListings } from "./queries";
import {
  farmMapFiltersToSearchParams,
  parseFarmMapQuery,
  type FarmMapUrlFilters,
} from "./url-filters";

export type FarmMapAgentInput = {
  q?: string;
  query?: string;
  product?: string | string[];
  raw?: boolean;
  regen?: boolean;
  selfsown?: boolean;
  location?: string;
  lat?: number;
  lng?: number;
  dist?: number;
  radiusMiles?: number;
  limit?: number;
  cursor?: string;
};

export type FarmMapAgentListing = FarmMapPin & { farmUrl: string };

export type FarmMapAgentResult = Omit<FarmMapListResponse, "listings"> & {
  listings: FarmMapAgentListing[];
  mapUrl: string;
  near: { lat: number; lng: number } | null;
  dist: number | null;
};

function asBool(value: unknown): boolean {
  return value === true || value === "true" || value === "1";
}

function productParam(value: unknown): string {
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === "string").join(",");
  }
  return typeof value === "string" ? value : "";
}

export async function resolveFarmMapAgentFilters(
  input: FarmMapAgentInput
): Promise<FarmMapUrlFilters> {
  const distRaw = input.dist ?? input.radiusMiles;
  const query: Record<string, string> = {
    q: (input.q ?? input.query ?? "").trim(),
    product: productParam(input.product),
    raw: asBool(input.raw) ? "1" : "",
    regen: asBool(input.regen) ? "1" : "",
    selfsown: asBool(input.selfsown) ? "1" : "",
  };

  let near: { lat: number; lng: number } | null = null;
  if (
    typeof input.lat === "number" &&
    typeof input.lng === "number" &&
    Number.isFinite(input.lat) &&
    Number.isFinite(input.lng)
  ) {
    near = { lat: input.lat, lng: input.lng };
  } else if (input.location?.trim()) {
    const location = input.location.trim();
    const pair = location.split(",").map((part) => Number(part.trim()));
    if (
      pair.length === 2 &&
      Number.isFinite(pair[0]) &&
      Number.isFinite(pair[1])
    ) {
      near = { lat: pair[0]!, lng: pair[1]! };
    } else {
      const geocoded = await geocodeAddress(location);
      if (!geocoded) {
        throw new Error("We couldn't find that place.");
      }
      near = { lat: geocoded.lat, lng: geocoded.lng };
    }
  }

  if (near) {
    query.near = `${near.lat},${near.lng}`;
    const dist = distRaw ?? 25;
    if (!(FARM_MAP_DISTANCES as readonly number[]).includes(dist)) {
      throw new Error("dist must be 10, 25, 50, or 100 miles");
    }
    query.dist = String(dist);
  } else if (distRaw !== undefined) {
    throw new Error("dist needs a location or lat/lng");
  }

  return parseFarmMapQuery(query);
}

export function farmMapUrl(filters: FarmMapUrlFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(
    farmMapFiltersToSearchParams(filters)
  )) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return `${getSiteUrl()}/farms${qs ? `?${qs}` : ""}`;
}

export function withFarmUrls(
  result: FarmMapListResponse
): FarmMapAgentListing[] {
  const site = getSiteUrl();
  return result.listings.map((listing) => ({
    ...listing,
    farmUrl: `${site}/farms/${listing.slug}`,
  }));
}

export async function searchFarmMapForAgents(
  input: FarmMapAgentInput
): Promise<FarmMapAgentResult> {
  const filters = await resolveFarmMapAgentFilters(input);
  const limit = Math.min(Math.max(1, Math.floor(input.limit ?? 50)), 100);
  const result = await listPublicListings(filters, limit, input.cursor ?? null);
  return {
    ...result,
    listings: withFarmUrls(result),
    mapUrl: farmMapUrl(filters),
    near: filters.near,
    dist: filters.dist,
  };
}

export function isFarmMapAgentProduct(value: string): boolean {
  return isFarmMapProduct(value);
}
