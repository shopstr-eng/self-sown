import { fetchCached, robotsAllows } from "./http";
import { stateCode } from "./parse";
import type { SeedListing } from "./types";

type EatwildPin = {
  id: number;
  name: string;
  city?: string;
  state?: string;
  lat?: number;
  lng?: number;
  profileUrl?: string;
};

export async function loadEatwild(): Promise<{
  listings: SeedListing[];
  note: string;
}> {
  const origin = "https://eatwild.com";
  if (!(await robotsAllows(origin, "/find-farms.php"))) {
    return { listings: [], note: "robots.txt disallows find-farms.php" };
  }
  const page = await fetchCached(`${origin}/find-farms.php`, 2000);
  if (page.status === 403 || page.status === 429) {
    return { listings: [], note: `HTTP ${page.status}` };
  }
  if (!page.ok) return { listings: [], note: `HTTP ${page.status}` };
  const match = page.body.match(/const farmMapPins = (\[[\s\S]*?\]);/);
  if (!match) return { listings: [], note: "farmMapPins JSON was not found" };
  const pins = JSON.parse(match[1]!) as EatwildPin[];
  const listings = pins.flatMap((pin) => {
    if (!pin.name || pin.lat == null || pin.lng == null) return [];
    const listing: SeedListing = {
      source: "eatwild",
      sourceRecordId: String(pin.id),
      sourceUrl: pin.profileUrl
        ? `${origin}/${pin.profileUrl}`
        : `${origin}/find-farms.php`,
      name: pin.name,
      kind: "farm",
      products: [],
      rawMilk: false,
      regenerative: true,
      rawmiListed: false,
      phone: null,
      email: null,
      website: null,
      address: null,
      city: pin.city ?? null,
      region: stateCode(pin.state) ?? pin.state ?? null,
      postalCode: null,
      country: "US",
      lat: pin.lat,
      lng: pin.lng,
      locations: [],
      hidden: false,
    };
    return [listing];
  });
  return {
    listings,
    note: "directory index JSON only; product tags and contact stay on profile pages and were not copied",
  };
}
