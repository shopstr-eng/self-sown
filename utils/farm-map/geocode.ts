import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import { normalizeGeocodeQuery } from "./normalize";

export const FARM_MAP_USER_AGENT = "Self-sown farm map (https://self-sown.com)";

export interface GeocodeResult {
  lat: number;
  lng: number;
  precision: "exact" | "area" | "town";
  provider: string;
  label: string;
}

let lastNominatimAt = 0;

async function readCache(query: string): Promise<GeocodeResult | null> {
  if (!process.env.DATABASE_URL) return null;
  await ensureTablesInitialized();
  const result = await getDbPool().query(
    `SELECT lat, lng, precision, provider FROM geocode_cache WHERE query_normalized = $1`,
    [query]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    lat: Number(row.lat),
    lng: Number(row.lng),
    precision: row.precision,
    provider: row.provider,
    label: query,
  };
}

async function writeCache(query: string, result: GeocodeResult): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  await ensureTablesInitialized();
  await getDbPool().query(
    `INSERT INTO geocode_cache (query_normalized, lat, lng, precision, provider)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (query_normalized) DO UPDATE
       SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, precision = EXCLUDED.precision, provider = EXCLUDED.provider`,
    [query, result.lat, result.lng, result.precision, result.provider]
  );
}

async function geocodeCensus(query: string): Promise<GeocodeResult | null> {
  const url = new URL(
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
  );
  url.searchParams.set("address", query);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("format", "json");
  const response = await fetch(url, {
    headers: { "User-Agent": FARM_MAP_USER_AGENT },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    result?: {
      addressMatches?: Array<{
        coordinates?: { x?: number; y?: number };
        matchedAddress?: string;
      }>;
    };
  };
  const match = body.result?.addressMatches?.[0];
  const lng = match?.coordinates?.x;
  const lat = match?.coordinates?.y;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return {
    lat,
    lng,
    precision: "exact",
    provider: "census",
    label: match?.matchedAddress || query,
  };
}

async function geocodeNominatim(query: string): Promise<GeocodeResult | null> {
  const wait = 1000 - (Date.now() - lastNominatimAt);
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastNominatimAt = Date.now();
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  const response = await fetch(url, {
    headers: { "User-Agent": FARM_MAP_USER_AGENT },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as Array<{
    lat?: string;
    lon?: string;
    display_name?: string;
    type?: string;
  }>;
  const match = body[0];
  const lat = Number(match?.lat);
  const lng = Number(match?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    lat,
    lng,
    precision:
      match?.type === "city" || match?.type === "town" ? "town" : "exact",
    provider: "nominatim",
    label: match?.display_name || query,
  };
}

export async function geocodeAddress(
  query: string
): Promise<GeocodeResult | null> {
  const normalized = normalizeGeocodeQuery(query);
  if (!normalized) return null;
  const cached = await readCache(normalized);
  if (cached) return cached;
  const census = await geocodeCensus(normalized).catch(() => null);
  const result =
    census ?? (await geocodeNominatim(normalized).catch(() => null));
  if (result) await writeCache(normalized, result);
  return result;
}
