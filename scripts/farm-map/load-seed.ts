import { readFile } from "fs/promises";
import { Pool } from "pg";
import { ensureFarmMapSchema } from "../../utils/db/farm-map-schema";
import {
  normalizeFarmName,
  slugifyFarmName,
} from "../../utils/farm-map/normalize";
import { publicCoordinates } from "../../utils/farm-map/privacy";
import type { SeedDataset, SeedListing } from "./types";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function isLocalDatabase(url: string): boolean {
  return /localhost|127\.0\.0\.1/.test(url);
}

async function uniqueSlug(
  pool: Pool,
  name: string,
  city: string | null
): Promise<string> {
  const base = slugifyFarmName(name, city);
  for (let i = 0; i < 30; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const existing = await pool.query(
      `SELECT 1 FROM map_listings WHERE slug = $1`,
      [slug]
    );
    if (existing.rowCount === 0) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function upsertListing(
  pool: Pool,
  listing: SeedListing,
  visibility: "hidden" | "visible"
): Promise<string> {
  const sources = (
    listing as SeedListing & {
      sources?: Array<{
        source: string;
        sourceRecordId: string;
        sourceUrl: string | null;
      }>;
    }
  ).sources ?? [
    {
      source: listing.source,
      sourceRecordId: listing.sourceRecordId,
      sourceUrl: listing.sourceUrl,
    },
  ];
  let listingId: string | null = null;
  for (const source of sources) {
    const found = await pool.query(
      `SELECT listing_id FROM map_listing_sources WHERE source = $1 AND source_record_id = $2`,
      [source.source, source.sourceRecordId]
    );
    if (found.rows[0]?.listing_id) {
      listingId = found.rows[0].listing_id as string;
      break;
    }
  }
  const precision = "exact";
  const pub =
    listing.lat != null && listing.lng != null
      ? publicCoordinates({ lat: listing.lat, lng: listing.lng, precision })
      : null;
  if (!listingId) {
    const slug = await uniqueSlug(pool, listing.name, listing.city);
    const inserted = await pool.query(
      `INSERT INTO map_listings (
        slug, name, normalized_name, kind, products, raw_milk, regenerative, rawmi_listed,
        phone, email, website, address, city, region, postal_code, country,
        lat, lng, public_lat, public_lng, location_precision, geohash,
        origin, claim_status, visibility, show_on_map
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,
        $9,$10,$11,$12,$13,$14,$15,'US',
        $16,$17,$18,$19,'exact',$20,
        'import','unclaimed',$21,$22
      ) RETURNING id`,
      [
        slug,
        listing.name,
        normalizeFarmName(listing.name) || listing.name.toLowerCase(),
        listing.kind,
        listing.products,
        listing.rawMilk,
        listing.regenerative,
        listing.rawmiListed,
        listing.phone,
        listing.email,
        listing.website,
        listing.address,
        listing.city,
        listing.region,
        listing.postalCode,
        listing.lat,
        listing.lng,
        pub?.lat ?? null,
        pub?.lng ?? null,
        pub?.geohash ?? null,
        visibility,
        listing.kind !== "retailer" && listing.kind !== "market",
      ]
    );
    listingId = inserted.rows[0].id as string;
  } else {
    await pool.query(
      `UPDATE map_listings SET
        name = $2, products = $3, raw_milk = $4, regenerative = $5, rawmi_listed = rawmi_listed OR $6,
        phone = COALESCE($7, phone), email = COALESCE($8, email), website = COALESCE($9, website),
        address = COALESCE($10, address), city = COALESCE($11, city), region = COALESCE($12, region),
        lat = COALESCE($13, lat), lng = COALESCE($14, lng),
        public_lat = COALESCE($15, public_lat), public_lng = COALESCE($16, public_lng),
        geohash = COALESCE($17, geohash), updated_at = now()
      WHERE id = $1 AND claim_status = 'unclaimed' AND owner_pubkey IS NULL`,
      [
        listingId,
        listing.name,
        listing.products,
        listing.rawMilk,
        listing.regenerative,
        listing.rawmiListed,
        listing.phone,
        listing.email,
        listing.website,
        listing.address,
        listing.city,
        listing.region,
        listing.lat,
        listing.lng,
        pub?.lat ?? null,
        pub?.lng ?? null,
        pub?.geohash ?? null,
      ]
    );
  }
  for (const source of sources) {
    await pool.query(
      `INSERT INTO map_listing_sources (listing_id, source, source_record_id, source_url, raw)
       VALUES ($1,$2,$3,$4,'{}'::jsonb)
       ON CONFLICT (source, source_record_id) DO UPDATE SET listing_id = EXCLUDED.listing_id`,
      [listingId, source.source, source.sourceRecordId, source.sourceUrl]
    );
  }
  await pool.query(
    `DELETE FROM map_listing_locations WHERE listing_id = $1 AND source = 'getrawmilk'`,
    [listingId]
  );
  for (const location of listing.locations) {
    await pool.query(
      `INSERT INTO map_listing_locations
        (listing_id, name, location_type, address, city, region, lat, lng, schedule, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        listingId,
        location.name,
        location.locationType,
        location.address,
        location.city,
        location.region,
        location.lat,
        location.lng,
        location.schedule,
        location.source,
      ]
    );
  }
  return listingId!;
}

async function main() {
  const file = arg("--file");
  const databaseUrl = process.env.DATABASE_URL;
  if (!file || !databaseUrl) {
    console.error(
      "Usage: DATABASE_URL=... pnpm exec tsx scripts/farm-map/load-seed.ts --file scripts/farm-map/out/seed.json [--publish-local]"
    );
    process.exit(1);
  }
  const publishLocal = process.argv.includes("--publish-local");
  if (publishLocal && !isLocalDatabase(databaseUrl)) {
    console.error(
      "Refusing --publish-local because DATABASE_URL is not a local database."
    );
    process.exit(1);
  }
  if (
    !isLocalDatabase(databaseUrl) &&
    process.env.FARM_MAP_ALLOW_PRODUCTION_LOAD !== "1"
  ) {
    console.error(
      "Refusing to write a non-local database. Stage through the admin import approval after deploy."
    );
    process.exit(1);
  }
  const dataset = JSON.parse(await readFile(file, "utf8")) as SeedDataset;
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await ensureFarmMapSchema(client);
  } finally {
    client.release();
  }
  const visibility = publishLocal ? "visible" : "hidden";
  const ids: string[] = [];
  for (const listing of dataset.listings) {
    ids.push(await upsertListing(pool, listing, visibility));
  }
  const batch = await pool.query(
    `INSERT INTO map_import_batches (source, status, record_count, dry_run, report)
     VALUES ('seed', $1, $2, false, $3::jsonb)
     RETURNING id`,
    [
      publishLocal ? "approved" : "staged",
      ids.length,
      JSON.stringify({ listingIds: ids, generatedAt: dataset.generatedAt }),
    ]
  );
  console.log(
    JSON.stringify({
      batchId: batch.rows[0].id,
      listings: ids.length,
      status: publishLocal ? "approved" : "staged",
    })
  );
  await pool.end();
}

void main();
