export const FARM_MAP_PLACE_KIND = 31300;

export interface FarmMapPlaceInput {
  id: string;
  name: string;
  lat: number;
  lng: number;
  city?: string | null;
  region?: string | null;
  products?: string[];
  rawMilk?: boolean;
  regenerative?: boolean;
  website?: string | null;
  imageUrl?: string | null;
  sellerPubkey?: string | null;
  stallDTag?: string | null;
  sourceName?: string | null;
  sourceUrl?: string | null;
  selfSown: boolean;
  description?: string | null;
  precision?: "exact" | "area" | "town";
}

export interface FarmMapPlaceEventTemplate {
  kind: 31300;
  created_at: number;
  tags: string[][];
  content: string;
}

const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

function encodeGeohash(lat: number, lng: number, precision: number): string {
  let minLat = -90;
  let maxLat = 90;
  let minLng = -180;
  let maxLng = 180;
  let hash = "";
  let bit = 0;
  let ch = 0;
  let even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (minLng + maxLng) / 2;
      if (lng >= mid) {
        ch = (ch << 1) + 1;
        minLng = mid;
      } else {
        ch <<= 1;
        maxLng = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) {
        ch = (ch << 1) + 1;
        minLat = mid;
      } else {
        ch <<= 1;
        maxLat = mid;
      }
    }
    even = !even;
    bit += 1;
    if (bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

function roundCoord(
  value: number,
  precision: "exact" | "area" | "town"
): number {
  if (precision === "exact") return Number(value.toFixed(5));
  return Number(value.toFixed(2));
}

export function serializeFarmMapPlaceEvent(
  input: FarmMapPlaceInput,
  createdAt = Math.floor(Date.now() / 1000)
): FarmMapPlaceEventTemplate {
  const precision = input.precision ?? "exact";
  const lat = roundCoord(input.lat, precision);
  const lng = roundCoord(input.lng, precision);
  const tags: string[][] = [
    ["d", input.id],
    ["name", input.name],
    ["geo", `${lat},${lng}`],
    ["g", encodeGeohash(input.lat, input.lng, 4)],
    ["g", encodeGeohash(input.lat, input.lng, 6)],
    ["g", encodeGeohash(input.lat, input.lng, 9)],
  ];

  const location = [input.city, input.region].filter(Boolean).join(", ");
  if (location) tags.push(["location", location]);

  for (const product of input.products ?? []) {
    tags.push(["t", product]);
  }
  if (input.rawMilk) tags.push(["t", "raw-milk"]);
  if (input.regenerative) tags.push(["t", "regenerative"]);
  if (input.website) tags.push(["r", input.website]);
  if (input.imageUrl) tags.push(["image", input.imageUrl]);
  if (input.sellerPubkey) tags.push(["p", input.sellerPubkey]);
  if (input.sellerPubkey && input.stallDTag) {
    tags.push(["a", `30019:${input.sellerPubkey}:${input.stallDTag}`]);
  }
  if (input.sourceName) {
    tags.push(["source", input.sourceName, input.sourceUrl ?? ""]);
  }
  tags.push(["self-sown", input.selfSown ? "seller" : "directory"]);

  return {
    kind: FARM_MAP_PLACE_KIND,
    created_at: createdAt,
    tags,
    content: (input.description ?? "").trim(),
  };
}

export function serializeFarmMapPlaceDeletion(id: string): {
  kind: 5;
  created_at: number;
  tags: string[][];
  content: string;
} {
  return {
    kind: 5,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["a", `${FARM_MAP_PLACE_KIND}:directory:${id}`]],
    content: "Listing removed from the farm map",
  };
}
