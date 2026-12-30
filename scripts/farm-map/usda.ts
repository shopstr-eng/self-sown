import { readFile } from "fs/promises";
import { mapProductTaxonomy } from "../../utils/farm-map/products";
import { fetchCached, sleep } from "./http";
import { stateCode } from "./parse";
import type { SeedListing } from "./types";

const USDA_URLS = {
  "usda-onfarm":
    "https://www.usdalocalfoodportal.com/api/download/?directory=onfarmmarket",
  "usda-csa": "https://www.usdalocalfoodportal.com/api/download/?directory=csa",
  "usda-farmersmarkets":
    "https://www.usdalocalfoodportal.com/api/download/?directory=farmersmarket",
} as const;

export const USDA_MANUAL_DOWNLOAD =
  "https://www.usdalocalfoodportal.com/fe/datasharing/";

function asRows(body: string): Record<string, unknown>[] {
  const json = JSON.parse(body) as unknown;
  if (Array.isArray(json)) return json as Record<string, unknown>[];
  if (
    json &&
    typeof json === "object" &&
    Array.isArray((json as { data?: unknown[] }).data)
  ) {
    return (json as { data: Record<string, unknown>[] }).data;
  }
  return [];
}

function text(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

function num(row: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = Number(row[key]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

export function normalizeUsdaRows(
  source: keyof typeof USDA_URLS,
  rows: Record<string, unknown>[]
): SeedListing[] {
  return rows.flatMap((row, index) => {
    const name = text(row, [
      "listing_name",
      "name",
      "Listing_Name",
      "marketname",
    ]);
    if (!name) return [];
    const products = mapProductTaxonomy(
      String(text(row, ["products", "Products", "product"]) ?? "")
        .split(/[;,]/)
        .map((item) => item.trim())
        .filter(Boolean)
    );
    const listing: SeedListing = {
      source,
      sourceRecordId:
        text(row, ["listing_id", "id", "Listing_ID"]) ?? `${source}-${index}`,
      sourceUrl: USDA_MANUAL_DOWNLOAD,
      name,
      kind: source === "usda-farmersmarkets" ? "market" : "farm",
      products: products.length
        ? products
        : source === "usda-csa"
          ? ["produce"]
          : ["other"],
      rawMilk: false,
      regenerative: /organic|regenerative/i.test(
        String(row.production_methods ?? "")
      ),
      rawmiListed: false,
      phone: text(row, ["phone", "Phone"]),
      email: text(row, ["email", "Email"]),
      website: text(row, ["website", "Website", "media_website"]),
      address: text(row, ["location_address", "address", "street"]),
      city: text(row, ["location_city", "city"]),
      region: stateCode(text(row, ["location_state", "state"])),
      postalCode: text(row, ["location_zip", "zip"]),
      country: "US",
      lat: num(row, ["location_y", "lat", "latitude"]),
      lng: num(row, ["location_x", "lng", "longitude"]),
      locations: [],
      hidden: source === "usda-farmersmarkets",
    };
    return [listing];
  });
}

export async function loadUsdaSource(
  source: keyof typeof USDA_URLS,
  manualFile?: string
): Promise<{ listings: SeedListing[]; note: string }> {
  if (manualFile) {
    const body = await readFile(manualFile, "utf8");
    return {
      listings: normalizeUsdaRows(source, asRows(body)),
      note: `manual file ${manualFile}`,
    };
  }
  await sleep(5000);
  const page = await fetchCached(USDA_URLS[source], 5000);
  if (page.status === 403 || page.status === 429) {
    return {
      listings: [],
      note: `HTTP ${page.status}. Download the directory from ${USDA_MANUAL_DOWNLOAD} and rerun with --usda-file.`,
    };
  }
  if (!page.ok) return { listings: [], note: `HTTP ${page.status}` };
  try {
    return {
      listings: normalizeUsdaRows(source, asRows(page.body)),
      note: "bulk JSON",
    };
  } catch {
    return { listings: [], note: "USDA response was not JSON" };
  }
}
