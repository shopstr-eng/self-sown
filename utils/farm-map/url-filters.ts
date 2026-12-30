import {
  FARM_MAP_DISTANCES,
  FARM_MAP_PRODUCTS,
  type FarmMapProduct,
  isFarmMapProduct,
} from "@self-sown/domain";

export interface FarmMapUrlFilters {
  q: string;
  product: FarmMapProduct[];
  raw: boolean;
  regen: boolean;
  selfsown: boolean;
  near: { lat: number; lng: number } | null;
  dist: (typeof FARM_MAP_DISTANCES)[number] | null;
  bbox: { west: number; south: number; east: number; north: number } | null;
  view: "map" | "list";
  pin: string;
}

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parsePair(value: string): { lat: number; lng: number } | null {
  const [latRaw, lngRaw] = value.split(",");
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function parseBbox(
  value: string
): { west: number; south: number; east: number; north: number } | null {
  const parts = value.split(",").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }
  const [west, south, east, north] = parts as [number, number, number, number];
  return { west, south, east, north };
}

export function parseFarmMapQuery(
  query: Record<string, string | string[] | undefined>
): FarmMapUrlFilters {
  const products = first(query.product)
    .split(",")
    .map((item) => item.trim())
    .filter(isFarmMapProduct);
  const distValue = Number(first(query.dist));
  const dist = (FARM_MAP_DISTANCES as readonly number[]).includes(distValue)
    ? (distValue as (typeof FARM_MAP_DISTANCES)[number])
    : null;
  const view = first(query.view) === "map" ? "map" : "list";

  return {
    q: first(query.q).trim(),
    product: products,
    raw: first(query.raw) === "1",
    regen: first(query.regen) === "1",
    selfsown: first(query.selfsown) === "1",
    near: parsePair(first(query.near)),
    dist,
    bbox: parseBbox(first(query.bbox)),
    view,
    pin: first(query.pin).trim(),
  };
}

export function farmMapFiltersToSearchParams(
  filters: FarmMapUrlFilters
): Record<string, string | null> {
  return {
    q: filters.q || null,
    product: filters.product.length ? filters.product.join(",") : null,
    raw: filters.raw ? "1" : null,
    regen: filters.regen ? "1" : null,
    selfsown: filters.selfsown ? "1" : null,
    near: filters.near ? `${filters.near.lat},${filters.near.lng}` : null,
    dist: filters.dist ? String(filters.dist) : null,
    bbox: filters.bbox
      ? `${filters.bbox.west},${filters.bbox.south},${filters.bbox.east},${filters.bbox.north}`
      : null,
    view: filters.view === "map" ? "map" : null,
    pin: filters.pin || null,
  };
}

export function emptyFarmMapFilters(): FarmMapUrlFilters {
  return {
    q: "",
    product: [],
    raw: false,
    regen: false,
    selfsown: false,
    near: null,
    dist: null,
    bbox: null,
    view: "list",
    pin: "",
  };
}

export { FARM_MAP_PRODUCTS };
