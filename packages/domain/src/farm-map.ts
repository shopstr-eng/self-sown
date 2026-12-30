export const FARM_MAP_PRODUCTS = [
  "dairy",
  "eggs",
  "beef",
  "pork",
  "poultry",
  "produce",
  "honey",
  "flowers",
  "other",
] as const;

export type FarmMapProduct = (typeof FARM_MAP_PRODUCTS)[number];

export const FARM_MAP_KINDS = [
  "farm",
  "ranch",
  "dairy",
  "food_business",
  "market",
  "retailer",
  "other",
] as const;

export type FarmMapKind = (typeof FARM_MAP_KINDS)[number];

export const FARM_MAP_LOCATION_TYPES = [
  "farmers_market",
  "pickup",
  "store",
  "drop_point",
  "other",
] as const;

export type FarmMapLocationType = (typeof FARM_MAP_LOCATION_TYPES)[number];

export const FARM_MAP_CLAIM_METHODS = [
  "email_code",
  "website_meta",
  "dns_txt",
  "stall_link",
  "manual",
] as const;

export type FarmMapClaimMethod = (typeof FARM_MAP_CLAIM_METHODS)[number];

export type FarmMapPinKind = "self_sown" | "directory" | "off_farm";

export type FarmMapLocationPrecision = "exact" | "area" | "town";

export type FarmMapClaimStatus =
  | "unclaimed"
  | "pending"
  | "claimed"
  | "disputed";

export type FarmMapVisibility = "visible" | "hidden" | "removed";

export const FARM_MAP_PRODUCT_LABELS: Record<FarmMapProduct, string> = {
  dairy: "Dairy",
  eggs: "Eggs",
  beef: "Beef",
  pork: "Pork",
  poultry: "Poultry",
  produce: "Produce",
  honey: "Honey",
  flowers: "Flowers",
  other: "Other",
};

export const FARM_MAP_KIND_LABELS: Record<FarmMapKind, string> = {
  farm: "Farm",
  ranch: "Ranch",
  dairy: "Dairy",
  food_business: "Food business",
  market: "Market",
  retailer: "Retailer",
  other: "Other",
};

export const FARM_MAP_LOCATION_TYPE_LABELS: Record<FarmMapLocationType, string> =
  {
    farmers_market: "Farmers market",
    pickup: "Pickup spot",
    store: "Store",
    drop_point: "Drop point",
    other: "Other",
  };

export const FARM_MAP_PIN_KIND_LABELS: Record<FarmMapPinKind, string> = {
  self_sown: "Self-sown seller",
  directory: "Directory listing",
  off_farm: "Off-farm location",
};

export const FARM_MAP_DISTANCES = [10, 25, 50, 100] as const;

export type FarmMapDistance = (typeof FARM_MAP_DISTANCES)[number];

export interface FarmMapPin {
  id: string;
  slug: string;
  name: string;
  lat: number;
  lng: number;
  kind: FarmMapPinKind;
  listingKind: FarmMapKind;
  claimStatus: FarmMapClaimStatus;
  selfSown: boolean;
  rawMilk: boolean;
  regenerative: boolean;
  products: FarmMapProduct[];
  city: string | null;
  region: string | null;
  precision: FarmMapLocationPrecision;
  stallSlug: string | null;
  distanceMiles: number | null;
}

export interface FarmMapOffFarmLocation {
  id: string;
  name: string;
  locationType: FarmMapLocationType;
  address: string | null;
  city: string | null;
  region: string | null;
  lat: number | null;
  lng: number | null;
  schedule: string | null;
}

export interface FarmMapSource {
  source: string;
  sourceUrl: string | null;
  sourceName: string;
}

export interface FarmMapListingDetail extends FarmMapPin {
  description: string | null;
  services: string[];
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  imageUrl: string | null;
  locations: FarmMapOffFarmLocation[];
  sources: FarmMapSource[];
  rawmiListed: boolean;
}

export interface FarmMapListResponse {
  listings: FarmMapPin[];
  total: number;
  nextCursor: string | null;
}

export interface FarmMapSuggestion {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  region: string | null;
  source: string | null;
  reasons: string[];
}

export interface FarmMapMyPin {
  id: string | null;
  slug: string | null;
  name: string;
  address: string | null;
  city: string | null;
  region: string | null;
  lat: number | null;
  lng: number | null;
  precision: FarmMapLocationPrecision;
  visible: boolean;
  stallSlug: string | null;
  locations: FarmMapOffFarmLocation[];
}

export function isFarmMapProduct(value: string): value is FarmMapProduct {
  return (FARM_MAP_PRODUCTS as readonly string[]).includes(value);
}

export function isSelfSownPin(pin: {
  ownerPubkey?: string | null;
  stallSlug?: string | null;
  claimStatus?: string | null;
}): boolean {
  return Boolean(
    pin.stallSlug && (pin.claimStatus === "claimed" || pin.ownerPubkey)
  );
}
