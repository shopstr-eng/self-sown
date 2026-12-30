// Public location labels on Self-sown listings are coarse (state, country,
// or a marketplace region). Centroids and bounding boxes below are the same
// labels the marketplace location filter uses. They are not farm addresses.

import locationSelection from "../../public/locationSelection.json";

export type GeoPoint = { lat: number; lng: number };

export type GeoRegion = {
  name: string;
  aliases: string[];
  centroid: GeoPoint;
  box?: { minLat: number; maxLat: number; minLng: number; maxLng: number };
};

const US_STATES: GeoRegion[] = [
  {
    name: "Alabama",
    aliases: ["al"],
    centroid: { lat: 32.8, lng: -86.8 },
    box: { minLat: 30.2, maxLat: 35.0, minLng: -88.5, maxLng: -84.9 },
  },
  {
    name: "Alaska",
    aliases: ["ak"],
    centroid: { lat: 64.2, lng: -153.4 },
    box: { minLat: 51.2, maxLat: 71.4, minLng: -179.1, maxLng: -129.9 },
  },
  {
    name: "Arizona",
    aliases: ["az"],
    centroid: { lat: 34.3, lng: -111.7 },
    box: { minLat: 31.3, maxLat: 37.0, minLng: -114.8, maxLng: -109.0 },
  },
  {
    name: "Arkansas",
    aliases: ["ar"],
    centroid: { lat: 34.9, lng: -92.4 },
    box: { minLat: 33.0, maxLat: 36.5, minLng: -94.6, maxLng: -89.6 },
  },
  {
    name: "California",
    aliases: ["ca"],
    centroid: { lat: 37.2, lng: -119.3 },
    box: { minLat: 32.5, maxLat: 42.0, minLng: -124.4, maxLng: -114.1 },
  },
  {
    name: "Colorado",
    aliases: ["co"],
    centroid: { lat: 39.0, lng: -105.5 },
    box: { minLat: 37.0, maxLat: 41.0, minLng: -109.1, maxLng: -102.0 },
  },
  {
    name: "Connecticut",
    aliases: ["ct"],
    centroid: { lat: 41.6, lng: -72.7 },
    box: { minLat: 40.9, maxLat: 42.1, minLng: -73.7, maxLng: -71.8 },
  },
  {
    name: "Delaware",
    aliases: ["de"],
    centroid: { lat: 39.0, lng: -75.5 },
    box: { minLat: 38.4, maxLat: 39.8, minLng: -75.8, maxLng: -75.0 },
  },
  {
    name: "Florida",
    aliases: ["fl"],
    centroid: { lat: 28.6, lng: -82.4 },
    box: { minLat: 24.5, maxLat: 31.0, minLng: -87.6, maxLng: -80.0 },
  },
  {
    name: "Georgia",
    aliases: ["ga"],
    centroid: { lat: 32.7, lng: -83.4 },
    box: { minLat: 30.4, maxLat: 35.0, minLng: -85.6, maxLng: -80.8 },
  },
  {
    name: "Hawaii",
    aliases: ["hi"],
    centroid: { lat: 20.3, lng: -156.4 },
    box: { minLat: 18.9, maxLat: 22.2, minLng: -160.2, maxLng: -154.8 },
  },
  {
    name: "Idaho",
    aliases: ["id"],
    centroid: { lat: 44.4, lng: -114.6 },
    box: { minLat: 42.0, maxLat: 49.0, minLng: -117.2, maxLng: -111.0 },
  },
  {
    name: "Illinois",
    aliases: ["il"],
    centroid: { lat: 40.0, lng: -89.2 },
    box: { minLat: 37.0, maxLat: 42.5, minLng: -91.5, maxLng: -87.5 },
  },
  {
    name: "Indiana",
    aliases: ["in"],
    centroid: { lat: 39.9, lng: -86.3 },
    box: { minLat: 37.8, maxLat: 41.8, minLng: -88.1, maxLng: -84.8 },
  },
  {
    name: "Iowa",
    aliases: ["ia"],
    centroid: { lat: 42.1, lng: -93.5 },
    box: { minLat: 40.4, maxLat: 43.5, minLng: -96.6, maxLng: -90.1 },
  },
  {
    name: "Kansas",
    aliases: ["ks"],
    centroid: { lat: 38.5, lng: -98.4 },
    box: { minLat: 37.0, maxLat: 40.0, minLng: -102.1, maxLng: -94.6 },
  },
  {
    name: "Kentucky",
    aliases: ["ky"],
    centroid: { lat: 37.5, lng: -85.3 },
    box: { minLat: 36.5, maxLat: 39.1, minLng: -89.6, maxLng: -81.9 },
  },
  {
    name: "Louisiana",
    aliases: ["la"],
    centroid: { lat: 31.1, lng: -92.0 },
    box: { minLat: 28.9, maxLat: 33.0, minLng: -94.0, maxLng: -88.8 },
  },
  {
    name: "Maine",
    aliases: ["me"],
    centroid: { lat: 45.4, lng: -69.2 },
    box: { minLat: 43.1, maxLat: 47.5, minLng: -71.1, maxLng: -66.9 },
  },
  {
    name: "Maryland",
    aliases: ["md"],
    centroid: { lat: 39.0, lng: -76.8 },
    box: { minLat: 37.9, maxLat: 39.7, minLng: -79.5, maxLng: -75.0 },
  },
  {
    name: "Massachusetts",
    aliases: ["ma"],
    centroid: { lat: 42.3, lng: -71.8 },
    box: { minLat: 41.2, maxLat: 42.9, minLng: -73.5, maxLng: -69.9 },
  },
  {
    name: "Michigan",
    aliases: ["mi"],
    centroid: { lat: 44.3, lng: -85.4 },
    box: { minLat: 41.7, maxLat: 48.3, minLng: -90.4, maxLng: -82.4 },
  },
  {
    name: "Minnesota",
    aliases: ["mn"],
    centroid: { lat: 46.3, lng: -94.3 },
    box: { minLat: 43.5, maxLat: 49.4, minLng: -97.2, maxLng: -89.5 },
  },
  {
    name: "Mississippi",
    aliases: ["ms"],
    centroid: { lat: 32.7, lng: -89.7 },
    box: { minLat: 30.2, maxLat: 35.0, minLng: -91.7, maxLng: -88.1 },
  },
  {
    name: "Missouri",
    aliases: ["mo"],
    centroid: { lat: 38.4, lng: -92.5 },
    box: { minLat: 36.0, maxLat: 40.6, minLng: -95.8, maxLng: -89.1 },
  },
  {
    name: "Montana",
    aliases: ["mt"],
    centroid: { lat: 47.0, lng: -109.6 },
    box: { minLat: 44.4, maxLat: 49.0, minLng: -116.1, maxLng: -104.0 },
  },
  {
    name: "Nebraska",
    aliases: ["ne"],
    centroid: { lat: 41.5, lng: -99.8 },
    box: { minLat: 40.0, maxLat: 43.0, minLng: -104.1, maxLng: -95.3 },
  },
  {
    name: "Nevada",
    aliases: ["nv"],
    centroid: { lat: 39.3, lng: -116.6 },
    box: { minLat: 35.0, maxLat: 42.0, minLng: -120.0, maxLng: -114.0 },
  },
  {
    name: "New Hampshire",
    aliases: ["nh"],
    centroid: { lat: 43.7, lng: -71.6 },
    box: { minLat: 42.7, maxLat: 45.3, minLng: -72.6, maxLng: -70.6 },
  },
  {
    name: "New Jersey",
    aliases: ["nj"],
    centroid: { lat: 40.2, lng: -74.7 },
    box: { minLat: 38.9, maxLat: 41.4, minLng: -75.6, maxLng: -73.9 },
  },
  {
    name: "New Mexico",
    aliases: ["nm"],
    centroid: { lat: 34.4, lng: -106.1 },
    box: { minLat: 31.3, maxLat: 37.0, minLng: -109.1, maxLng: -103.0 },
  },
  {
    name: "New York",
    aliases: ["ny"],
    centroid: { lat: 42.9, lng: -75.5 },
    box: { minLat: 40.5, maxLat: 45.0, minLng: -79.8, maxLng: -71.9 },
  },
  {
    name: "North Carolina",
    aliases: ["nc"],
    centroid: { lat: 35.5, lng: -79.4 },
    box: { minLat: 33.8, maxLat: 36.6, minLng: -84.3, maxLng: -75.5 },
  },
  {
    name: "North Dakota",
    aliases: ["nd"],
    centroid: { lat: 47.4, lng: -100.5 },
    box: { minLat: 45.9, maxLat: 49.0, minLng: -104.1, maxLng: -96.6 },
  },
  {
    name: "Ohio",
    aliases: ["oh"],
    centroid: { lat: 40.3, lng: -82.8 },
    box: { minLat: 38.4, maxLat: 42.0, minLng: -84.8, maxLng: -80.5 },
  },
  {
    name: "Oklahoma",
    aliases: ["ok"],
    centroid: { lat: 35.6, lng: -97.5 },
    box: { minLat: 33.6, maxLat: 37.0, minLng: -103.0, maxLng: -94.4 },
  },
  {
    name: "Oregon",
    aliases: ["or"],
    centroid: { lat: 43.9, lng: -120.6 },
    box: { minLat: 42.0, maxLat: 46.3, minLng: -124.6, maxLng: -116.5 },
  },
  {
    name: "Pennsylvania",
    aliases: ["pa"],
    centroid: { lat: 40.9, lng: -77.8 },
    box: { minLat: 39.7, maxLat: 42.3, minLng: -80.5, maxLng: -74.7 },
  },
  {
    name: "Rhode Island",
    aliases: ["ri"],
    centroid: { lat: 41.7, lng: -71.6 },
    box: { minLat: 41.1, maxLat: 42.0, minLng: -71.9, maxLng: -71.1 },
  },
  {
    name: "South Carolina",
    aliases: ["sc"],
    centroid: { lat: 33.9, lng: -80.9 },
    box: { minLat: 32.0, maxLat: 35.2, minLng: -83.4, maxLng: -78.5 },
  },
  {
    name: "South Dakota",
    aliases: ["sd"],
    centroid: { lat: 44.4, lng: -100.2 },
    box: { minLat: 42.5, maxLat: 45.9, minLng: -104.1, maxLng: -96.4 },
  },
  {
    name: "Tennessee",
    aliases: ["tn"],
    centroid: { lat: 35.9, lng: -86.4 },
    box: { minLat: 35.0, maxLat: 36.7, minLng: -90.3, maxLng: -81.6 },
  },
  {
    name: "Texas",
    aliases: ["tx"],
    centroid: { lat: 31.5, lng: -99.3 },
    box: { minLat: 25.8, maxLat: 36.5, minLng: -106.6, maxLng: -93.5 },
  },
  {
    name: "Utah",
    aliases: ["ut"],
    centroid: { lat: 39.3, lng: -111.7 },
    box: { minLat: 37.0, maxLat: 42.0, minLng: -114.1, maxLng: -109.0 },
  },
  {
    name: "Vermont",
    aliases: ["vt"],
    centroid: { lat: 44.1, lng: -72.7 },
    box: { minLat: 42.7, maxLat: 45.0, minLng: -73.4, maxLng: -71.5 },
  },
  {
    name: "Virginia",
    aliases: ["va"],
    centroid: { lat: 37.5, lng: -78.8 },
    box: { minLat: 36.5, maxLat: 39.5, minLng: -83.7, maxLng: -75.2 },
  },
  {
    name: "Washington",
    aliases: ["wa"],
    centroid: { lat: 47.4, lng: -120.5 },
    box: { minLat: 45.5, maxLat: 49.0, minLng: -124.8, maxLng: -116.9 },
  },
  {
    name: "West Virginia",
    aliases: ["wv"],
    centroid: { lat: 38.6, lng: -80.6 },
    box: { minLat: 37.2, maxLat: 40.6, minLng: -82.6, maxLng: -77.7 },
  },
  {
    name: "Wisconsin",
    aliases: ["wi"],
    centroid: { lat: 44.6, lng: -89.7 },
    box: { minLat: 42.5, maxLat: 47.1, minLng: -92.9, maxLng: -86.8 },
  },
  {
    name: "Wyoming",
    aliases: ["wy"],
    centroid: { lat: 43.0, lng: -107.6 },
    box: { minLat: 41.0, maxLat: 45.0, minLng: -111.1, maxLng: -104.1 },
  },
  {
    name: "District of Columbia",
    aliases: ["dc", "washington dc", "washington d.c."],
    centroid: { lat: 38.9, lng: -77.0 },
    box: { minLat: 38.8, maxLat: 39.0, minLng: -77.1, maxLng: -76.9 },
  },
];

const COUNTRY_CENTROIDS: Record<string, GeoPoint> = {
  "united states": { lat: 39.8, lng: -98.6 },
  "united states of america": { lat: 39.8, lng: -98.6 },
  "united kingdom": { lat: 54.0, lng: -2.5 },
  canada: { lat: 56.1, lng: -106.3 },
  australia: { lat: -25.3, lng: 133.8 },
  "new zealand": { lat: -41.3, lng: 174.8 },
  ireland: { lat: 53.1, lng: -8.0 },
  mexico: { lat: 23.6, lng: -102.5 },
};

const COUNTRIES: GeoRegion[] = locationSelection.countries.map((country) => {
  const key = country.country.toLowerCase();
  return {
    name: country.country,
    aliases: [country.iso3166],
    centroid: COUNTRY_CENTROIDS[key] ?? { lat: 0, lng: 0 },
  };
});

const REGIONS: GeoRegion[] = [...US_STATES, ...COUNTRIES];

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\./g, "");
}

export function findRegion(label: string): GeoRegion | undefined {
  const key = normalize(label);
  if (!key) return undefined;
  return REGIONS.find(
    (region) =>
      normalize(region.name) === key ||
      region.aliases.some((alias) => normalize(alias) === key)
  );
}

export function regionForPublicLocation(
  location: string
): GeoRegion | undefined {
  const direct = findRegion(location);
  if (direct) return direct;
  const cityState = location.split(",").map((part) => part.trim());
  if (cityState.length >= 2) {
    return findRegion(cityState[cityState.length - 1] ?? "");
  }
  return undefined;
}

export function haversineMiles(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function pointInRegion(point: GeoPoint, region: GeoRegion): boolean {
  if (!region.box) return false;
  return (
    point.lat >= region.box.minLat &&
    point.lat <= region.box.maxLat &&
    point.lng >= region.box.minLng &&
    point.lng <= region.box.maxLng
  );
}

export function parseLatLng(value: string): GeoPoint | undefined {
  const match = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return undefined;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined;
  return { lat, lng };
}

export function resolveQueryPoint(input: {
  location?: string;
  lat?: number;
  lng?: number;
}): { point?: GeoPoint; region?: GeoRegion; label?: string } {
  if (
    typeof input.lat === "number" &&
    typeof input.lng === "number" &&
    Number.isFinite(input.lat) &&
    Number.isFinite(input.lng)
  ) {
    return { point: { lat: input.lat, lng: input.lng } };
  }
  const location = input.location?.trim();
  if (!location) return {};
  const parsed = parseLatLng(location);
  if (parsed) return { point: parsed, label: location };
  const region = findRegion(location) ?? regionForPublicLocation(location);
  if (region && region.centroid.lat !== 0) {
    return { point: region.centroid, region, label: region.name };
  }
  return { label: location };
}
