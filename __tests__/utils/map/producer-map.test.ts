/** @jest-environment node */
import {
  productSatisfiesAllFilters,
  productSatisfiesCategoryFilter,
  productSatisfiesLocationFilter,
  productSatisfiesSearchFilter,
} from "@/utils/parsers/product-filter-helpers";
import {
  parseMapSearchInput,
  searchMapListings,
  type MapListing,
} from "@/utils/map/producer-map";
import {
  calculatorUrl,
  estimateFees,
  getPricing,
} from "@/utils/fees/farm-fees";

const washingtonMilk: MapListing = {
  id: "a",
  pubkey: "a".repeat(64),
  createdAt: 1,
  title: "Raw goat milk",
  summary: "Farm milk",
  publishedAt: "",
  images: ["https://example.com/milk.jpg"],
  categories: ["Milk"],
  location: "Washington",
  price: 6,
  currency: "USD",
  shippingType: "Pickup",
  totalCost: 6,
  pickupLocations: ["123 Secret Farm Road"],
  stallName: "Jumping Chicken Farm",
  stallUrl: "https://self-sown.com/stall/jumping-chicken",
};

const ukBeef: MapListing = {
  ...washingtonMilk,
  id: "b",
  pubkey: "b".repeat(64),
  title: "Beef share",
  categories: ["Beef"],
  location: "United Kingdom",
  shippingType: "Added Cost",
  pickupLocations: ["Hidden lane"],
  stallName: "Calf at Foot Dairy",
  stallUrl: "https://self-sown.com/stall/thecalfatfootdairy",
};

it("matches marketplace location, category and keyword filters", () => {
  const listings = [washingtonMilk, ukBeef];
  const filters = {
    selectedCategories: new Set(["Milk"]),
    selectedLocation: "Washington",
    selectedSearch: "milk",
  };
  const marketplace = listings.filter((product) =>
    productSatisfiesAllFilters(product, filters)
  );
  const map = searchMapListings(listings, {
    location: "Washington",
    category: "Milk",
    query: "milk",
  });
  expect(marketplace.map((row) => row.pubkey)).toEqual(
    map.producers.map((row) => row.pubkey)
  );
  expect(
    listings.filter(
      (product) =>
        productSatisfiesLocationFilter(product, "Washington") &&
        productSatisfiesCategoryFilter(product, new Set(["Milk"])) &&
        productSatisfiesSearchFilter(product, "milk")
    )
  ).toHaveLength(1);
});

it("returns public location fields and omits pickup street addresses", () => {
  const result = searchMapListings([washingtonMilk], {
    location: "Washington",
  });
  expect(result.producers[0]).toMatchObject({
    name: "Jumping Chicken Farm",
    location: "Washington",
    categories: ["Milk"],
    stallUrl: "https://self-sown.com/stall/jumping-chicken",
    pickup: true,
    delivery: false,
  });
  expect(JSON.stringify(result)).not.toContain("Secret Farm Road");
  expect(JSON.stringify(result)).not.toContain("pickupLocations");
});

it("includes a Washington producer when searching near Port Angeles", () => {
  const result = searchMapListings([washingtonMilk, ukBeef], {
    lat: 48.1181,
    lng: -123.4307,
    radiusMiles: 50,
  });
  expect(result.producers.map((row) => row.name)).toEqual([
    "Jumping Chicken Farm",
  ]);
  expect(result.producers[0]?.distanceMiles).toBe(0);
});

it("parses query aliases used by the map page and CLI", () => {
  expect(
    parseMapSearchInput({
      location: "Washington",
      radius: "25",
      q: "milk",
      pickup: "1",
    })
  ).toMatchObject({
    location: "Washington",
    radiusMiles: 25,
    query: "milk",
    pickup: true,
  });
});

it("adds a prefilled calculator URL to pricing and estimates", () => {
  expect(getPricing().calculatorUrl).toBe(
    "https://self-sown.com/tools/farm-fee-calculator"
  );
  const estimate = estimateFees({
    monthlySales: 2000,
    orderCount: 40,
    averageOrderValue: 50,
    currentPlatform: "barn2door",
  });
  expect(estimate.calculatorUrl).toBe(
    calculatorUrl({
      monthlySales: 2000,
      orderCount: 40,
      averageOrderValue: 50,
      currentPlatform: "barn2door",
    })
  );
  expect(estimate.calculatorUrl).toContain("monthlySales=2000");
  expect(estimate.selfSown[0]?.monthly.platformCents).toBe(0);
});
