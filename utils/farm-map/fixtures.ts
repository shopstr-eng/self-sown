import type {
  FarmMapListingDetail,
  FarmMapMyPin,
  FarmMapPin,
  FarmMapSuggestion,
} from "@self-sown/domain";

export const FARM_MAP_FIXTURE_PINS: FarmMapPin[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "willow-creek-dairy",
    name: "Willow Creek Dairy",
    lat: 38.5816,
    lng: -121.4944,
    kind: "self_sown",
    listingKind: "dairy",
    claimStatus: "claimed",
    selfSown: true,
    rawMilk: true,
    regenerative: true,
    products: ["dairy", "eggs"],
    city: "Sacramento",
    region: "CA",
    precision: "exact",
    stallSlug: "willow-creek-dairy",
    distanceMiles: null,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "red-barn-eggs",
    name: "Red Barn Eggs",
    lat: 38.561,
    lng: -121.452,
    kind: "directory",
    listingKind: "farm",
    claimStatus: "unclaimed",
    selfSown: false,
    rawMilk: false,
    regenerative: false,
    products: ["eggs", "poultry"],
    city: "Sacramento",
    region: "CA",
    precision: "exact",
    stallSlug: null,
    distanceMiles: null,
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    slug: "oak-hill-produce",
    name: "Oak Hill Produce",
    lat: 38.52,
    lng: -121.41,
    kind: "directory",
    listingKind: "farm",
    claimStatus: "unclaimed",
    selfSown: false,
    rawMilk: false,
    regenerative: true,
    products: ["produce", "honey"],
    city: "Sacramento",
    region: "CA",
    precision: "area",
    stallSlug: null,
    distanceMiles: null,
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    slug: "river-road-ranch",
    name: "River Road Ranch",
    lat: 38.521,
    lng: -121.408,
    kind: "directory",
    listingKind: "ranch",
    claimStatus: "unclaimed",
    selfSown: false,
    rawMilk: false,
    regenerative: false,
    products: ["beef"],
    city: "Sacramento",
    region: "CA",
    precision: "exact",
    stallSlug: null,
    distanceMiles: null,
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    slug: "southside-honey",
    name: "Southside Honey",
    lat: 38.519,
    lng: -121.412,
    kind: "directory",
    listingKind: "farm",
    claimStatus: "unclaimed",
    selfSown: false,
    rawMilk: false,
    regenerative: false,
    products: ["honey"],
    city: "Sacramento",
    region: "CA",
    precision: "exact",
    stallSlug: null,
    distanceMiles: null,
  },
];

export const FARM_MAP_FIXTURE_DETAILS: Record<string, FarmMapListingDetail> = {
  "willow-creek-dairy": {
    ...FARM_MAP_FIXTURE_PINS[0]!,
    description: "Pasture dairy with a farm store and Saturday market stall.",
    services: ["Farm store", "Herd share"],
    phone: "916-555-0142",
    email: "hello@willowcreek.example",
    website: "https://willowcreek.example",
    address: "1200 River Road",
    imageUrl: null,
    rawmiListed: true,
    locations: [
      {
        id: "loc-1",
        name: "Sacramento Saturday Market",
        locationType: "farmers_market",
        address: "1000 Front Street",
        city: "Sacramento",
        region: "CA",
        lat: 38.583,
        lng: -121.505,
        schedule: "Saturday 8am to 12pm",
      },
    ],
    sources: [
      {
        source: "seller",
        sourceUrl: null,
        sourceName: "Self-sown seller",
      },
    ],
  },
  "red-barn-eggs": {
    ...FARM_MAP_FIXTURE_PINS[1]!,
    description: null,
    services: [],
    phone: "916-555-0199",
    email: "eggs@redbarn.example",
    website: "https://redbarn.example",
    address: "88 Barn Lane",
    imageUrl: null,
    rawmiListed: false,
    locations: [
      {
        id: "loc-2",
        name: "Midtown pickup",
        locationType: "pickup",
        address: "400 20th Street",
        city: "Sacramento",
        region: "CA",
        lat: 38.572,
        lng: -121.484,
        schedule: "Wednesday afternoon",
      },
    ],
    sources: [
      {
        source: "usda-onfarm",
        sourceUrl: "https://www.usdalocalfoodportal.com/",
        sourceName: "USDA Local Food Directories",
      },
    ],
  },
};

for (const pin of FARM_MAP_FIXTURE_PINS) {
  if (!FARM_MAP_FIXTURE_DETAILS[pin.slug]) {
    FARM_MAP_FIXTURE_DETAILS[pin.slug] = {
      ...pin,
      description: null,
      services: [],
      phone: null,
      email: null,
      website: null,
      address: null,
      imageUrl: null,
      rawmiListed: false,
      locations: [],
      sources: [
        {
          source: "getrawmilk",
          sourceUrl: "https://getrawmilk.com/map",
          sourceName: "getrawmilk.com",
        },
      ],
    };
  }
}

export const FARM_MAP_FIXTURE_SUGGESTIONS: FarmMapSuggestion[] = [
  {
    id: FARM_MAP_FIXTURE_PINS[1]!.id,
    slug: "red-barn-eggs",
    name: "Red Barn Eggs",
    city: "Sacramento",
    region: "CA",
    source: "USDA Local Food Directories",
    reasons: ["Same name", "Same town"],
  },
];

export const FARM_MAP_FIXTURE_MY_PIN: FarmMapMyPin = {
  id: FARM_MAP_FIXTURE_PINS[0]!.id,
  slug: "willow-creek-dairy",
  name: "Willow Creek Dairy",
  address: "1200 River Road",
  city: "Sacramento",
  region: "CA",
  lat: 38.5816,
  lng: -121.4944,
  precision: "exact",
  visible: true,
  stallSlug: "willow-creek-dairy",
  locations: FARM_MAP_FIXTURE_DETAILS["willow-creek-dairy"]!.locations,
};

export function farmMapFixturesEnabled(): boolean {
  return (
    process.env.FARM_MAP_USE_FIXTURES === "1" ||
    process.env.NEXT_PUBLIC_FARM_MAP_USE_FIXTURES === "1" ||
    !process.env.DATABASE_URL
  );
}
