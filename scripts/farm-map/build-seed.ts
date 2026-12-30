import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { fetchCached, robotsAllows } from "./http";
import {
  attachRetailLocations,
  parseGetRawMilk,
  parseRawmi,
  parseRealMilk,
} from "./parse";
import { enrichGetRawMilk } from "./enrich-getrawmilk";
import { loadEatwild } from "./eatwild";
import { loadUsdaSource } from "./usda";
import { geocodeMissing } from "./geocode-batch";
import { dedupeListings } from "./dedupe";
import { decode } from "./parse";
import type { SeedDataset, SeedListing } from "./types";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function junk(listing: SeedListing): string | null {
  if (!listing.name.trim()) return "missing name";
  if (listing.country !== "US") return "outside the US";
  if (/test farm|example farm|lorem/i.test(listing.name))
    return "placeholder name";
  return null;
}

async function main() {
  const enrichLimit = Number(arg("--enrich-limit") ?? "40");
  const outDir = path.join(process.cwd(), "scripts/farm-map/out");
  await mkdir(outDir, { recursive: true });

  const dropped: string[] = [];
  const sourceCounts: Record<string, number> = {};

  if (
    !(await robotsAllows("https://rawmilkinstitute.org", "/listed-farmers"))
  ) {
    throw new Error("RAWMI robots.txt disallows listed farmers");
  }
  const rawmiPage = await fetchCached(
    "https://rawmilkinstitute.org/listed-farmers",
    2000
  );
  const rawmi = parseRawmi(rawmiPage.body);
  dropped.push(...rawmi.dropped);
  sourceCounts.rawmi = rawmi.listings.length;

  const rawmilkPage = await fetchCached(
    "https://getrawmilk.com/map/listings.json",
    2000
  );
  const rawmilkRows = JSON.parse(rawmilkPage.body) as unknown[];
  const rawmilk = parseGetRawMilk(rawmilkRows as never);
  dropped.push(
    ...rawmilk.dropped
      .filter((item) => item.endsWith("outside the US"))
      .slice(0, 0)
  );
  const nonUs = rawmilk.dropped.length;
  sourceCounts.getrawmilkFarms = rawmilk.farms.length;
  sourceCounts.getrawmilkRetail = rawmilk.retail.length;
  sourceCounts.getrawmilkNonUsDropped = nonUs;

  const enrich = await enrichGetRawMilk(rawmilk.farms, enrichLimit);
  const attached = attachRetailLocations(rawmilk.farms, rawmilk.retail);

  const realmilkPage = await fetchCached(
    "https://realmilk.com/real-milk-finder/",
    10000
  );
  const realmilk = parseRealMilk(realmilkPage.body);
  dropped.push(...realmilk.dropped);
  sourceCounts.realmilk = realmilk.listings.length;

  const usdaFiles = {
    "usda-onfarm": arg("--usda-onfarm"),
    "usda-csa": arg("--usda-csa"),
    "usda-farmersmarkets": arg("--usda-farmersmarkets"),
  } as const;
  const usdaNotes: Record<string, string> = {};
  const usdaListings: SeedListing[] = [];
  for (const source of [
    "usda-onfarm",
    "usda-csa",
    "usda-farmersmarkets",
  ] as const) {
    const loaded = await loadUsdaSource(source, usdaFiles[source]);
    usdaNotes[source] = loaded.note;
    sourceCounts[source] = loaded.listings.length;
    usdaListings.push(...loaded.listings);
  }

  const eatwild = await loadEatwild();
  sourceCounts.eatwild = eatwild.listings.length;

  const combined = [
    ...rawmi.listings,
    ...attached.farms,
    ...attached.hiddenRetail,
    ...realmilk.listings,
    ...usdaListings,
    ...eatwild.listings,
  ];
  const kept: SeedListing[] = [];
  for (const listing of combined) {
    const reason = junk(listing);
    if (reason) dropped.push(`${listing.name}: ${reason}`);
    else kept.push(listing);
  }

  const geocode = await geocodeMissing(kept);
  const withCoords = kept.filter(
    (listing) => listing.lat != null && listing.lng != null
  );
  for (const listing of kept) {
    if (listing.lat == null || listing.lng == null) {
      dropped.push(`${listing.name}: no coordinates after geocoding`);
    }
  }
  for (const listing of withCoords) {
    listing.name = decode(listing.name);
    if (listing.city) listing.city = decode(listing.city);
  }
  const deduped = dedupeListings(withCoords);

  const dataset: SeedDataset = {
    generatedAt: new Date().toISOString(),
    listings: deduped.listings,
    report: {
      sourceCounts,
      afterJunkFilter: kept.length,
      withCoordinates: withCoords.length,
      afterDedupe: deduped.listings.length,
      mergedDuplicates: deduped.merged,
      geocode,
      enrich,
      usdaNotes,
      eatwild: eatwild.note,
      droppedCount: dropped.length,
      droppedSample: dropped.slice(0, 40),
      contact: {
        phoneOrEmail: deduped.listings.filter(
          (item) => item.phone || item.email
        ).length,
        website: deduped.listings.filter((item) => item.website).length,
        products: deduped.listings.filter((item) => item.products.length > 0)
          .length,
      },
    },
  };
  const seedPath = path.join(outDir, "seed.json");
  await writeFile(seedPath, JSON.stringify(dataset));
  await writeFile(
    path.join(outDir, "report.json"),
    JSON.stringify(dataset.report, null, 2)
  );
  console.log(JSON.stringify({ seedPath, report: dataset.report }, null, 2));
}

void main();
