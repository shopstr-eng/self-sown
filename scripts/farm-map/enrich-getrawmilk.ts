import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { fetchCached, robotsAllows } from "./http";
import { parseGetRawMilkDetail } from "./parse";
import type { SeedListing } from "./types";

const STATE = path.join(
  process.cwd(),
  "scripts/farm-map/.cache/getrawmilk-enrich.json"
);

export async function enrichGetRawMilk(
  listings: SeedListing[],
  limit: number
): Promise<{
  attempted: number;
  enriched: number;
  remaining: number;
  stopped: string | null;
}> {
  if (!(await robotsAllows("https://getrawmilk.com", "/map/"))) {
    return {
      attempted: 0,
      enriched: 0,
      remaining: listings.length,
      stopped: "robots.txt disallows detail pages",
    };
  }
  await mkdir(path.dirname(STATE), { recursive: true });
  let done: Record<string, boolean> = {};
  try {
    done = JSON.parse(await readFile(STATE, "utf8")) as Record<string, boolean>;
  } catch {
    done = {};
  }
  let attempted = 0;
  let enriched = 0;
  let stopped: string | null = null;
  for (const listing of listings) {
    if (done[listing.sourceRecordId]) {
      const page = await fetchCached(
        `https://getrawmilk.com/map/${listing.sourceRecordId}`,
        0
      );
      if (page.ok) applyDetail(listing, parseGetRawMilkDetail(page.body));
      continue;
    }
    if (limit <= 0 || attempted >= limit) break;
    const page = await fetchCached(
      `https://getrawmilk.com/map/${listing.sourceRecordId}`,
      2000
    );
    attempted += 1;
    if (page.status === 403 || page.status === 429) {
      stopped = `HTTP ${page.status}`;
      break;
    }
    if (!page.ok) continue;
    const detail = parseGetRawMilkDetail(page.body);
    applyDetail(listing, detail);
    done[listing.sourceRecordId] = true;
    enriched += 1;
    await writeFile(
      path.join(
        process.cwd(),
        "scripts/farm-map/.cache",
        `getrawmilk-${String(listing.sourceRecordId).replace(/[^A-Za-z0-9._-]/g, "_")}.json`
      ),
      JSON.stringify(detail)
    );
    await writeFile(STATE, JSON.stringify(done));
  }
  const remaining = listings.filter(
    (listing) => !done[listing.sourceRecordId]
  ).length;
  return { attempted, enriched, remaining, stopped };
}

function applyDetail(
  listing: SeedListing,
  detail: {
    address: string | null;
    phone: string | null;
    website: string | null;
  }
) {
  listing.address ||= detail.address;
  listing.phone ||= detail.phone;
  listing.website ||= detail.website;
}
