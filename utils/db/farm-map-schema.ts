import type { PoolClient } from "pg";
import { withSchemaDdlLock } from "./db-service";

// Keep the standalone db/schema.sql block byte-for-byte in sync (same
// contract as REGULATIONS_SCHEMA — the schema-parity test asserts it).
export const FARM_MAP_SCHEMA = `
CREATE TABLE IF NOT EXISTS map_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('farm','ranch','dairy','food_business','market','retailer','other')),
  description TEXT,
  products TEXT[] NOT NULL DEFAULT '{}',
  services TEXT[] NOT NULL DEFAULT '{}',
  raw_milk BOOLEAN NOT NULL DEFAULT false,
  regenerative BOOLEAN NOT NULL DEFAULT false,
  rawmi_listed BOOLEAN NOT NULL DEFAULT false,
  phone TEXT,
  email TEXT,
  website TEXT,
  address TEXT,
  city TEXT,
  region TEXT,
  postal_code TEXT,
  country TEXT NOT NULL DEFAULT 'US',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  public_lat DOUBLE PRECISION,
  public_lng DOUBLE PRECISION,
  location_precision TEXT NOT NULL DEFAULT 'exact' CHECK (location_precision IN ('exact','area','town')),
  geohash TEXT,
  image_url TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('import','seller','request')),
  owner_pubkey TEXT,
  stall_slug TEXT,
  claim_status TEXT NOT NULL DEFAULT 'unclaimed' CHECK (claim_status IN ('unclaimed','pending','claimed','disputed')),
  visibility TEXT NOT NULL DEFAULT 'visible' CHECK (visibility IN ('visible','hidden','removed')),
  merged_into UUID,
  show_on_map BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_map_listings_coords ON map_listings(public_lat, public_lng);
CREATE INDEX IF NOT EXISTS idx_map_listings_normalized_name ON map_listings(normalized_name);
CREATE INDEX IF NOT EXISTS idx_map_listings_owner ON map_listings(owner_pubkey);
CREATE INDEX IF NOT EXISTS idx_map_listings_claim_status ON map_listings(claim_status);
CREATE INDEX IF NOT EXISTS idx_map_listings_visibility ON map_listings(visibility);

CREATE TABLE IF NOT EXISTS map_listing_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type IN ('farmers_market','pickup','store','drop_point','other')),
  address TEXT,
  city TEXT,
  region TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  schedule TEXT,
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_map_listing_locations_listing ON map_listing_locations(listing_id);

CREATE TABLE IF NOT EXISTS map_listing_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  source_url TEXT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(source, source_record_id)
);

CREATE TABLE IF NOT EXISTS map_listing_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payload JSONB NOT NULL,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitted_by_pubkey TEXT,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  claimant_pubkey TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('email_code','website_meta','dns_txt','stall_link','manual')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','approved','rejected','disputed','withdrawn')),
  token_hash TEXT,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  decision_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_map_claims_listing ON map_claims(listing_id, status);

CREATE TABLE IF NOT EXISTS map_claim_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id UUID,
  listing_id UUID NOT NULL,
  actor_pubkey TEXT,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_removal_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  requester_email TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS geocode_cache (
  query_normalized TEXT PRIMARY KEY,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  precision TEXT NOT NULL,
  provider TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged','approved','rejected')),
  record_count INTEGER NOT NULL DEFAULT 0,
  dry_run BOOLEAN NOT NULL DEFAULT true,
  report JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS map_relay_publications (
  listing_id UUID PRIMARY KEY REFERENCES map_listings(id) ON DELETE CASCADE,
  event_id TEXT,
  kind INTEGER NOT NULL DEFAULT 31300,
  published_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);
`;

export async function ensureFarmMapSchema(
  client: Pick<PoolClient, "query">
): Promise<void> {
  await withSchemaDdlLock(client, async () => {
    await client.query(FARM_MAP_SCHEMA);
  });
}
