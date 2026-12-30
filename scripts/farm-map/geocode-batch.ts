import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { sleep } from "./http";
import type { SeedListing } from "./types";

const CACHE = path.join(process.cwd(), "scripts/farm-map/.cache/geocode.json");

type Cache = Record<string, { lat: number; lng: number } | null>;

function keyFor(listing: SeedListing): string {
  return [listing.address, listing.city, listing.region, listing.postalCode]
    .filter(Boolean)
    .join(", ")
    .toLowerCase();
}

export async function geocodeMissing(listings: SeedListing[]): Promise<{
  geocoded: number;
  failed: number;
}> {
  await mkdir(path.dirname(CACHE), { recursive: true });
  let cache: Cache = {};
  try {
    cache = JSON.parse(await readFile(CACHE, "utf8")) as Cache;
  } catch {
    cache = {};
  }
  for (const [key, value] of Object.entries(cache)) {
    if (!value) delete cache[key];
  }
  const pending = listings.filter(
    (listing) => (listing.lat == null || listing.lng == null) && keyFor(listing)
  );
  let geocoded = 0;
  let failed = 0;
  for (let i = 0; i < pending.length; i += 100) {
    const batch = pending.slice(i, i + 100);
    const uncached = batch.filter((listing) => !(keyFor(listing) in cache));
    if (uncached.length) {
      const csv = uncached
        .map((listing, index) =>
          [
            String(index),
            listing.address && /\d/.test(listing.address)
              ? listing.address
              : "",
            listing.city ?? "",
            listing.region ?? "",
            listing.postalCode ?? "",
          ]
            .map((value) => `"${value.replace(/"/g, "")}"`)
            .join(",")
        )
        .join("\n");
      const form = new FormData();
      form.set("benchmark", "Public_AR_Current");
      form.set("vintage", "Current_Current");
      const csvPath = path.join(path.dirname(CACHE), "census-batch.csv");
      await writeFile(csvPath, csv);
      const { openAsBlob } = await import("fs");
      form.set(
        "addressFile",
        await openAsBlob(csvPath, { type: "text/csv" }),
        "addresses.csv"
      );
      await sleep(1500);
      let response: Response;
      try {
        response = await fetch(
          "https://geocoding.geo.census.gov/geocoder/locations/addressbatch",
          { method: "POST", body: form }
        );
      } catch {
        await sleep(3000);
        response = await fetch(
          "https://geocoding.geo.census.gov/geocoder/locations/addressbatch",
          { method: "POST", body: form }
        );
      }
      const body = await response.text();
      if (!response.ok) {
        throw new Error(`Census geocoder HTTP ${response.status}`);
      }
      const lines = body.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        const cols = [...line.matchAll(/"([^"]*)"/g)].map(
          (match) => match[1] ?? ""
        );
        const index = Number(cols[0]);
        const listing = uncached[index];
        if (!listing) continue;
        const matched = cols[2] === "Match";
        const coords = cols[5]?.split(",");
        if (matched && coords && coords.length === 2) {
          cache[keyFor(listing)] = {
            lng: Number(coords[0]),
            lat: Number(coords[1]),
          };
        } else {
          cache[keyFor(listing)] = null;
        }
      }
      await writeFile(CACHE, JSON.stringify(cache));
    }
    for (const listing of batch) {
      let hit = cache[keyFor(listing)];
      if (!hit && listing.city && listing.region) {
        hit = await geocodeTown(listing.city, listing.region);
        cache[keyFor(listing)] = hit;
        await writeFile(CACHE, JSON.stringify(cache));
      }
      if (hit) {
        listing.lat = hit.lat;
        listing.lng = hit.lng;
        geocoded += 1;
      } else {
        failed += 1;
      }
    }
  }
  return { geocoded, failed };
}

async function geocodeTown(
  city: string,
  region: string
): Promise<{ lat: number; lng: number } | null> {
  await sleep(1100);
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("city", city);
  url.searchParams.set("state", region);
  url.searchParams.set("country", "USA");
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "Self-sown farm map (https://self-sown.com)" },
    });
  } catch {
    await sleep(2000);
    response = await fetch(url, {
      headers: { "User-Agent": "Self-sown farm map (https://self-sown.com)" },
    });
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error(`Nominatim HTTP ${response.status}`);
  }
  if (!response.ok) return null;
  const rows = (await response.json()) as Array<{ lat?: string; lon?: string }>;
  const lat = Number(rows[0]?.lat);
  const lng = Number(rows[0]?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}
