import {
  isFarmMapProduct,
  isSelfSownPin,
  type FarmMapClaimMethod,
  type FarmMapKind,
  type FarmMapListingDetail,
  type FarmMapListResponse,
  type FarmMapLocationPrecision,
  type FarmMapLocationType,
  type FarmMapMyPin,
  type FarmMapOffFarmLocation,
  type FarmMapPin,
  type FarmMapProduct,
  type FarmMapSuggestion,
} from "@self-sown/domain";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import { normalizeFarmName, slugifyFarmName } from "./normalize";
import { boundingBoxAround, milesBetween, publicCoordinates } from "./privacy";
import { rankClaimSuggestions, type MatchListing } from "./matching";
import type { FarmMapUrlFilters } from "./url-filters";
import {
  FARM_MAP_FIXTURE_DETAILS,
  FARM_MAP_FIXTURE_PINS,
  farmMapFixturesEnabled,
} from "./fixtures";

const SOURCE_NAMES: Record<string, string> = {
  rawmi: "Raw Milk Institute",
  getrawmilk: "getrawmilk.com",
  realmilk: "Real Milk finder",
  "usda-onfarm": "USDA Local Food Directories",
  "usda-csa": "USDA Local Food Directories",
  "usda-farmersmarkets": "USDA Local Food Directories",
  eatwild: "Eatwild",
  seller: "Self-sown seller",
  request: "Listing request",
};

type ListingRow = {
  id: string;
  slug: string;
  name: string;
  kind: FarmMapKind;
  description: string | null;
  products: string[] | null;
  services: string[] | null;
  raw_milk: boolean;
  regenerative: boolean;
  rawmi_listed: boolean;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  public_lat: number | null;
  public_lng: number | null;
  location_precision: FarmMapLocationPrecision;
  image_url: string | null;
  owner_pubkey: string | null;
  stall_slug: string | null;
  claim_status: FarmMapPin["claimStatus"];
  visibility: string;
};

function productsOf(row: ListingRow): FarmMapProduct[] {
  return (row.products ?? []).filter(isFarmMapProduct);
}

function toPin(
  row: ListingRow,
  origin?: { lat: number; lng: number } | null
): FarmMapPin | null {
  if (row.public_lat == null || row.public_lng == null) return null;
  const selfSown = isSelfSownPin({
    ownerPubkey: row.owner_pubkey,
    stallSlug: row.stall_slug,
    claimStatus: row.claim_status,
  });
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    lat: Number(row.public_lat),
    lng: Number(row.public_lng),
    kind: selfSown ? "self_sown" : "directory",
    listingKind: row.kind,
    claimStatus: row.claim_status,
    selfSown,
    rawMilk: row.raw_milk,
    regenerative: row.regenerative,
    products: productsOf(row),
    city: row.city,
    region: row.region,
    precision: row.location_precision,
    stallSlug: row.stall_slug,
    distanceMiles:
      origin != null
        ? milesBetween(
            origin.lat,
            origin.lng,
            Number(row.public_lat),
            Number(row.public_lng)
          )
        : null,
  };
}

async function db() {
  await ensureTablesInitialized();
  return getDbPool();
}

export async function uniqueSlug(
  name: string,
  city?: string | null
): Promise<string> {
  const pool = await db();
  const base = slugifyFarmName(name, city);
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const existing = await pool.query(
      `SELECT 1 FROM map_listings WHERE slug = $1`,
      [slug]
    );
    if (existing.rowCount === 0) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function listPublicListings(
  filters: FarmMapUrlFilters,
  limit = 50,
  cursor?: string | null
): Promise<FarmMapListResponse> {
  if (farmMapFixturesEnabled()) {
    let listings = [...FARM_MAP_FIXTURE_PINS];
    if (filters.q) {
      const q = filters.q.toLowerCase();
      listings = listings.filter(
        (pin) =>
          pin.name.toLowerCase().includes(q) ||
          pin.products.some((product) => product.includes(q))
      );
    }
    if (filters.product.length) {
      listings = listings.filter((pin) =>
        filters.product.some((product) => pin.products.includes(product))
      );
    }
    if (filters.raw) listings = listings.filter((pin) => pin.rawMilk);
    if (filters.regen) listings = listings.filter((pin) => pin.regenerative);
    if (filters.selfsown) listings = listings.filter((pin) => pin.selfSown);
    return { listings, total: listings.length, nextCursor: null };
  }
  if (!process.env.DATABASE_URL) {
    return { listings: [], total: 0, nextCursor: null };
  }
  const pool = await db();
  const clauses = [
    `visibility = 'visible'`,
    `merged_into IS NULL`,
    `show_on_map = true`,
    `kind <> 'retailer'`,
    `public_lat IS NOT NULL`,
    `public_lng IS NOT NULL`,
  ];
  const params: unknown[] = [];

  if (filters.q) {
    params.push(`%${filters.q.toLowerCase()}%`);
    clauses.push(
      `(lower(name) LIKE $${params.length} OR EXISTS (SELECT 1 FROM unnest(products) p WHERE lower(p) LIKE $${params.length}))`
    );
  }
  if (filters.product.length) {
    params.push(filters.product);
    clauses.push(`products && $${params.length}::text[]`);
  }
  if (filters.raw) clauses.push(`raw_milk = true`);
  if (filters.regen) clauses.push(`regenerative = true`);
  if (filters.selfsown) {
    clauses.push(`stall_slug IS NOT NULL AND claim_status = 'claimed'`);
  }

  let box = filters.bbox;
  if (filters.near && filters.dist) {
    box = boundingBoxAround(filters.near.lat, filters.near.lng, filters.dist);
  }
  if (box) {
    params.push(box.south, box.north, box.west, box.east);
    clauses.push(
      `public_lat BETWEEN $${params.length - 3} AND $${params.length - 2} AND public_lng BETWEEN $${params.length - 1} AND $${params.length}`
    );
  }

  const where = clauses.join(" AND ");
  const countResult = await pool.query(
    `SELECT count(*)::int AS total FROM map_listings WHERE ${where}`,
    params
  );
  const offset = cursor ? Number(cursor) || 0 : 0;
  params.push(limit, offset);
  const result = await pool.query(
    `SELECT * FROM map_listings WHERE ${where} ORDER BY name ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  let listings = (result.rows as ListingRow[])
    .map((row) => toPin(row, filters.near))
    .filter((pin): pin is FarmMapPin => pin != null);

  if (filters.near && filters.dist) {
    listings = listings.filter(
      (pin) => (pin.distanceMiles ?? Infinity) <= filters.dist!
    );
    listings.sort((a, b) => (a.distanceMiles ?? 0) - (b.distanceMiles ?? 0));
  }

  const total = countResult.rows[0]?.total ?? listings.length;
  const nextCursor = offset + limit < total ? String(offset + limit) : null;
  return { listings, total, nextCursor };
}

export async function listPublicPins(
  filters: FarmMapUrlFilters,
  limit = 8000
): Promise<FarmMapPin[]> {
  const result = await listPublicListings(filters, limit, null);
  return result.listings;
}

export async function getListingBySlug(
  slug: string
): Promise<FarmMapListingDetail | null> {
  if (farmMapFixturesEnabled()) {
    return FARM_MAP_FIXTURE_DETAILS[slug] ?? null;
  }
  if (!process.env.DATABASE_URL) return null;
  const pool = await db();
  const result = await pool.query(
    `SELECT * FROM map_listings WHERE slug = $1 AND visibility <> 'removed' AND merged_into IS NULL`,
    [slug]
  );
  const row = result.rows[0] as ListingRow | undefined;
  if (!row) return null;
  const pin = toPin(row);
  if (!pin) return null;

  const locations = await pool.query(
    `SELECT * FROM map_listing_locations WHERE listing_id = $1 ORDER BY name`,
    [row.id]
  );
  const sources = await pool.query(
    `SELECT source, source_url FROM map_listing_sources WHERE listing_id = $1`,
    [row.id]
  );

  return {
    ...pin,
    description: row.description,
    services: row.services ?? [],
    phone: row.phone,
    email: row.email,
    website: row.website,
    address: row.location_precision === "exact" ? row.address : null,
    imageUrl: row.image_url,
    rawmiListed: row.rawmi_listed,
    locations: locations.rows.map(
      (location): FarmMapOffFarmLocation => ({
        id: location.id,
        name: location.name,
        locationType: location.location_type,
        address: location.address,
        city: location.city,
        region: location.region,
        lat: location.lat,
        lng: location.lng,
        schedule: location.schedule,
      })
    ),
    sources: sources.rows.map((source) => ({
      source: source.source,
      sourceUrl: source.source_url,
      sourceName: SOURCE_NAMES[source.source] ?? source.source,
    })),
  };
}

export async function getSellerContext(pubkey: string): Promise<{
  stallName: string;
  shopSlug: string | null;
  website: string | null;
  email: string | null;
  city: string | null;
  region: string | null;
}> {
  const pool = await db();
  const slug = await pool.query(
    `SELECT slug FROM shop_slugs WHERE pubkey = $1 LIMIT 1`,
    [pubkey]
  );
  const email = await pool.query(
    `SELECT email FROM email_auth WHERE pubkey = $1 LIMIT 1`,
    [pubkey]
  );
  const profile = await pool
    .query(
      `SELECT kind, content FROM profile_events WHERE pubkey = $1 AND kind IN (0, 30019) ORDER BY created_at DESC`,
      [pubkey]
    )
    .catch(() => ({ rows: [] as Array<{ kind: number; content: string }> }));

  let stallName = "";
  let website: string | null = null;
  let city: string | null = null;
  let region: string | null = null;
  for (const row of profile.rows) {
    if (!row.content) continue;
    try {
      const content = JSON.parse(row.content);
      if (row.kind === 0) {
        stallName = stallName || content.name || content.display_name || "";
        website = website || content.website || null;
      }
      if (row.kind === 30019) {
        stallName = content.name || stallName;
        website = content.website || website;
        city = content.seoMeta?.locationCity || city;
        region = content.seoMeta?.locationRegion || region;
      }
    } catch {
      // Profile content that is not JSON is ignored.
    }
  }

  return {
    stallName: stallName || slug.rows[0]?.slug || "Farm",
    shopSlug: slug.rows[0]?.slug ?? null,
    website,
    email: email.rows[0]?.email ?? null,
    city,
    region,
  };
}

export async function getClaimSuggestions(
  pubkey: string,
  typedAddress?: string | null
): Promise<FarmMapSuggestion[]> {
  const pool = await db();
  const seller = await getSellerContext(pubkey);
  const result = await pool.query(
    `SELECT l.*, (
        SELECT source FROM map_listing_sources s WHERE s.listing_id = l.id LIMIT 1
      ) AS source
     FROM map_listings l
     WHERE l.claim_status = 'unclaimed' AND l.visibility = 'visible' AND l.merged_into IS NULL
     LIMIT 400`
  );
  const listings: MatchListing[] = result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    city: row.city,
    region: row.region,
    lat: row.lat,
    lng: row.lng,
    website: row.website,
    email: row.email,
    source: row.source,
  }));
  const ranked = rankClaimSuggestions(listings, {
    stallName: seller.stallName,
    shopSlug: seller.shopSlug,
    website: seller.website,
    email: seller.email,
    city: seller.city,
    region: seller.region,
    typedAddress,
  });
  const byId = new Map(result.rows.map((row) => [row.id, row]));
  return ranked.map((item) => {
    const row = byId.get(item.listing.id);
    return {
      id: item.listing.id,
      slug: row.slug,
      name: item.listing.name,
      city: item.listing.city,
      region: item.listing.region,
      source: item.listing.source
        ? (SOURCE_NAMES[item.listing.source] ?? item.listing.source)
        : null,
      reasons: item.reasons,
    };
  });
}

export async function getMyPin(pubkey: string): Promise<FarmMapMyPin> {
  const pool = await db();
  const seller = await getSellerContext(pubkey);
  const result = await pool.query(
    `SELECT * FROM map_listings WHERE owner_pubkey = $1 AND merged_into IS NULL AND visibility <> 'removed' ORDER BY updated_at DESC LIMIT 1`,
    [pubkey]
  );
  const row = result.rows[0];
  if (!row) {
    return {
      id: null,
      slug: null,
      name: seller.stallName,
      address: null,
      city: seller.city,
      region: seller.region,
      lat: null,
      lng: null,
      precision: "exact",
      visible: true,
      stallSlug: seller.shopSlug,
      locations: [],
    };
  }
  const locations = await pool.query(
    `SELECT * FROM map_listing_locations WHERE listing_id = $1 ORDER BY name`,
    [row.id]
  );
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    address: row.address,
    city: row.city,
    region: row.region,
    lat: row.lat,
    lng: row.lng,
    precision: row.location_precision,
    visible: row.show_on_map && row.visibility === "visible",
    stallSlug: row.stall_slug ?? seller.shopSlug,
    locations: locations.rows.map((location) => ({
      id: location.id,
      name: location.name,
      locationType: location.location_type,
      address: location.address,
      city: location.city,
      region: location.region,
      lat: location.lat,
      lng: location.lng,
      schedule: location.schedule,
    })),
  };
}

export async function saveMyPin(
  pubkey: string,
  input: {
    name?: string;
    address?: string | null;
    city?: string | null;
    region?: string | null;
    lat: number;
    lng: number;
    precision: FarmMapLocationPrecision;
    visible: boolean;
  }
): Promise<FarmMapMyPin> {
  const pool = await db();
  const seller = await getSellerContext(pubkey);
  const pub = publicCoordinates({
    lat: input.lat,
    lng: input.lng,
    precision: input.precision,
  });
  const existing = await pool.query(
    `SELECT id, slug FROM map_listings WHERE owner_pubkey = $1 AND merged_into IS NULL AND visibility <> 'removed' LIMIT 1`,
    [pubkey]
  );
  const name = input.name?.trim() || seller.stallName;
  if (existing.rows[0]) {
    await pool.query(
      `UPDATE map_listings SET
         name = $2, normalized_name = $3, address = $4, city = $5, region = $6,
         lat = $7, lng = $8, public_lat = $9, public_lng = $10, location_precision = $11,
         geohash = $12, show_on_map = $13, visibility = $14, stall_slug = $15,
         claim_status = 'claimed', origin = 'seller', updated_at = now()
       WHERE id = $1`,
      [
        existing.rows[0].id,
        name,
        normalizeFarmName(name),
        input.address ?? null,
        input.city ?? seller.city,
        input.region ?? seller.region,
        input.lat,
        input.lng,
        pub.lat,
        pub.lng,
        input.precision,
        pub.geohash,
        input.visible,
        input.visible ? "visible" : "hidden",
        seller.shopSlug,
      ]
    );
  } else {
    const slug = await uniqueSlug(name, input.city ?? seller.city);
    await pool.query(
      `INSERT INTO map_listings (
         slug, name, normalized_name, kind, address, city, region, lat, lng,
         public_lat, public_lng, location_precision, geohash, origin, owner_pubkey,
         stall_slug, claim_status, visibility, show_on_map
       ) VALUES ($1,$2,$3,'farm',$4,$5,$6,$7,$8,$9,$10,$11,$12,'seller',$13,$14,'claimed',$15,$16)`,
      [
        slug,
        name,
        normalizeFarmName(name),
        input.address ?? null,
        input.city ?? seller.city,
        input.region ?? seller.region,
        input.lat,
        input.lng,
        pub.lat,
        pub.lng,
        input.precision,
        pub.geohash,
        pubkey,
        seller.shopSlug,
        input.visible ? "visible" : "hidden",
        input.visible,
      ]
    );
  }
  return getMyPin(pubkey);
}

export async function upsertMyLocation(
  pubkey: string,
  input: {
    id?: string;
    name: string;
    locationType: FarmMapLocationType;
    address?: string | null;
    city?: string | null;
    region?: string | null;
    lat?: number | null;
    lng?: number | null;
    schedule?: string | null;
  }
): Promise<FarmMapOffFarmLocation> {
  const pin = await getMyPin(pubkey);
  if (!pin.id) {
    throw new Error("Save your farm pin before adding an off-farm location.");
  }
  const pool = await db();
  if (input.id) {
    const updated = await pool.query(
      `UPDATE map_listing_locations SET name=$3, location_type=$4, address=$5, city=$6, region=$7, lat=$8, lng=$9, schedule=$10
       WHERE id=$1 AND listing_id=$2 RETURNING *`,
      [
        input.id,
        pin.id,
        input.name,
        input.locationType,
        input.address ?? null,
        input.city ?? null,
        input.region ?? null,
        input.lat ?? null,
        input.lng ?? null,
        input.schedule ?? null,
      ]
    );
    const row = updated.rows[0];
    return {
      id: row.id,
      name: row.name,
      locationType: row.location_type,
      address: row.address,
      city: row.city,
      region: row.region,
      lat: row.lat,
      lng: row.lng,
      schedule: row.schedule,
    };
  }
  const inserted = await pool.query(
    `INSERT INTO map_listing_locations (listing_id, name, location_type, address, city, region, lat, lng, schedule, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'seller') RETURNING *`,
    [
      pin.id,
      input.name,
      input.locationType,
      input.address ?? null,
      input.city ?? null,
      input.region ?? null,
      input.lat ?? null,
      input.lng ?? null,
      input.schedule ?? null,
    ]
  );
  const row = inserted.rows[0];
  return {
    id: row.id,
    name: row.name,
    locationType: row.location_type,
    address: row.address,
    city: row.city,
    region: row.region,
    lat: row.lat,
    lng: row.lng,
    schedule: row.schedule,
  };
}

export async function deleteMyLocation(
  pubkey: string,
  id: string
): Promise<void> {
  const pin = await getMyPin(pubkey);
  if (!pin.id) return;
  await (
    await db()
  ).query(
    `DELETE FROM map_listing_locations WHERE id = $1 AND listing_id = $2`,
    [id, pin.id]
  );
}

export async function writeClaimEvent(input: {
  claimId?: string | null;
  listingId: string;
  actorPubkey?: string | null;
  action: string;
  detail?: Record<string, unknown>;
}): Promise<void> {
  await (
    await db()
  ).query(
    `INSERT INTO map_claim_events (claim_id, listing_id, actor_pubkey, action, detail)
     VALUES ($1,$2,$3,$4,$5)`,
    [
      input.claimId ?? null,
      input.listingId,
      input.actorPubkey ?? null,
      input.action,
      JSON.stringify(input.detail ?? {}),
    ]
  );
}

export async function mergeClaimIntoSeller(input: {
  listingId: string;
  claimantPubkey: string;
  claimId?: string | null;
  decidedBy?: string | null;
}): Promise<void> {
  const pool = await db();
  const seller = await getSellerContext(input.claimantPubkey);
  const listing = await pool.query(`SELECT * FROM map_listings WHERE id = $1`, [
    input.listingId,
  ]);
  const row = listing.rows[0];
  if (!row) throw new Error("Listing not found");

  const sellerPin = await pool.query(
    `SELECT * FROM map_listings WHERE owner_pubkey = $1 AND merged_into IS NULL AND id <> $2 LIMIT 1`,
    [input.claimantPubkey, input.listingId]
  );

  if (sellerPin.rows[0]) {
    const keep = sellerPin.rows[0];
    await pool.query(
      `UPDATE map_listings SET merged_into = $2, visibility = 'hidden', updated_at = now() WHERE id = $1`,
      [row.id, keep.id]
    );
    await pool.query(
      `UPDATE map_listing_sources SET listing_id = $2 WHERE listing_id = $1`,
      [row.id, keep.id]
    );
    await pool.query(
      `UPDATE map_listings SET claim_status = 'claimed', stall_slug = $2, updated_at = now() WHERE id = $1`,
      [keep.id, seller.shopSlug]
    );
  } else {
    await pool.query(
      `UPDATE map_listings SET
         owner_pubkey = $2, stall_slug = $3, claim_status = 'claimed', origin = COALESCE(origin, 'import'),
         visibility = 'visible', show_on_map = true, updated_at = now()
       WHERE id = $1`,
      [row.id, input.claimantPubkey, seller.shopSlug]
    );
  }

  if (input.claimId) {
    await pool.query(
      `UPDATE map_claims SET status = 'approved', decided_by = $2, decided_at = now(), updated_at = now() WHERE id = $1`,
      [input.claimId, input.decidedBy ?? input.claimantPubkey]
    );
  }
  await writeClaimEvent({
    claimId: input.claimId,
    listingId: input.listingId,
    actorPubkey: input.decidedBy ?? input.claimantPubkey,
    action: "claim_approved",
  });
}

export async function createListingFromRequest(
  payload: Record<string, unknown>
): Promise<string> {
  const pool = await db();
  const name = String(payload.name ?? "Farm");
  const city = payload.city ? String(payload.city) : null;
  const slug = await uniqueSlug(name, city);
  const lat = Number(payload.lat);
  const lng = Number(payload.lng);
  const precision = (payload.precision as FarmMapLocationPrecision) || "exact";
  const pub =
    Number.isFinite(lat) && Number.isFinite(lng)
      ? publicCoordinates({ lat, lng, precision })
      : null;
  const inserted = await pool.query(
    `INSERT INTO map_listings (
       slug, name, normalized_name, kind, description, products, raw_milk, regenerative,
       phone, email, website, address, city, region, lat, lng, public_lat, public_lng,
       location_precision, geohash, origin, claim_status, visibility
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'request','unclaimed','visible')
     RETURNING id`,
    [
      slug,
      name,
      normalizeFarmName(name),
      payload.kind || "farm",
      payload.description ?? null,
      payload.products ?? [],
      Boolean(payload.rawMilk),
      Boolean(payload.regenerative),
      payload.phone ?? null,
      payload.email ?? null,
      payload.website ?? null,
      payload.address ?? null,
      city,
      payload.region ?? null,
      Number.isFinite(lat) ? lat : null,
      Number.isFinite(lng) ? lng : null,
      pub?.lat ?? null,
      pub?.lng ?? null,
      precision,
      pub?.geohash ?? null,
    ]
  );
  return inserted.rows[0].id as string;
}

export { SOURCE_NAMES };
export type { FarmMapClaimMethod };
