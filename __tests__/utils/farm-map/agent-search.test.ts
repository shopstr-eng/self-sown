/** @jest-environment node */
import { listPublicListings } from "@/utils/farm-map/queries";
import { parseFarmMapQuery } from "@/utils/farm-map/url-filters";
import {
  searchFarmMapForAgents,
  withFarmUrls,
} from "@/utils/farm-map/agent-search";
import { FARM_MAP_FIXTURE_PINS } from "@/utils/farm-map/fixtures";

const ORIGINAL_FIXTURES = process.env.FARM_MAP_USE_FIXTURES;

beforeAll(() => {
  process.env.FARM_MAP_USE_FIXTURES = "1";
});

afterAll(() => {
  if (ORIGINAL_FIXTURES === undefined) delete process.env.FARM_MAP_USE_FIXTURES;
  else process.env.FARM_MAP_USE_FIXTURES = ORIGINAL_FIXTURES;
});

it("matches the public farm map query for the same filters", async () => {
  const filters = parseFarmMapQuery({
    q: "dairy",
    product: "dairy",
    raw: "1",
  });
  const website = await listPublicListings(filters, 50, null);
  const agent = await searchFarmMapForAgents({
    q: "dairy",
    product: "dairy",
    raw: true,
  });
  expect(agent.listings.map((row) => row.slug)).toEqual(
    website.listings.map((row) => row.slug)
  );
  expect(agent.total).toBe(website.total);
  expect(agent.listings.every((row) => row.farmUrl.includes("/farms/"))).toBe(
    true
  );
});

it("does not add private listing fields beyond the public pin", async () => {
  const agent = await searchFarmMapForAgents({ q: "Willow" });
  const pin = FARM_MAP_FIXTURE_PINS.find(
    (row) => row.slug === "willow-creek-dairy"
  )!;
  expect(agent.listings[0]).toMatchObject({
    slug: pin.slug,
    lat: pin.lat,
    lng: pin.lng,
    precision: pin.precision,
  });
  expect(JSON.stringify(agent.listings)).not.toMatch(
    /"address"|"phone"|"email"/
  );
  expect(
    withFarmUrls({ listings: [pin], total: 1, nextCursor: null })[0]
  ).toMatchObject({
    farmUrl: expect.stringContaining("/farms/willow-creek-dairy"),
  });
});
