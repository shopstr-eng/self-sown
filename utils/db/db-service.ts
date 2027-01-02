import { Pool, PoolClient } from "pg";
import {
  assertPublicEventAllowed,
  filterAllowedPublicEvents,
  assessPublicEvent,
  setModerationDecisionStore,
  MARKETPLACE_LIST_DEADLINE_MS,
} from "../server/content-moderation";
import { getSelfHostConfig } from "../self-host/config";
import { ensureMobileNotificationSchema } from "./mobile-notification-schema";
import {
  ensurePrivacySchema,
  filterSuppressedCacheEvents,
} from "../privacy/schema";
import {
  ensureRegulationsSchema,
  ensureRegulationsVectorSupport,
} from "./regulations-schema";
import { ensureFarmMapSchema } from "./farm-map-schema";
import { NostrEvent } from "../types/types";
import { findListingBySlug, getListingSlug } from "../url-slugs";
import { CHECKOUT_STATUSES } from "../ucp/checkout-status";
import { shouldSkipRuntimeSchemaInit } from "./schema-migrate-gate";

let pool: Pool | null = null;
let tablesInitialized = false;
let tablesInitializationPromise: Promise<void> | null = null;
let schemaMigrateInProgress = false;

// Bump whenever initializeTables() DDL or the mirrored files in db/ change.
// CI hashes those definitions against db/schema-version.json.
export const SCHEMA_VERSION = 20270105;

// Queue for serializing cache operations
let cacheQueue: Promise<void> = Promise.resolve();

// Transaction-scoped advisory lock serializing every schema-DDL batch
// (initializeTables plus the lazy ensure*Table helpers here and in
// inventory-service / mcp/auth / stripe/* / ucp/checkout-store) across
// connections and server processes. On a fresh database, two boot-time DDL
// batches taking AccessExclusiveLock on the same relations in different
// orders deadlock (Postgres 40P01); funnelling all DDL through one advisory
// lock makes that impossible.
//
// The lock is transaction-scoped (pg_advisory_xact_lock inside one explicit
// BEGIN/COMMIT), NOT session-scoped: getDbPool() rewrites Neon URLs to the
// transaction-pooling -pooler endpoint, where consecutive queries on one
// PoolClient can land on different backend sessions — a session-level lock
// could leak on one backend while failing to cover the DDL on another. A
// transaction pins the whole batch to a single backend even through a
// transaction pooler, and the lock is always released at COMMIT/ROLLBACK
// (or when the connection dies), so there is no unlock to fail.
export const SCHEMA_DDL_LOCK_KEY = 727423001;

// Clients currently inside a withSchemaDdlLock transaction. Nested calls on
// the same client (the ensure* helpers invoked mid-way through
// initializeTables) must not re-open a transaction — the outer one already
// holds the xact lock.
const ddlLockHeldBy = new WeakSet<object>();

export async function withSchemaDdlLock<T>(
  client: Pick<PoolClient, "query">,
  fn: (client: Pick<PoolClient, "query">) => Promise<T>
): Promise<T> {
  if (ddlLockHeldBy.has(client)) {
    return fn(client);
  }
  await client.query("BEGIN");
  ddlLockHeldBy.add(client);
  try {
    // Bound the wait so a stuck lock fails the caller instead of hanging.
    await client.query(`SET LOCAL lock_timeout = '30s'`);
    await client.query(`SET LOCAL statement_timeout = '600s'`);
    await client.query(`SELECT pg_advisory_xact_lock($1)`, [
      SCHEMA_DDL_LOCK_KEY,
    ]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Connection already dead; the server aborts the transaction (and
      // releases the lock) when the connection closes.
    }
    throw error;
  } finally {
    ddlLockHeldBy.delete(client);
  }
}

// Single-flight schema bootstrap. The stored promise always has rejection
// handlers attached because most getDbPool() callers only want the pool and
// never await initialization — a boot-time DDL failure must be logged, not
// surface as an unhandledRejection (which can crash the process under
// --unhandled-rejections=strict). Awaiters of the stored promise still
// receive the rejection.
function startTablesInitialization(): Promise<void> {
  if (!tablesInitializationPromise) {
    const initPromise = initializeTables();
    initPromise.catch((error) => {
      console.error("Failed to initialize database tables:", error);
    });
    const tracked = initPromise.finally(() => {
      if (!tablesInitialized) {
        tablesInitializationPromise = null;
      }
    });
    tracked.catch(() => {});
    tablesInitializationPromise = tracked;
  }
  return tablesInitializationPromise;
}

export async function ensureFailedRelayPublishesTable(
  client: Pick<PoolClient, "query">
): Promise<void> {
  await withSchemaDdlLock(client, async () => {
    await client.query(`
    CREATE TABLE IF NOT EXISTS failed_relay_publishes (
      event_id TEXT PRIMARY KEY,
      owner_pubkey TEXT,
      event_data TEXT NOT NULL,
      relays TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      retry_count INTEGER DEFAULT 0
    )
  `);

    await client.query(`
    ALTER TABLE failed_relay_publishes
    ADD COLUMN IF NOT EXISTS event_data TEXT
  `);

    await client.query(`
    ALTER TABLE failed_relay_publishes
    ADD COLUMN IF NOT EXISTS owner_pubkey TEXT
  `);

    // Legacy rows pre-dating the owner_pubkey column have NULL ownership and
    // can no longer be listed, retried, cleared, or claimed by anyone, so they
    // would otherwise sit in the table forever. Drop them once on schema setup.
    await client.query(`
    DELETE FROM failed_relay_publishes
    WHERE owner_pubkey IS NULL
  `);
  });
}

export async function trackFailedRelayPublishRecord({
  eventId,
  ownerPubkey,
  event,
  relays,
}: {
  eventId: string;
  ownerPubkey: string;
  event: NostrEvent;
  relays: string[];
}): Promise<boolean> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await ensureFailedRelayPublishesTable(client);

    const result = await client.query(
      `INSERT INTO failed_relay_publishes (
         event_id,
         owner_pubkey,
         event_data,
         relays,
         created_at,
         retry_count
       )
       VALUES ($1, $2, $3, $4, $5, 0)
       ON CONFLICT (event_id) DO UPDATE SET
         owner_pubkey = EXCLUDED.owner_pubkey,
         event_data = EXCLUDED.event_data,
         relays = EXCLUDED.relays,
         created_at = EXCLUDED.created_at
       WHERE failed_relay_publishes.owner_pubkey = EXCLUDED.owner_pubkey
       RETURNING event_id`,
      [
        eventId,
        ownerPubkey,
        JSON.stringify(event),
        JSON.stringify(relays),
        Math.floor(Date.now() / 1000),
      ]
    );

    return (result.rowCount ?? 0) > 0;
  } finally {
    if (client) client.release();
  }
}

export async function getFailedRelayPublishesForOwner(ownerPubkey: string) {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await ensureFailedRelayPublishesTable(client);

    const result = await client.query(
      `SELECT event_id, event_data, relays, retry_count
       FROM failed_relay_publishes
       WHERE owner_pubkey = $1
         AND retry_count < 5
         AND event_data IS NOT NULL
       ORDER BY created_at ASC
       LIMIT 50`,
      [ownerPubkey]
    );

    return result.rows
      .filter((row: any) => row.event_data)
      .map((row: any) => {
        try {
          return {
            eventId: row.event_id,
            relays: JSON.parse(row.relays),
            event: JSON.parse(row.event_data),
            retryCount: row.retry_count,
          };
        } catch (error) {
          console.error("Failed to parse row:", row.event_id, error);
          return null;
        }
      })
      .filter(Boolean);
  } finally {
    if (client) client.release();
  }
}

export async function clearFailedRelayPublishForOwner(
  eventId: string,
  ownerPubkey: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await ensureFailedRelayPublishesTable(client);
    await client.query(
      `DELETE FROM failed_relay_publishes
       WHERE event_id = $1 AND owner_pubkey = $2`,
      [eventId, ownerPubkey]
    );
  } finally {
    if (client) client.release();
  }
}

export async function incrementFailedRelayPublishRetryForOwner(
  eventId: string,
  ownerPubkey: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await ensureFailedRelayPublishesTable(client);
    await client.query(
      `UPDATE failed_relay_publishes
       SET retry_count = retry_count + 1
       WHERE event_id = $1 AND owner_pubkey = $2`,
      [eventId, ownerPubkey]
    );
  } finally {
    if (client) client.release();
  }
}

// Sellers who entered the listing password before server-side tracking
// existed. They have no row in authed_sellers, so seed them once on setup.
const SEED_AUTHED_SELLER_PUBKEYS = [
  "1be3f173f0b0ddcab5f5b98ca0cdd857c3454ce67dbdaf2dd694d4b4415d7361",
  "76fcec0e0638351f1d0e0dc4ebaf6dd3d67404126d664547674070f3175273d9",
];

// Tracks which npubs have successfully entered the listing password. The
// marketplace only displays products from pubkeys recorded here.
export async function ensureAuthedSellersTable(
  client: Pick<PoolClient, "query">
): Promise<void> {
  await withSchemaDdlLock(client, async () => {
    await client.query(`
    CREATE TABLE IF NOT EXISTS authed_sellers (
      pubkey TEXT PRIMARY KEY,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

    await client.query(
      `INSERT INTO authed_sellers (pubkey)
     SELECT UNNEST($1::text[])
     ON CONFLICT (pubkey) DO NOTHING`,
      [SEED_AUTHED_SELLER_PUBKEYS]
    );
  });
}

// Records that the given pubkey has entered the listing password. No-op for
// missing or malformed (non hex-64) pubkeys.
export async function recordAuthedSeller(pubkey: string): Promise<void> {
  if (!pubkey || !/^[0-9a-f]{64}$/.test(pubkey)) return;

  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await ensureAuthedSellersTable(client);
    await client.query(
      `INSERT INTO authed_sellers (pubkey)
       VALUES ($1)
       ON CONFLICT (pubkey) DO NOTHING`,
      [pubkey]
    );
  } finally {
    if (client) client.release();
  }
}

// Returns the list of pubkeys that have entered the listing password.
export async function getAuthedSellerPubkeys(): Promise<string[]> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await ensureAuthedSellersTable(client);
    const result = await client.query(`SELECT pubkey FROM authed_sellers`);
    return result.rows.map((row) => row.pubkey as string);
  } finally {
    if (client) client.release();
  }
}

let rateLimitTableInitialized = false;

async function ensureRateLimitCountersTable(client: PoolClient): Promise<void> {
  if (rateLimitTableInitialized) return;
  await withSchemaDdlLock(client, async () => {
    await client.query(`
    CREATE TABLE IF NOT EXISTS rate_limit_counters (
      bucket TEXT NOT NULL,
      rate_key TEXT NOT NULL,
      window_start BIGINT NOT NULL,
      reset_at BIGINT NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (bucket, rate_key)
    )
  `);
    await client.query(`
    CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_reset_at
      ON rate_limit_counters(reset_at)
  `);
  });
  rateLimitTableInitialized = true;
}

export type RateLimitCounter = {
  count: number;
  resetAt: number;
};

/**
 * Atomically increment the shared (cross-instance) counter for a rate-limit
 * key and return the post-increment count plus the window reset time. The
 * single upsert both rolls the window over when it has elapsed and increments
 * the count in one round trip so concurrent requests across instances can't
 * race. Callers compare `count` against the configured limit. Throws on any DB
 * error so the caller can fall back to its in-process counter (the limiter is
 * advisory and must never block a request just because the store is down).
 */
export async function incrementRateLimitCounter(
  bucket: string,
  key: string,
  windowMs: number,
  now: number = Date.now()
): Promise<RateLimitCounter> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await ensureRateLimitCountersTable(client);

    const resetAt = now + windowMs;
    const result = await client.query(
      `INSERT INTO rate_limit_counters (bucket, rate_key, window_start, reset_at, count)
       VALUES ($1, $2, $3, $4, 1)
       ON CONFLICT (bucket, rate_key) DO UPDATE SET
         count = CASE
           WHEN rate_limit_counters.reset_at <= $3 THEN 1
           ELSE rate_limit_counters.count + 1
         END,
         window_start = CASE
           WHEN rate_limit_counters.reset_at <= $3 THEN $3
           ELSE rate_limit_counters.window_start
         END,
         reset_at = CASE
           WHEN rate_limit_counters.reset_at <= $3 THEN $4
           ELSE rate_limit_counters.reset_at
         END
       RETURNING count, reset_at`,
      [bucket, key, now, resetAt]
    );

    const row = result.rows[0];
    return {
      count: Number(row.count),
      resetAt: Number(row.reset_at),
    };
  } finally {
    if (client) client.release();
  }
}

/**
 * Opportunistically prune expired rate-limit rows so the table stays bounded by
 * the number of currently-active clients rather than every client ever seen.
 * Best-effort: swallows its own errors and is meant to be called fire-and-forget.
 */
export async function cleanupExpiredRateLimitCounters(
  now: number = Date.now()
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await ensureRateLimitCountersTable(client);
    await client.query(`DELETE FROM rate_limit_counters WHERE reset_at < $1`, [
      now,
    ]);
  } catch (error) {
    console.error("Failed to clean up expired rate-limit counters:", error);
  } finally {
    if (client) client.release();
  }
}

function dbPoolMax(): number {
  const configured = Number(process.env.PG_POOL_MAX);
  if (Number.isInteger(configured) && configured > 0) return configured;
  // Serverless isolates share Neon; a small pool avoids exhausting it.
  if (process.env.VERCEL) return 2;
  return 10;
}

export function getDbPool(): Pool {
  if (!pool) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL environment variable is not set");
    }

    // Use pooled connection for better performance
    // Extract the endpoint ID and construct proper pooler URL
    const url = new URL(databaseUrl);
    const hostname = url.hostname;
    // Match pattern like: ep-lucky-union-aefj3mfs.us-east-2.aws.neon.tech
    // Transform to: ep-lucky-union-aefj3mfs-pooler.us-east-2.aws.neon.tech
    const endpoint = hostname.split(".")[0] ?? "";
    const poolerHostname =
      process.env.SS_DB_DISABLE_POOLER_REWRITE !== "1" &&
      hostname.endsWith(".neon.tech") &&
      !endpoint.endsWith("-pooler")
        ? hostname.replace(/^([^.]+)\./, "$1-pooler.")
        : hostname;
    url.hostname = poolerHostname;
    const poolUrl = url.toString();

    pool = new Pool({
      connectionString: poolUrl,
      max: dbPoolMax(),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 20000, // Increased timeout
      allowExitOnIdle: true,
    });

    // Handle pool errors
    pool.on("error", (err) => {
      console.error("Unexpected error on idle database client", err);
    });

    // Auto-create tables on first connection (only once). Intentionally
    // fire-and-forget: getDbPool() callers only want the pool; the single-
    // flight promise attaches its own rejection handlers, and callers that
    // need the schema ready await it via ensureTablesInitialized().
    // Vercel applies schema once per deploy in the build step, so a cold
    // isolate must not run DDL on its first request.
    if (
      !tablesInitialized &&
      !tablesInitializationPromise &&
      !skipRuntimeSchemaInit() &&
      !schemaMigrateInProgress
    ) {
      void startTablesInitialization();
    }
  }
  return pool;
}

function skipRuntimeSchemaInit(): boolean {
  // Preview and development Vercel isolates share the production database.
  // Request-path DDL stays off for every Vercel runtime; production schema
  // changes run in scripts/migrate-schema.ts during the production build.
  return shouldSkipRuntimeSchemaInit();
}

/**
 * Deploy-time migrate: one client runs timeouts, the single DDL lock,
 * schema writes, and the version bump. No second pooled connection may
 * take SCHEMA_DDL_LOCK_KEY while this client holds it.
 */
export async function runDeploySchemaMigrate(): Promise<void> {
  process.env.SS_RUNTIME_SCHEMA_INIT = "1";
  schemaMigrateInProgress = true;
  let client: PoolClient | undefined;
  try {
    client = await getDbPool().connect();
    await client.query(`SET lock_timeout = '30s'`);
    await client.query(`SET statement_timeout = '600s'`);
    tablesInitialized = false;
    await initializeTables(client);
  } finally {
    if (client) {
      try {
        await client.query("RESET lock_timeout");
        await client.query("RESET statement_timeout");
      } catch {
        // Connection may already be dead after a timeout.
      }
      client.release();
    }
    schemaMigrateInProgress = false;
  }
}

export async function ensureTablesInitialized(): Promise<void> {
  if (tablesInitialized) {
    return;
  }

  if (skipRuntimeSchemaInit()) {
    tablesInitialized = true;
    return;
  }

  getDbPool();

  await startTablesInitialization();
}

/**
 * Check out a pooled client, run `fn`, and release before returning.
 * Callers that moderate, call LLMs, or nest further DB work must use this
 * so the connection is free before that second checkout.
 */
export async function withDbClient<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getDbPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

function eventFromRow(row: {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: NostrEvent["tags"];
  content: string;
  sig: string;
}): NostrEvent {
  return {
    id: row.id,
    pubkey: row.pubkey,
    created_at: row.created_at,
    kind: row.kind,
    tags: row.tags,
    content: row.content,
    sig: row.sig,
  };
}

async function moderateRow(
  row: Parameters<typeof eventFromRow>[0] | undefined
): Promise<NostrEvent | null> {
  if (!row) return null;
  if (!(await assessPublicEvent(row))) return null;
  return eventFromRow(row);
}

// Auto-create all tables if they don't exist

// Loud, greppable marker for read accessors that deliberately swallow a DB
// error into an empty value (null/[]/false) so public pages degrade instead
// of 500ing. The empty value must mean "genuinely missing" — during an
// outage it doesn't, so the marker is what makes the outage visible.
// Grep: DB_LOOKUP_OUTAGE
function logSwallowedDbOutage(context: string, error: unknown) {
  // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
  console.error(`DB_LOOKUP_OUTAGE ${context}`, error);
}

async function initializeTables(existingClient?: PoolClient): Promise<void> {
  if (tablesInitialized) return;

  const dbPool = getDbPool();
  let client: PoolClient | undefined;
  const ownsClient = !existingClient;

  try {
    client = existingClient ?? (await dbPool.connect());

    // Serialize the whole DDL batch against concurrent boot-time DDL from
    // other pooled connections or server processes (see withSchemaDdlLock).
    const schemaVersion = SCHEMA_VERSION;
    await withSchemaDdlLock(client, async (client) => {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_bootstrap (
          id INTEGER PRIMARY KEY,
          version INTEGER NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const current = await client.query(
        `SELECT version FROM schema_bootstrap WHERE id = 1`
      );
      if (current.rows[0]?.version === schemaVersion) return;

      await client.query(`
      -- Products table (kind 30402 - listings)
      CREATE TABLE IF NOT EXISTS product_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT product_events_kind_check CHECK (kind = 30402)
      );

      CREATE INDEX IF NOT EXISTS idx_product_events_pubkey ON product_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_product_events_created_at ON product_events(created_at DESC);

      -- Title slug + d-tag, maintained by trigger so /listing/<slug> can use
      -- an index instead of loading every titled product_events row.
      ALTER TABLE product_events ADD COLUMN IF NOT EXISTS d_tag TEXT;
      ALTER TABLE product_events ADD COLUMN IF NOT EXISTS title_slug TEXT;
      CREATE INDEX IF NOT EXISTS idx_product_events_title_slug
        ON product_events(title_slug) WHERE title_slug IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_product_events_pubkey_title_slug
        ON product_events(pubkey, title_slug) WHERE title_slug IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_product_events_pubkey_d_tag_created
        ON product_events(pubkey, d_tag, created_at DESC, id DESC);

      -- NOTE (template-literal escaping): this DDL lives inside a JS template
      -- literal, so every regex backslash is doubled (\\s -> \s in SQL) and
      -- the backtick in translate's char list is escaped (\`).
      CREATE OR REPLACE FUNCTION product_events_d_tag_from_tags(p_tags jsonb, p_id text)
      RETURNS text
      LANGUAGE plpgsql
      AS $dtag$
      DECLARE
        v_d text;
      BEGIN
        SELECT elem->>1 INTO v_d
        FROM jsonb_array_elements(p_tags) elem
        WHERE elem->>0 = 'd'
        LIMIT 1;
        RETURN COALESCE(v_d, p_id);
      EXCEPTION WHEN OTHERS THEN
        RETURN p_id;
      END;
      $dtag$;

      CREATE OR REPLACE FUNCTION product_events_title_slug_from_tags(p_tags jsonb)
      RETURNS text
      LANGUAGE plpgsql
      AS $slug$
      DECLARE
        v_title text;
        v_slug text;
        -- JS \s equivalent, matching titleToSlug / profile_name_slug_from_content.
        v_ws text;
      BEGIN
        SELECT elem->>1 INTO v_title
        FROM jsonb_array_elements(p_tags) elem
        WHERE elem->>0 = 'title'
        LIMIT 1;
        IF v_title IS NULL OR v_title = '' THEN
          RETURN NULL;
        END IF;
        v_ws := '[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
          || chr(32) || chr(160) || chr(5760)
          || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
          || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201)
          || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287)
          || chr(12288) || chr(65279)
          || ']';
        v_slug := regexp_replace(v_title, '^' || v_ws || '+|' || v_ws || '+$', '', 'g');
        v_slug := translate(v_slug, '#?&/\\%=+<>{}|^~[]\`@!$*()"'';:,', '');
        v_slug := regexp_replace(v_slug, v_ws || '+', '-', 'g');
        v_slug := regexp_replace(v_slug, '-+', '-', 'g');
        v_slug := regexp_replace(v_slug, '^-|-$', '', 'g');
        RETURN NULLIF(v_slug, '');
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $slug$;

      CREATE OR REPLACE FUNCTION product_events_sync_listing_keys()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $sync$
      BEGIN
        NEW.d_tag := product_events_d_tag_from_tags(NEW.tags, NEW.id);
        NEW.title_slug := product_events_title_slug_from_tags(NEW.tags);
        RETURN NEW;
      END;
      $sync$;

      DROP TRIGGER IF EXISTS product_events_sync_listing_keys ON product_events;
      CREATE TRIGGER product_events_sync_listing_keys
        BEFORE INSERT OR UPDATE OF tags, id ON product_events
        FOR EACH ROW EXECUTE FUNCTION product_events_sync_listing_keys();

      -- Pre-existing rows are backfilled AFTER this DDL commits.

      -- Long-form / blog posts table (kind 30023 - NIP-23, addressable per d-tag)
      CREATE TABLE IF NOT EXISTS long_form_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT long_form_events_kind_check CHECK (kind = 30023)
      );

      CREATE INDEX IF NOT EXISTS idx_long_form_events_pubkey ON long_form_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_long_form_events_created_at ON long_form_events(created_at DESC);

      -- Drafts + scheduled blog posts. Hold a pre-signed kind:30023 event that
      -- has NOT been broadcast to relays: a draft waits, a scheduled post is
      -- published (and optionally emailed) by the cron at scheduled_at.
      CREATE TABLE IF NOT EXISTS scheduled_blog_posts (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL,
          d_tag TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          event_id TEXT NOT NULL,
          signed_event JSONB NOT NULL,
          scheduled_at BIGINT,
          send_as_email BOOLEAN NOT NULL DEFAULT FALSE,
          title TEXT NOT NULL DEFAULT '',
          summary TEXT,
          processing_at BIGINT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (pubkey, d_tag)
      );

      CREATE INDEX IF NOT EXISTS idx_scheduled_blog_posts_pubkey ON scheduled_blog_posts(pubkey);
      CREATE INDEX IF NOT EXISTS idx_scheduled_blog_posts_due ON scheduled_blog_posts(status, scheduled_at);

      -- Retry visibility: the cron stamps these when a due post fails to publish
      -- or email so the seller can see a post that is repeatedly failing instead
      -- of it silently lingering. Reset to 0/NULL whenever the seller re-saves.
      ALTER TABLE scheduled_blog_posts ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE scheduled_blog_posts ADD COLUMN IF NOT EXISTS last_error TEXT;
      ALTER TABLE scheduled_blog_posts ADD COLUMN IF NOT EXISTS last_attempt_at BIGINT;

      -- Reviews table (kind 31555)
      CREATE TABLE IF NOT EXISTS review_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT review_events_kind_check CHECK (kind = 31555)
      );

      CREATE INDEX IF NOT EXISTS idx_review_events_pubkey ON review_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_review_events_tags ON review_events USING gin (tags jsonb_path_ops);

      -- Reports table (kind 1984 - NIP-56)
      CREATE TABLE IF NOT EXISTS report_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT report_events_kind_check CHECK (kind = 1984)
      );

      CREATE INDEX IF NOT EXISTS idx_report_events_pubkey ON report_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_report_events_created_at ON report_events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_report_events_tags ON report_events USING gin (tags jsonb_path_ops);

      -- Comment/reply events table (kind 1111 - NIP-22)
      CREATE TABLE IF NOT EXISTS comment_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT comment_events_kind_check CHECK (kind = 1111)
      );

      CREATE INDEX IF NOT EXISTS idx_comment_events_pubkey ON comment_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_comment_events_tags ON comment_events USING gin (tags jsonb_path_ops);

      -- Messages table (kind 1059 - gift wrapped DM)
      CREATE TABLE IF NOT EXISTS message_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          is_read BOOLEAN DEFAULT FALSE,
          order_status TEXT DEFAULT NULL,
          order_id TEXT DEFAULT NULL,
          CONSTRAINT message_events_kind_check CHECK (kind = 1059)
      );

      CREATE INDEX IF NOT EXISTS idx_message_events_pubkey ON message_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_message_events_created_at ON message_events(created_at DESC);
      -- is_read/order_id indexes are created below, after those columns are
      -- added to databases that predate them.
      CREATE INDEX IF NOT EXISTS idx_message_events_tags_p ON message_events USING gin (tags jsonb_path_ops);

      -- Server-trusted seller order state. The encrypted NIP-17 payload is
      -- intentionally opaque here; the binding is established only by an
      -- authenticated seller proving that the cached source gift wrap names
      -- them as its recipient.
      CREATE TABLE IF NOT EXISTS seller_order_states (
          seller_pubkey TEXT NOT NULL,
          order_id TEXT NOT NULL,
          buyer_pubkey TEXT,
          source_message_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          version INTEGER NOT NULL DEFAULT 0,
          last_transition_id TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (seller_pubkey, order_id),
          UNIQUE (seller_pubkey, source_message_id),
          CONSTRAINT seller_order_states_status_check
            CHECK (status IN ('pending', 'confirmed', 'shipped', 'completed', 'canceled'))
      );

      CREATE INDEX IF NOT EXISTS idx_seller_order_states_buyer
        ON seller_order_states(buyer_pubkey, order_id);

      CREATE TABLE IF NOT EXISTS seller_order_status_transitions (
          seller_pubkey TEXT NOT NULL,
          order_id TEXT NOT NULL,
          transition_id TEXT NOT NULL,
          actor_pubkey TEXT NOT NULL,
          previous_status TEXT NOT NULL,
          next_status TEXT NOT NULL,
          order_version INTEGER NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (seller_pubkey, order_id, transition_id),
          FOREIGN KEY (seller_pubkey, order_id)
            REFERENCES seller_order_states(seller_pubkey, order_id)
            ON DELETE CASCADE
      );

      -- Profile events (kind 0 - user profile, kind 30019 - shop profile)
      CREATE TABLE IF NOT EXISTS profile_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT profile_events_kind_check CHECK (kind IN (0, 30019))
      );

      CREATE INDEX IF NOT EXISTS idx_profile_events_pubkey ON profile_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_profile_events_kind ON profile_events(kind);

      -- Normalized profile-name slug, maintained by trigger (see below) so the
      -- marketplace SSR slug lookup (fetchProfilePubkeyByNameSlug) can use an
      -- index instead of scanning and JSON-parsing every kind-0 row.
      ALTER TABLE profile_events ADD COLUMN IF NOT EXISTS name_slug TEXT;
      CREATE INDEX IF NOT EXISTS idx_profile_events_name_slug
        ON profile_events(name_slug) WHERE kind = 0 AND name_slug IS NOT NULL;

      -- Mirrors profileNameToSlug (this file): trim, strip URL-unsafe
      -- punctuation, whitespace runs to single dashes, collapse dashes, strip
      -- edge dashes. Malformed JSON or a missing/non-string name yields NULL,
      -- which simply never matches a slug lookup.
      -- NOTE (template-literal escaping): this DDL lives inside a JS template
      -- literal, so every regex backslash is doubled (\\s -> \s in SQL) and
      -- the backtick in translate's char list is escaped (\`).
      CREATE OR REPLACE FUNCTION profile_name_slug_from_content(p_content text)
      RETURNS text
      LANGUAGE plpgsql
      AS $slug$
      DECLARE
        v_content jsonb;
        v_name text;
        v_slug text;
        -- JS \s equivalent: tab, LF, VT, FF, CR, space, NBSP, ogham space,
        -- U+2000-200A, line/paragraph separators, narrow NBSP, medium math
        -- space, ideographic space, BOM. Built from chr() because Postgres \s
        -- is locale-dependent and misses most of these under C.UTF-8.
        v_ws text;
      BEGIN
        v_content := p_content::jsonb;
        IF jsonb_typeof(v_content -> 'name') IS DISTINCT FROM 'string' THEN
          RETURN NULL;
        END IF;
        v_name := v_content ->> 'name';
        v_ws := '[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
          || chr(32) || chr(160) || chr(5760)
          || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
          || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201)
          || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287)
          || chr(12288) || chr(65279)
          || ']';
        v_slug := regexp_replace(v_name, '^' || v_ws || '+|' || v_ws || '+$', '', 'g');
        v_slug := translate(v_slug, '#?&/\\%=+<>{}|^~[]\`@!$*()"'';:,', '');
        v_slug := regexp_replace(v_slug, v_ws || '+', '-', 'g');
        v_slug := regexp_replace(v_slug, '-+', '-', 'g');
        v_slug := regexp_replace(v_slug, '^-|-$', '', 'g');
        RETURN NULLIF(v_slug, '');
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $slug$;

      CREATE OR REPLACE FUNCTION profile_events_sync_name_slug()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $sync$
      BEGIN
        IF NEW.kind = 0 THEN
          NEW.name_slug := profile_name_slug_from_content(NEW.content);
        ELSE
          NEW.name_slug := NULL;
        END IF;
        RETURN NEW;
      END;
      $sync$;

      DROP TRIGGER IF EXISTS profile_events_sync_name_slug ON profile_events;
      CREATE TRIGGER profile_events_sync_name_slug
        BEFORE INSERT OR UPDATE OF content, kind ON profile_events
        FOR EACH ROW EXECUTE FUNCTION profile_events_sync_name_slug();

      -- NOTE: rows cached before the column existed are backfilled ONCE by
      -- backfillProfileNameSlugs() after this transaction commits — a data
      -- scan must never run inside this advisory-locked DDL batch (the ALTER
      -- above holds an exclusive lock on profile_events until COMMIT).

      -- Wallet events (kind 7375 - proofs, kind 7376 - spending history, kind 17375 - wallet config, kind 37375 - wallet state)
      CREATE TABLE IF NOT EXISTS wallet_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT wallet_events_kind_check CHECK (kind IN (7375, 7376, 17375, 37375))
      );

      CREATE INDEX IF NOT EXISTS idx_wallet_events_pubkey ON wallet_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_wallet_events_kind ON wallet_events(kind);

      -- Community events (kind 34550 - community definition, kind 1111 - posts, kind 4550 - approvals)
      CREATE TABLE IF NOT EXISTS community_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT community_events_kind_check CHECK (kind IN (34550, 1111, 4550))
      );

      CREATE INDEX IF NOT EXISTS idx_community_events_pubkey ON community_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_community_events_kind ON community_events(kind);

      -- Relay/config events (kind 10002 - relays, kind 10063 - blossom servers, kind 30405 - cart/saved)
      CREATE TABLE IF NOT EXISTS config_events (
          id TEXT PRIMARY KEY,
          pubkey TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          kind INTEGER NOT NULL,
          tags JSONB NOT NULL,
          content TEXT NOT NULL,
          sig TEXT NOT NULL,
          cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT config_events_kind_check CHECK (kind IN (10002, 10063, 30405))
      );

      CREATE INDEX IF NOT EXISTS idx_config_events_pubkey ON config_events(pubkey);

      -- Discount codes table
      -- discount_percentage may be 0 when the code only offers a shipping
      -- discount (shipping_discount_type != 'none'). The composite "must
      -- discount something" check is enforced below.
      CREATE TABLE IF NOT EXISTS discount_codes (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL,
          pubkey TEXT NOT NULL,
          discount_percentage DECIMAL(5,2) NOT NULL DEFAULT 0 CHECK (discount_percentage >= 0 AND discount_percentage <= 100),
          shipping_discount_type TEXT NOT NULL DEFAULT 'none' CHECK (shipping_discount_type IN ('none','percent','fixed','free')),
          shipping_discount_value DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (shipping_discount_value >= 0),
          expiration BIGINT,
          max_uses INTEGER,
          times_used INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(code, pubkey),
          CONSTRAINT discount_codes_has_discount CHECK (
            discount_percentage > 0 OR shipping_discount_type <> 'none'
          )
      );

      CREATE INDEX IF NOT EXISTS idx_discount_codes_pubkey ON discount_codes(pubkey);
      CREATE INDEX IF NOT EXISTS idx_discount_codes_code ON discount_codes(code);

      -- Stripe Connect accounts table
      CREATE TABLE IF NOT EXISTS stripe_connect_accounts (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL UNIQUE,
          stripe_account_id TEXT NOT NULL,
          onboarding_complete BOOLEAN DEFAULT FALSE,
          charges_enabled BOOLEAN DEFAULT FALSE,
          payouts_enabled BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_stripe_connect_pubkey ON stripe_connect_accounts(pubkey);
      CREATE INDEX IF NOT EXISTS idx_stripe_connect_account_id ON stripe_connect_accounts(stripe_account_id);

      -- Sales tax via Stripe Tax is ON by default for connected accounts; sellers
      -- can turn it off in settings. No tax is actually charged until the seller
      -- adds the US states they're registered in (Stripe returns zero without nexus).
      ALTER TABLE stripe_connect_accounts ADD COLUMN IF NOT EXISTS tax_enabled BOOLEAN DEFAULT TRUE;

      -- Account type: 'express' accounts are platform-hosted (Stripe Express
      -- dashboard); 'standard' accounts are seller-owned full Stripe accounts
      -- linked via OAuth. Rows predating this column are all Express.
      ALTER TABLE stripe_connect_accounts ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'express';

      -- One-time migration to flip the feature from opt-in to on-by-default: while
      -- the column still carries the old FALSE default, enable existing accounts and
      -- switch the default to TRUE. Guarded by the current default so app restarts
      -- never re-enable a seller who has deliberately turned tax off.
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'stripe_connect_accounts'
            AND column_name = 'tax_enabled'
            AND column_default = 'false'
        ) THEN
          UPDATE stripe_connect_accounts SET tax_enabled = TRUE WHERE tax_enabled = FALSE;
          ALTER TABLE stripe_connect_accounts ALTER COLUMN tax_enabled SET DEFAULT TRUE;
        END IF;
      END $$;

      -- Notification emails table for buyers and sellers
      CREATE TABLE IF NOT EXISTS notification_emails (
          id SERIAL PRIMARY KEY,
          pubkey TEXT,
          email TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('buyer', 'seller')),
          order_id TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_notification_emails_pubkey ON notification_emails(pubkey);
      CREATE INDEX IF NOT EXISTS idx_notification_emails_order_id ON notification_emails(order_id);
      CREATE INDEX IF NOT EXISTS idx_notification_emails_role ON notification_emails(role);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_emails_seller_unique ON notification_emails(pubkey) WHERE role = 'seller';
      CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_emails_buyer_order_unique ON notification_emails(order_id) WHERE role = 'buyer';

      -- Shop slug registry for storefront URLs
      CREATE TABLE IF NOT EXISTS shop_slugs (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL UNIQUE,
          slug TEXT NOT NULL UNIQUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_shop_slugs_slug ON shop_slugs(slug);
      CREATE INDEX IF NOT EXISTS idx_shop_slugs_pubkey ON shop_slugs(pubkey);

      -- Custom domain mappings for seller storefronts
      CREATE TABLE IF NOT EXISTS custom_domains (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL UNIQUE,
          domain TEXT NOT NULL UNIQUE,
          shop_slug TEXT NOT NULL,
          verified BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_custom_domains_domain ON custom_domains(domain);
      CREATE INDEX IF NOT EXISTS idx_custom_domains_pubkey ON custom_domains(pubkey);

      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS domain_type TEXT DEFAULT 'subdomain';
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS verification_token TEXT;
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS tls_status TEXT DEFAULT 'pending_dns';
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS attached_at TIMESTAMP;
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS admin_notified_at TIMESTAMP;
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS provider_status TEXT;
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS provider_error TEXT;
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS provider_records JSONB;
      ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS www_redirect BOOLEAN DEFAULT TRUE;
      CREATE INDEX IF NOT EXISTS idx_custom_domains_tls_status ON custom_domains(tls_status);

      CREATE TABLE IF NOT EXISTS job_leases (
          name TEXT PRIMARY KEY,
          locked_until TIMESTAMPTZ NOT NULL
      );
      CREATE TABLE IF NOT EXISTS vercel_domain_ops (
          id SERIAL PRIMARY KEY,
          kind TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Seller-owned authenticated email sending domains (SendGrid Domain
      -- Authentication). Lets Herd sellers send order + flow emails from their
      -- own domain. The custom from-address is only used once SendGrid reports
      -- the domain valid; otherwise the platform's global verified sender is used.
      CREATE TABLE IF NOT EXISTS email_sender_domains (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL UNIQUE,
          domain TEXT NOT NULL UNIQUE,
          sendgrid_domain_id BIGINT UNIQUE,
          subdomain TEXT,
          dns_records JSONB,
          valid BOOLEAN DEFAULT FALSE,
          from_email TEXT,
          last_validation_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_email_sender_domains_pubkey ON email_sender_domains(pubkey);
      CREATE INDEX IF NOT EXISTS idx_email_sender_domains_domain ON email_sender_domains(domain);

      -- Per-seller marketing unsubscribe list. A buyer/subscriber who opts out of
      -- one seller's broadcasts is suppressed only for that seller (scoped key).
      -- The reason column records WHY the row exists: 'user' (the contact
      -- clicked unsubscribe) vs 'suppressed' (the provider rejected the
      -- address as undeliverable, so we durably suppress it). Without it a
      -- seller cannot tell an opt-out from a dead address.
      CREATE TABLE IF NOT EXISTS email_unsubscribes (
          seller_pubkey TEXT NOT NULL,
          email TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT 'user',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (seller_pubkey, email)
      );

      CREATE INDEX IF NOT EXISTS idx_email_unsubscribes_seller ON email_unsubscribes(seller_pubkey);

      -- Account-global cache of addresses on SendGrid's suppression lists
      -- (hard bounces + spam reports), pulled by the suppression sync. Kept
      -- SEPARATE from the per-seller email_unsubscribes rows so an address
      -- that enters a seller's audience AFTER it was suppressed is still
      -- filtered out of every audience query — the per-seller row can only
      -- exist for sellers whose audience contained the address at sync time.
      CREATE TABLE IF NOT EXISTS sendgrid_suppressed_emails (
          email TEXT PRIMARY KEY,
          list TEXT NOT NULL,
          first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Idempotency ledger for blog-post email broadcasts. A unique
      -- (pubkey, d_tag, event_id) row guarantees a given published version is
      -- emailed to the audience at most once even under double-click / retry.
      CREATE TABLE IF NOT EXISTS blog_email_broadcasts (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL,
          d_tag TEXT NOT NULL,
          event_id TEXT NOT NULL,
          audience_source TEXT NOT NULL DEFAULT 'all',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_blog_email_broadcasts_pubkey ON blog_email_broadcasts(pubkey);
    `);

      // WHY each unsubscribe row exists: 'user' (clicked unsubscribe) vs
      // 'suppressed' (provider dead-address suppression). Rows that predate
      // the column keep the 'user' default — the safest reading of a
      // historical opt-out list.
      await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'email_unsubscribes' AND column_name = 'reason'
        ) THEN
          ALTER TABLE email_unsubscribes ADD COLUMN reason TEXT NOT NULL DEFAULT 'user';
        END IF;
      END $$;
    `);

      // Per-segment broadcast claims: pre-segment rows keyed the whole published
      // version via UNIQUE(pubkey, d_tag, event_id). Add the segment column and
      // replace that key with (pubkey, d_tag, event_id, audience_source) so each
      // audience segment gets its own one-shot claim. The legacy constraint is
      // dropped by NAME LOOKUP (not DROP ... IF EXISTS with a guessed name) so a
      // divergent auto-generated name can't silently survive and break every
      // segment claim as 'claim-failed'.
      await client.query(`
      DO $$
      DECLARE
        legacy_key text;
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'blog_email_broadcasts' AND column_name = 'audience_source'
        ) THEN
          ALTER TABLE blog_email_broadcasts
            ADD COLUMN audience_source TEXT NOT NULL DEFAULT 'all';
        END IF;

        SELECT c.conname INTO legacy_key
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
         WHERE t.relname = 'blog_email_broadcasts'
           AND c.contype = 'u'
           AND (
             SELECT array_agg(a.attname::text ORDER BY a.attname::text)
               FROM unnest(c.conkey) AS k(attnum)
               JOIN pg_attribute a
                 ON a.attrelid = t.oid AND a.attnum = k.attnum
           ) = ARRAY['d_tag', 'event_id', 'pubkey']::text[];
        IF legacy_key IS NOT NULL THEN
          EXECUTE format('ALTER TABLE blog_email_broadcasts DROP CONSTRAINT %I', legacy_key);
        END IF;
      END $$;
    `);
      await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS blog_email_broadcasts_version_segment_key
        ON blog_email_broadcasts (pubkey, d_tag, event_id, audience_source);

      -- Per-recipient delivery ledger: a contact is emailed at most once per
      -- published version ACROSS all segment sends. Claimed atomically before
      -- each send and released if that send fails (so a retry can re-attempt).
      -- Segment membership alone cannot dedup: a capture's source is MUTABLE
      -- (subscription -> popup when they later claim a welcome offer), so a
      -- membership-based exclusion would re-email them after the flip.
      CREATE TABLE IF NOT EXISTS blog_email_broadcast_recipients (
          pubkey TEXT NOT NULL,
          d_tag TEXT NOT NULL,
          event_id TEXT NOT NULL,
          email TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (pubkey, d_tag, event_id, email)
      );

      -- One-time (agent-triggered) broadcast claims: one row per
      -- (pubkey, claim_key) so a retried send with the same idempotency key
      -- or identical content can never blast the audience twice. The daily
      -- broadcast cap counts these rows.
      CREATE TABLE IF NOT EXISTS one_time_broadcast_claims (
          pubkey TEXT NOT NULL,
          claim_key TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (pubkey, claim_key)
      );

      -- Binds a claim key to the content it first sent (key reuse with
      -- different content is rejected). Nullable: rows predate the column.
      ALTER TABLE one_time_broadcast_claims
        ADD COLUMN IF NOT EXISTS content_key TEXT;

      -- Per-recipient delivery ledger for one-time broadcasts, keyed by
      -- CONTENT hash: at most one delivery per contact per content, across
      -- any claim key. Released only on a definite provider rejection.
      CREATE TABLE IF NOT EXISTS one_time_broadcast_recipients (
          pubkey TEXT NOT NULL,
          claim_key TEXT NOT NULL,
          email TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (pubkey, claim_key, email)
      );

      -- Supports the daily-cap COUNT in claimOneTimeBroadcastWithCap
      -- (pubkey + 24h created_at window; the claim_key LIKE prefix rides
      -- along as a filter on the handful of matching rows).
      CREATE INDEX IF NOT EXISTS idx_one_time_broadcast_claims_pubkey_created
        ON one_time_broadcast_claims(pubkey, created_at);

      -- Subscriptions table for recurring product subscriptions
      CREATE TABLE IF NOT EXISTS subscriptions (
          id SERIAL PRIMARY KEY,
          -- NOT unique on its own: a multi-seller recurring cart creates ONE
          -- Stripe subscription but persists one row per recurring item.
          -- Uniqueness is the composite index
          -- idx_subscriptions_sub_product_uq (stripe_subscription_id,
          -- product_event_id) created below.
          stripe_subscription_id TEXT NOT NULL,
          stripe_customer_id TEXT NOT NULL,
          buyer_pubkey TEXT,
          buyer_email TEXT NOT NULL,
          seller_pubkey TEXT NOT NULL,
          product_event_id TEXT NOT NULL,
          connected_account_id TEXT,
          quantity INTEGER NOT NULL DEFAULT 1,
          variant_info JSONB,
          frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'every_2_weeks', 'monthly', 'every_2_months', 'quarterly')),
          discount_percent DECIMAL(5,2) NOT NULL CHECK (discount_percent >= 0 AND discount_percent <= 100),
          base_price NUMERIC(12,2) NOT NULL,
          subscription_price NUMERIC(12,2) NOT NULL,
          currency TEXT NOT NULL DEFAULT 'usd',
          shipping_address JSONB,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
          next_billing_date TIMESTAMP,
          next_shipping_date TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_subscription_id ON subscriptions(stripe_subscription_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_sub_product_uq ON subscriptions(stripe_subscription_id, product_event_id);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_customer_id ON subscriptions(stripe_customer_id);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_buyer_pubkey ON subscriptions(buyer_pubkey);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_buyer_email ON subscriptions(buyer_email);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_seller_pubkey ON subscriptions(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);

      -- Subscription notifications table
      CREATE TABLE IF NOT EXISTS subscription_notifications (
          id SERIAL PRIMARY KEY,
          subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('renewal_reminder', 'address_change', 'cancellation')),
          sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          method TEXT NOT NULL CHECK (method IN ('email', 'nostr', 'both'))
      );

      CREATE INDEX IF NOT EXISTS idx_subscription_notifications_subscription_id ON subscription_notifications(subscription_id);
      CREATE INDEX IF NOT EXISTS idx_subscription_notifications_type ON subscription_notifications(type);

      -- Email flow definitions
      CREATE TABLE IF NOT EXISTS email_flows (
          id SERIAL PRIMARY KEY,
          seller_pubkey TEXT NOT NULL,
          name TEXT NOT NULL,
          flow_type TEXT NOT NULL CHECK (flow_type IN ('welcome_series', 'abandoned_cart', 'post_purchase', 'winback', 'one_time')),
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused')),
          from_name TEXT,
          reply_to TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_email_flows_seller_pubkey ON email_flows(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_email_flows_flow_type ON email_flows(flow_type);
      CREATE INDEX IF NOT EXISTS idx_email_flows_status ON email_flows(status);

      -- Individual steps in an email flow
      CREATE TABLE IF NOT EXISTS email_flow_steps (
          id SERIAL PRIMARY KEY,
          flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
          step_order INTEGER NOT NULL,
          subject TEXT NOT NULL,
          body_html TEXT NOT NULL,
          delay_hours INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_email_flow_steps_flow_id ON email_flow_steps(flow_id);

      -- Tracks who is enrolled in an email flow
      CREATE TABLE IF NOT EXISTS email_flow_enrollments (
          id SERIAL PRIMARY KEY,
          flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
          recipient_email TEXT NOT NULL,
          recipient_pubkey TEXT,
          enrollment_data JSONB,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
          enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          completed_at TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_email_flow_enrollments_flow_id ON email_flow_enrollments(flow_id);
      CREATE INDEX IF NOT EXISTS idx_email_flow_enrollments_recipient_email ON email_flow_enrollments(recipient_email);
      CREATE INDEX IF NOT EXISTS idx_email_flow_enrollments_status ON email_flow_enrollments(status);

      -- Tracks which steps have been sent for each enrollment
      CREATE TABLE IF NOT EXISTS email_flow_executions (
          id SERIAL PRIMARY KEY,
          enrollment_id INTEGER NOT NULL REFERENCES email_flow_enrollments(id) ON DELETE CASCADE,
          step_id INTEGER NOT NULL REFERENCES email_flow_steps(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
          scheduled_for TIMESTAMP NOT NULL,
          sent_at TIMESTAMP,
          error_message TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_email_flow_executions_enrollment_id ON email_flow_executions(enrollment_id);
      CREATE INDEX IF NOT EXISTS idx_email_flow_executions_step_id ON email_flow_executions(step_id);
      CREATE INDEX IF NOT EXISTS idx_email_flow_executions_status ON email_flow_executions(status);
      CREATE INDEX IF NOT EXISTS idx_email_flow_executions_scheduled_for ON email_flow_executions(scheduled_for);

      -- Tracks clicks on tracked links inside flow emails
      CREATE TABLE IF NOT EXISTS email_flow_clicks (
          id SERIAL PRIMARY KEY,
          flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
          step_id INTEGER REFERENCES email_flow_steps(id) ON DELETE SET NULL,
          enrollment_id INTEGER REFERENCES email_flow_enrollments(id) ON DELETE SET NULL,
          execution_id INTEGER REFERENCES email_flow_executions(id) ON DELETE SET NULL,
          seller_pubkey TEXT NOT NULL,
          destination_url TEXT NOT NULL,
          clicked_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_email_flow_clicks_seller ON email_flow_clicks(seller_pubkey, clicked_at);
      CREATE INDEX IF NOT EXISTS idx_email_flow_clicks_flow_step ON email_flow_clicks(flow_id, step_id);
      CREATE INDEX IF NOT EXISTS idx_email_flow_clicks_enrollment ON email_flow_clicks(enrollment_id);

      -- Tracks opens (tracking-pixel hits) on flow emails
      CREATE TABLE IF NOT EXISTS email_flow_opens (
          id SERIAL PRIMARY KEY,
          flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
          step_id INTEGER REFERENCES email_flow_steps(id) ON DELETE SET NULL,
          enrollment_id INTEGER REFERENCES email_flow_enrollments(id) ON DELETE SET NULL,
          execution_id INTEGER REFERENCES email_flow_executions(id) ON DELETE SET NULL,
          seller_pubkey TEXT NOT NULL,
          opened_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_email_flow_opens_seller ON email_flow_opens(seller_pubkey, opened_at);
      CREATE INDEX IF NOT EXISTS idx_email_flow_opens_flow_step ON email_flow_opens(flow_id, step_id);
      CREATE INDEX IF NOT EXISTS idx_email_flow_opens_execution ON email_flow_opens(execution_id);

      -- Attributes orders back to the flow email that drove them (last-touch)
      CREATE TABLE IF NOT EXISTS email_flow_conversions (
          id SERIAL PRIMARY KEY,
          seller_pubkey TEXT NOT NULL,
          flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
          step_id INTEGER REFERENCES email_flow_steps(id) ON DELETE SET NULL,
          enrollment_id INTEGER REFERENCES email_flow_enrollments(id) ON DELETE SET NULL,
          execution_id INTEGER REFERENCES email_flow_executions(id) ON DELETE SET NULL,
          order_id TEXT NOT NULL,
          amount TEXT,
          currency TEXT,
          attributed_event TEXT NOT NULL CHECK (attributed_event IN ('click', 'sent')),
          converted_at TIMESTAMP NOT NULL DEFAULT NOW(),
          UNIQUE(order_id, seller_pubkey)
      );

      CREATE INDEX IF NOT EXISTS idx_email_flow_conversions_seller ON email_flow_conversions(seller_pubkey, converted_at);
      CREATE INDEX IF NOT EXISTS idx_email_flow_conversions_flow_step ON email_flow_conversions(flow_id, step_id);

      -- Cart activity reports for abandoned cart flow triggers
      CREATE TABLE IF NOT EXISTS cart_reports (
          id SERIAL PRIMARY KEY,
          seller_pubkey TEXT NOT NULL,
          buyer_email TEXT NOT NULL,
          buyer_pubkey TEXT,
          cart_items JSONB NOT NULL,
          reported_at TIMESTAMP NOT NULL DEFAULT NOW(),
          enrolled BOOLEAN DEFAULT FALSE,
          UNIQUE(seller_pubkey, buyer_email)
      );

      CREATE INDEX IF NOT EXISTS idx_cart_reports_reported_at ON cart_reports(reported_at);
      CREATE INDEX IF NOT EXISTS idx_cart_reports_enrolled ON cart_reports(enrolled);
      
      -- MCP API Keys table
      CREATE TABLE IF NOT EXISTS mcp_api_keys (
          id SERIAL PRIMARY KEY,
          key_prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          pubkey TEXT NOT NULL,
          permissions TEXT NOT NULL DEFAULT 'read' CHECK (permissions IN ('read', 'read_write', 'full_access')),
          audience TEXT NOT NULL DEFAULT 'seller' CHECK (audience IN ('shopping', 'seller')),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          last_used_at TIMESTAMP,
          is_active BOOLEAN DEFAULT TRUE,
          encrypted_nsec TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_key_hash ON mcp_api_keys(key_hash);
      CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_pubkey ON mcp_api_keys(pubkey);

      -- MCP Orders table
      CREATE TABLE IF NOT EXISTS mcp_orders (
          id SERIAL PRIMARY KEY,
          order_id TEXT NOT NULL UNIQUE,
          api_key_id INTEGER REFERENCES mcp_api_keys(id),
          buyer_pubkey TEXT NOT NULL,
          seller_pubkey TEXT NOT NULL,
          product_id TEXT NOT NULL,
          product_title TEXT,
          quantity INTEGER NOT NULL DEFAULT 1,
          amount_total NUMERIC(12,2) NOT NULL,
          currency TEXT NOT NULL DEFAULT 'usd',
          buyer_email TEXT,
          shipping_address JSONB,
          payment_intent_id TEXT,
          payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'processing', 'paid', 'failed', 'refunded')),
          order_status TEXT NOT NULL DEFAULT 'pending' CHECK (order_status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      
      CREATE INDEX IF NOT EXISTS idx_mcp_orders_order_id ON mcp_orders(order_id);
      CREATE INDEX IF NOT EXISTS idx_mcp_orders_buyer_pubkey ON mcp_orders(buyer_pubkey);
      CREATE INDEX IF NOT EXISTS idx_mcp_orders_seller_pubkey ON mcp_orders(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_mcp_orders_api_key_id ON mcp_orders(api_key_id);

      -- MCP Request Proofs table (replay protection for signed Nostr auth proofs)
      CREATE TABLE IF NOT EXISTS mcp_request_proofs (
          event_id TEXT NOT NULL,
          pubkey TEXT NOT NULL,
          action TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (event_id)
      );

      CREATE INDEX IF NOT EXISTS idx_mcp_request_proofs_created_at ON mcp_request_proofs(created_at);

      -- MCP OAuth 2.1 tables (also created lazily by utils/oauth/store.ts).
      CREATE TABLE IF NOT EXISTS oauth_clients (
          client_id TEXT PRIMARY KEY,
          client_secret_hash TEXT,
          client_name TEXT NOT NULL,
          redirect_uris JSONB NOT NULL,
          grant_types JSONB NOT NULL,
          token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
          client_id_issued_at BIGINT NOT NULL,
          metadata_url TEXT,
          created_at TIMESTAMPTZ DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS oauth_grants (
          id SERIAL PRIMARY KEY,
          client_id TEXT NOT NULL,
          pubkey TEXT NOT NULL,
          scopes TEXT NOT NULL,
          resource TEXT NOT NULL,
          api_key_id INTEGER NOT NULL,
          created_at TIMESTAMPTZ DEFAULT now(),
          revoked_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_oauth_grants_pubkey ON oauth_grants(pubkey);
      CREATE INDEX IF NOT EXISTS idx_oauth_grants_client ON oauth_grants(client_id);
      CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
          code_hash TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          pubkey TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          scopes TEXT NOT NULL,
          resource TEXT NOT NULL,
          code_challenge TEXT NOT NULL,
          grant_id INTEGER,
          expires_at TIMESTAMPTZ NOT NULL,
          consumed_at TIMESTAMPTZ
      );
      CREATE TABLE IF NOT EXISTS oauth_access_tokens (
          token_hash TEXT PRIMARY KEY,
          grant_id INTEGER NOT NULL REFERENCES oauth_grants(id),
          expires_at TIMESTAMPTZ NOT NULL,
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_oauth_access_tokens_grant ON oauth_access_tokens(grant_id);
      CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
          token_hash TEXT PRIMARY KEY,
          grant_id INTEGER NOT NULL REFERENCES oauth_grants(id),
          family_id TEXT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          revoked_at TIMESTAMPTZ,
          replaced_by_hash TEXT,
          created_at TIMESTAMPTZ DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_oauth_refresh_tokens_grant ON oauth_refresh_tokens(grant_id);
      CREATE INDEX IF NOT EXISTS idx_oauth_refresh_tokens_family ON oauth_refresh_tokens(family_id);
      CREATE TABLE IF NOT EXISTS oauth_audit_log (
          id SERIAL PRIMARY KEY,
          event TEXT NOT NULL,
          client_id TEXT,
          pubkey TEXT,
          grant_id INTEGER,
          detail JSONB,
          created_at TIMESTAMPTZ DEFAULT now()
      );

      -- Agent feedback from the MCP report_issue tool. Secrets/PII are
      -- stripped before insert.
      CREATE TABLE IF NOT EXISTS mcp_agent_feedback (
          id SERIAL PRIMARY KEY,
          report_type TEXT NOT NULL CHECK (report_type IN ('bug', 'feature_request', 'gave_up')),
          attempted TEXT NOT NULL,
          happened TEXT NOT NULL,
          why_needed TEXT,
          how_used TEXT,
          tool_name TEXT,
          error_text TEXT,
          api_key_id INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_mcp_agent_feedback_created_at ON mcp_agent_feedback(created_at);
      CREATE INDEX IF NOT EXISTS idx_mcp_agent_feedback_type ON mcp_agent_feedback(report_type);

      -- Pending Lightning quotes (one per order awaiting settlement).
      -- Persisted so verify-payment survives restarts / multi-instance polls;
      -- expires_at is TIMESTAMPTZ so the stored deadline is zone-independent.
      CREATE TABLE IF NOT EXISTS mcp_lightning_quotes (
          order_id TEXT PRIMARY KEY,
          quote TEXT NOT NULL,
          mint_url TEXT NOT NULL,
          amount BIGINT NOT NULL,
          product_id TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          inventory_variant_key TEXT NOT NULL DEFAULT '_default',
          discount_code TEXT,
          seller_pubkey TEXT,
          expires_at TIMESTAMPTZ,
          claimed_at TIMESTAMPTZ,
          payment_hash TEXT,
          authority TEXT NOT NULL DEFAULT 'mint',
          invoice TEXT,
          request_hash TEXT,
          authority_api_key TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_mcp_lightning_quotes_expires_at ON mcp_lightning_quotes(expires_at);

      -- x402 (Bitcoin Lightning HTTP-402) replay store: every settled
      -- (network, payment hash) pair, recorded atomically at settlement so a
      -- preimage can never be replayed against a second order. Also serves as
      -- the receipt linking a settled payment to its order.
      CREATE TABLE IF NOT EXISTS x402_settled_payments (
          payment_hash TEXT PRIMARY KEY,
          network TEXT NOT NULL,
          amount_msat BIGINT NOT NULL,
          order_id TEXT,
          api_key_id INTEGER,
          buyer_pubkey TEXT,
          settled_at TIMESTAMPTZ DEFAULT now()
      );

      -- Self-migrate deployments whose MCP tables predate the canonical
      -- module DDL (utils/mcp/auth.ts): added columns + widened permissions
      -- check. Whichever initializer runs first wins the CREATE, so both
      -- copies must agree AND existing databases must be altered forward.
      ALTER TABLE mcp_api_keys ADD COLUMN IF NOT EXISTS encrypted_nsec TEXT;
      ALTER TABLE mcp_orders ADD COLUMN IF NOT EXISTS buyer_email TEXT;
      ALTER TABLE mcp_orders ADD COLUMN IF NOT EXISTS payment_intent_id TEXT;
      ALTER TABLE mcp_orders ALTER COLUMN currency SET DEFAULT 'usd';
      ALTER TABLE mcp_lightning_quotes ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
      ALTER TABLE mcp_lightning_quotes ADD COLUMN IF NOT EXISTS payment_hash TEXT;
      ALTER TABLE mcp_lightning_quotes ADD COLUMN IF NOT EXISTS authority TEXT NOT NULL DEFAULT 'mint';
      -- x402 settlement evidence: the exact invoice issued for the challenge,
      -- the request hash it was bound to, and (seller-authority quotes) the
      -- encrypted credentials that verify it — so settlement/verification
      -- validate against the ORIGINAL challenge even if the seller later
      -- rotates or disconnects their node.
      ALTER TABLE mcp_lightning_quotes ADD COLUMN IF NOT EXISTS invoice TEXT;
      ALTER TABLE mcp_lightning_quotes ADD COLUMN IF NOT EXISTS request_hash TEXT;
      ALTER TABLE mcp_lightning_quotes ADD COLUMN IF NOT EXISTS authority_api_key TEXT;
      CREATE INDEX IF NOT EXISTS idx_mcp_lightning_quotes_payment_hash ON mcp_lightning_quotes(payment_hash);
      ALTER TABLE mcp_api_keys DROP CONSTRAINT IF EXISTS mcp_api_keys_permissions_check;
      ALTER TABLE mcp_api_keys ADD CONSTRAINT mcp_api_keys_permissions_check
        CHECK (permissions IN ('read', 'read_write', 'full_access'));
      -- Audience split: existing keys backfill to 'seller' (stored permissions
      -- tier still applies, so nothing is escalated); shopping keys are
      -- created explicitly. Constraint re-add is idempotent like above.
      ALTER TABLE mcp_api_keys ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'seller';
      ALTER TABLE mcp_api_keys DROP CONSTRAINT IF EXISTS mcp_api_keys_audience_check;
      ALTER TABLE mcp_api_keys ADD CONSTRAINT mcp_api_keys_audience_check
        CHECK (audience IN ('shopping', 'seller'));

      -- Email auth table
      CREATE TABLE IF NOT EXISTS email_auth (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        pubkey VARCHAR(64) NOT NULL,
        encrypted_nsec TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_email_auth_email ON email_auth(email);
      CREATE INDEX IF NOT EXISTS idx_email_auth_pubkey ON email_auth(pubkey);

      -- OAuth auth table
      CREATE TABLE IF NOT EXISTS oauth_auth (
        id SERIAL PRIMARY KEY,
        provider VARCHAR(50) NOT NULL,
        provider_user_id VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL,
        pubkey VARCHAR(64) NOT NULL,
        encrypted_nsec TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(provider, provider_user_id)
      );

      CREATE INDEX IF NOT EXISTS idx_oauth_auth_pubkey ON oauth_auth(pubkey);

      -- Account recovery table
      CREATE TABLE IF NOT EXISTS account_recovery (
        id SERIAL PRIMARY KEY,
        pubkey VARCHAR(64) NOT NULL,
        email VARCHAR(255) NOT NULL,
        recovery_key_hash VARCHAR(255) NOT NULL,
        recovery_encrypted_nsec TEXT NOT NULL,
        auth_type VARCHAR(20) NOT NULL CHECK (auth_type IN ('email', 'oauth', 'nsec')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(pubkey)
      );

      CREATE INDEX IF NOT EXISTS idx_account_recovery_pubkey ON account_recovery(pubkey);
      CREATE INDEX IF NOT EXISTS idx_account_recovery_email ON account_recovery(email);

      -- Match the recovery routes and db/schema.sql. CREATE-only: existing
      -- email/token rows remain valid; do not reinterpret pubkey/token_hash rows.
      CREATE TABLE IF NOT EXISTS account_recovery_tokens (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        token VARCHAR(255) NOT NULL UNIQUE,
        expires_at TIMESTAMP NOT NULL,
        used BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- No column migration here: an older, incompatible bootstrap requires
      -- an explicit migration review, not a lossy token conversion at startup.

      -- Recovery email verifications table
      CREATE TABLE IF NOT EXISTS recovery_email_verifications (
        id SERIAL PRIMARY KEY,
        pubkey VARCHAR(64) NOT NULL,
        email VARCHAR(255) NOT NULL,
        code VARCHAR(6) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        used BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_recovery_email_verifications_pubkey ON recovery_email_verifications(pubkey);

      -- Signups table
      CREATE TABLE IF NOT EXISTS signups (
        id SERIAL PRIMARY KEY,
        contact VARCHAR(255) NOT NULL UNIQUE,
        contact_type VARCHAR(10) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- UTM tracking table
      CREATE TABLE IF NOT EXISTS utm_tracking (
        id SERIAL PRIMARY KEY,
        utm_source VARCHAR(255),
        utm_medium VARCHAR(255),
        utm_campaign VARCHAR(255),
        utm_term VARCHAR(255),
        utm_content VARCHAR(255),
        referrer TEXT,
        user_agent TEXT,
        ip_address VARCHAR(45),
        visited_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Widen UTM columns on databases created by an older schema (VARCHAR(45)).
      -- CREATE TABLE IF NOT EXISTS never alters existing columns, so long
      -- campaign values kept failing with Postgres 22001 in production.
      -- Widening VARCHAR is a metadata-only change (no table rewrite).
      ALTER TABLE utm_tracking ALTER COLUMN utm_source TYPE VARCHAR(255);
      ALTER TABLE utm_tracking ALTER COLUMN utm_medium TYPE VARCHAR(255);
      ALTER TABLE utm_tracking ALTER COLUMN utm_campaign TYPE VARCHAR(255);
      ALTER TABLE utm_tracking ALTER COLUMN utm_term TYPE VARCHAR(255);
      ALTER TABLE utm_tracking ALTER COLUMN utm_content TYPE VARCHAR(255);

      -- Shippo: purchased shipping labels (label history per seller)
      CREATE TABLE IF NOT EXISTS shipping_labels (
        id SERIAL PRIMARY KEY,
        pubkey TEXT NOT NULL,
        shipment_id TEXT NOT NULL,
        order_id TEXT,
        tracking_code TEXT,
        tracking_url TEXT,
        label_url TEXT NOT NULL,
        label_format TEXT,
        rate_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        carrier TEXT,
        service TEXT,
        is_return BOOLEAN NOT NULL DEFAULT FALSE,
        from_summary TEXT,
        to_summary TEXT,
        parcel_summary TEXT,
        purchased_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      -- Drop the legacy UNIQUE(shipment_id, is_return) constraint if it
      -- exists from an earlier deploy. Label rows are append-only so the
      -- table is a complete history of every purchased label.
      ALTER TABLE shipping_labels
        DROP CONSTRAINT IF EXISTS shipping_labels_shipment_id_is_return_key;
      CREATE INDEX IF NOT EXISTS idx_shipping_labels_pubkey
        ON shipping_labels(pubkey);
      CREATE INDEX IF NOT EXISTS idx_shipping_labels_purchased_at
        ON shipping_labels(purchased_at DESC);
      CREATE INDEX IF NOT EXISTS idx_shipping_labels_pubkey_purchased_at
        ON shipping_labels(pubkey, purchased_at DESC);
      -- Hard guard against double-bought labels: at most one outbound label
      -- row per (pubkey, order_id). The Shippo charge happens before the
      -- insert, so a blocked insert surfaces via the CRITICAL reconciliation
      -- log instead of silently double-recording. Skipped with a notice when
      -- legacy duplicate rows exist (the index would fail to build).
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM shipping_labels
          WHERE order_id IS NOT NULL AND NOT is_return
          GROUP BY pubkey, order_id
          HAVING COUNT(*) > 1
          LIMIT 1
        ) THEN
          CREATE UNIQUE INDEX IF NOT EXISTS shipping_labels_outbound_order_key
            ON shipping_labels (pubkey, order_id)
            WHERE order_id IS NOT NULL AND NOT is_return;
        ELSE
          RAISE NOTICE 'shipping_labels has duplicate outbound order rows; skipping unique index';
        END IF;
      END $$;

      -- Shippo: per-seller saved parcel templates
      CREATE TABLE IF NOT EXISTS shipping_parcel_templates (
        id SERIAL PRIMARY KEY,
        pubkey TEXT NOT NULL,
        name TEXT NOT NULL,
        weight_oz NUMERIC(8, 2) NOT NULL,
        length_in NUMERIC(8, 2),
        width_in NUMERIC(8, 2),
        height_in NUMERIC(8, 2),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(pubkey, name)
      );
      CREATE INDEX IF NOT EXISTS idx_parcel_templates_pubkey
        ON shipping_parcel_templates(pubkey);

      -- Shippo: per-seller shipping defaults (ship-from + preferred carriers)
      CREATE TABLE IF NOT EXISTS shipping_defaults (
        pubkey TEXT PRIMARY KEY,
        from_name TEXT,
        from_company TEXT,
        from_street1 TEXT,
        from_street2 TEXT,
        from_city TEXT,
        from_state TEXT,
        from_zip TEXT,
        from_country TEXT DEFAULT 'US',
        from_phone TEXT,
        from_email TEXT,
        preferred_carriers TEXT NOT NULL DEFAULT 'USPS',
        auto_purchase_labels BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Shippo OAuth: per-seller connected Shippo accounts (gray-label).
      -- Sellers connect their own Shippo account; the access token never
      -- expires (no refresh flow) and Shippo bills the seller directly.
      CREATE TABLE IF NOT EXISTS shipping_oauth_connections (
        pubkey TEXT PRIMARY KEY,
        access_token TEXT NOT NULL,
        account_id TEXT,
        scope TEXT,
        status TEXT NOT NULL DEFAULT 'connected',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Shippo OAuth: short-lived state→pubkey binding for the OAuth callback
      -- (CSRF protection; the browser redirect carries no signed event).
      CREATE TABLE IF NOT EXISTS shipping_oauth_states (
        state TEXT PRIMARY KEY,
        pubkey TEXT NOT NULL,
        -- Authorize-time callback URL (same cutover-continuity reason as
        -- square_oauth_states.redirect_uri).
        redirect_uri TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE shipping_oauth_states ADD COLUMN IF NOT EXISTS redirect_uri TEXT;
      CREATE INDEX IF NOT EXISTS idx_shipping_oauth_states_created_at
        ON shipping_oauth_states(created_at);

      -- Square OAuth: per-seller connected Square accounts. Square is an
      -- ALTERNATIVE card processor to Stripe — a seller uses EITHER Stripe OR
      -- Square, never both (mutual exclusion enforced server-side at connect).
      -- Unlike Shippo's never-expiring tokens, Square access tokens EXPIRE
      -- (~30d) and are renewed with the refresh token, so access+refresh+expires
      -- are stored together. Charges land directly on the seller's Square
      -- account (no platform split). location_id + location_currency are
      -- captured at connect so checkout can refuse a currency mismatch.
      -- location_country feeds Apple Pay's payment request (countryCode).
      CREATE TABLE IF NOT EXISTS square_oauth_connections (
        pubkey TEXT PRIMARY KEY,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        expires_at TIMESTAMPTZ,
        merchant_id TEXT,
        location_id TEXT,
        location_currency TEXT,
        location_country TEXT,
        scope TEXT,
        status TEXT NOT NULL DEFAULT 'connected',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Square OAuth: short-lived state→pubkey binding for the OAuth callback
      -- (CSRF protection; the browser redirect carries no signed event).
      CREATE TABLE IF NOT EXISTS square_oauth_states (
        state TEXT PRIMARY KEY,
        pubkey TEXT NOT NULL,
        -- Authorize-time callback URL: the token exchange must replay it
        -- exactly, even if the base domain changed mid-flow (cutover).
        redirect_uri TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE square_oauth_states ADD COLUMN IF NOT EXISTS redirect_uri TEXT;
      ALTER TABLE square_oauth_connections ADD COLUMN IF NOT EXISTS location_country TEXT;
      CREATE INDEX IF NOT EXISTS idx_square_oauth_states_created_at
        ON square_oauth_states(created_at);

      -- Shippo: cross-instance shipment registry used for (a) shipment
      -- ownership (which seller quoted a shipment, authorizing its purchase)
      -- and (b) the atomic duplicate-purchase guard. Replaces the old
      -- in-memory maps so the guard holds across multiple server instances.
      -- Rows are transient: pruned automatically (owned rows after ~1h,
      -- purchased rows after ~7d). The permanent record of a purchased label
      -- lives in shipping_labels.
      CREATE TABLE IF NOT EXISTS shipping_shipment_claims (
        shipment_id TEXT PRIMARY KEY,
        pubkey TEXT NOT NULL,
        order_id TEXT,
        status TEXT NOT NULL DEFAULT 'owned',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_shipping_shipment_claims_created_at
        ON shipping_shipment_claims(created_at);
      ALTER TABLE shipping_shipment_claims
        ADD COLUMN IF NOT EXISTS order_id TEXT;

      -- One outbound label per seller order across manual mobile purchases,
      -- automatic webhook purchases, retries, and server instances.
      CREATE TABLE IF NOT EXISTS shipping_outbound_order_claims (
        pubkey TEXT NOT NULL,
        order_id TEXT NOT NULL,
        payment_ref TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        shipment_id TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (pubkey, order_id),
        UNIQUE (pubkey, payment_ref),
        CONSTRAINT shipping_outbound_order_claims_status_check
          CHECK (status IN ('pending', 'purchased'))
      );
      CREATE INDEX IF NOT EXISTS idx_shipping_outbound_order_claims_created_at
        ON shipping_outbound_order_claims(created_at);

      -- Preserve all money-safety claims created by the Phase 4 schema. A
      -- pending legacy row can represent an uncertain provider outcome, so it
      -- must remain blocking rather than reopening the order for purchase.
      CREATE TABLE IF NOT EXISTS shipping_label_order_claims (
        claim_key TEXT PRIMARY KEY,
        pubkey TEXT NOT NULL,
        order_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        shipment_id TEXT,
        reconcile_token TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_shipping_label_order_claims_created_at
        ON shipping_label_order_claims(created_at);
      -- Fixed-length token stamped into the Shippo transaction metadata (raw
      -- claim keys exceed Shippo's 100-char metadata limit); shared by the
      -- order and payment claims of one purchase so either can reconcile.
      ALTER TABLE shipping_label_order_claims
        ADD COLUMN IF NOT EXISTS reconcile_token TEXT;

      -- Checkout-time shipping binding for the web card auto-label-purchase
      -- routes (pages/api/shipping/auto-purchase*.ts): the destination, order
      -- and product the buyer entered when the payment was CREATED, keyed by
      -- the provider-issued payment id ('stripe:<pi_id>' / 'square:<id>') and
      -- seller. The auto-purchase routes re-verify settlement and then derive
      -- all three from this record instead of the request body, so a buyer
      -- holding a settled payment cannot redirect the seller-billed label to
      -- an arbitrary address or parcel. Transient: pruned after ~7 days.
      CREATE TABLE IF NOT EXISTS shipping_checkout_contexts (
        payment_ref TEXT NOT NULL,
        seller_pubkey TEXT NOT NULL,
        order_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        to_address JSONB NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (payment_ref, seller_pubkey)
      );
      CREATE INDEX IF NOT EXISTS idx_shipping_checkout_contexts_created_at
        ON shipping_checkout_contexts(created_at);

      -- NOTE: no dedup or unique index on (pubkey, order_id) here — the card
      -- auto-purchase flow deliberately holds TWO claims per order (a
      -- payment-bound replay guard AND the order-bound guard shared with the
      -- manual/mobile route). Per-order uniqueness for the manual/mobile flow
      -- is enforced by the shipping_outbound_order_claims PRIMARY KEY. Drop
      -- the index in case an interim build already created it.
      DROP INDEX IF EXISTS idx_shipping_label_order_claims_order;
      INSERT INTO shipping_outbound_order_claims
        (pubkey, order_id, payment_ref, status, shipment_id, created_at, updated_at)
      SELECT DISTINCT ON (pubkey, order_id)
        pubkey, order_id, claim_key, status, shipment_id, created_at, updated_at
      FROM shipping_label_order_claims
      WHERE status IN ('pending', 'purchased')
      ORDER BY pubkey, order_id,
        CASE WHEN status = 'purchased' THEN 0 ELSE 1 END,
        updated_at DESC
      ON CONFLICT DO NOTHING;

      INSERT INTO shipping_outbound_order_claims
        (pubkey, order_id, status, shipment_id)
      SELECT DISTINCT ON (pubkey, order_id)
        pubkey, order_id, 'purchased', shipment_id
      FROM shipping_labels
      WHERE order_id IS NOT NULL AND is_return = false
      ORDER BY pubkey, order_id, purchased_at DESC
      ON CONFLICT (pubkey, order_id) DO NOTHING;

      -- Backfill the auto-purchase toggle for sellers whose shipping_defaults
      -- row predates this column (defaults ON to match the new-row default).
      ALTER TABLE shipping_defaults
        ADD COLUMN IF NOT EXISTS auto_purchase_labels BOOLEAN NOT NULL DEFAULT TRUE;
    `);

      await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_name = 'message_events' AND column_name = 'is_read'
        ) THEN
          ALTER TABLE message_events ADD COLUMN is_read BOOLEAN DEFAULT FALSE;
        END IF;
        
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_name = 'message_events' AND column_name = 'order_status'
        ) THEN
          ALTER TABLE message_events ADD COLUMN order_status TEXT DEFAULT NULL;
        END IF;
        
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_name = 'message_events' AND column_name = 'order_id'
        ) THEN
          ALTER TABLE message_events ADD COLUMN order_id TEXT DEFAULT NULL;
        END IF;
      END $$;
    `);

      await client.query(`
      CREATE INDEX IF NOT EXISTS idx_message_events_is_read ON message_events(is_read);
      CREATE INDEX IF NOT EXISTS idx_message_events_order_id ON message_events(order_id);
    `);

      await ensureFailedRelayPublishesTable(client);

      await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'community_events_kind_check'
        ) THEN
          ALTER TABLE community_events DROP CONSTRAINT community_events_kind_check;
          ALTER TABLE community_events ADD CONSTRAINT community_events_kind_check CHECK (kind IN (34550, 1111, 4550));
        END IF;
      END $$;
    `);

      await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'discount_codes' AND column_name = 'max_uses'
        ) THEN
          ALTER TABLE discount_codes ADD COLUMN max_uses INTEGER;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'discount_codes' AND column_name = 'times_used'
        ) THEN
          ALTER TABLE discount_codes ADD COLUMN times_used INTEGER NOT NULL DEFAULT 0;
        END IF;
        -- Shipping discount columns (free / percent-off / fixed-amount-off
        -- shipping, layered on top of the existing product percentage).
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'discount_codes' AND column_name = 'shipping_discount_type'
        ) THEN
          ALTER TABLE discount_codes
            ADD COLUMN shipping_discount_type TEXT NOT NULL DEFAULT 'none'
            CHECK (shipping_discount_type IN ('none','percent','fixed','free'));
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'discount_codes' AND column_name = 'shipping_discount_value'
        ) THEN
          ALTER TABLE discount_codes
            ADD COLUMN shipping_discount_value DECIMAL(12,2) NOT NULL DEFAULT 0
            CHECK (shipping_discount_value >= 0);
        END IF;
        -- Relax the original "discount_percentage > 0" CHECK so a code can
        -- exist as shipping-discount-only (0% product, free/discounted
        -- shipping). The composite "must discount something" constraint is
        -- enforced by discount_codes_has_discount below.
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'discount_codes_discount_percentage_check'
        ) THEN
          ALTER TABLE discount_codes
            DROP CONSTRAINT discount_codes_discount_percentage_check;
          ALTER TABLE discount_codes
            ADD CONSTRAINT discount_codes_discount_percentage_check
            CHECK (discount_percentage >= 0 AND discount_percentage <= 100);
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'discount_codes_has_discount'
        ) THEN
          -- NOT VALID: enforce the "must discount something" rule for every
          -- INSERT/UPDATE going forward, but skip the one-time scan of
          -- existing rows. Production has pre-existing rows that predate this
          -- composite constraint (e.g. an early WELCOME* row that was written
          -- before the popup learned about shipping discounts); without NOT
          -- VALID the ALTER aborts the entire init script, the
          -- shipping_discount_type column never gets added, and every popup
          -- submission then 500s with "column does not exist". Grandfathering
          -- those rows is the right call: the popup capture endpoint won't
          -- ever read them, and a future cleanup can run VALIDATE CONSTRAINT
          -- discount_codes_has_discount after the bad rows are reconciled.
          ALTER TABLE discount_codes
            ADD CONSTRAINT discount_codes_has_discount CHECK (
              discount_percentage > 0 OR shipping_discount_type <> 'none'
            ) NOT VALID;
        END IF;
      END $$;
    `);

      // Storefront email/contact captures (welcome-offer popup + subscription
      // form). This table historically lived only in db/schema.sql, so bring it
      // into the runtime bootstrap alongside every other table. CREATE IF NOT
      // EXISTS is a no-op where it already exists.
      await client.query(`
      CREATE TABLE IF NOT EXISTS popup_email_captures (
          id SERIAL PRIMARY KEY,
          seller_pubkey TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT,
          discount_code TEXT NOT NULL,
          discount_percentage DECIMAL(5,2) NOT NULL,
          source TEXT NOT NULL DEFAULT 'popup',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(seller_pubkey, email)
      );

      CREATE INDEX IF NOT EXISTS idx_popup_email_captures_seller ON popup_email_captures(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_popup_email_captures_email ON popup_email_captures(email);
    `);

      // Order alert texts: sellers' verified numbers, buyers' per-order
      // consent (with the wording they agreed to), and a send log used for
      // duplicate protection and daily caps.
      await client.query(`
      CREATE TABLE IF NOT EXISTS sms_seller_alerts (
          pubkey TEXT PRIMARY KEY,
          phone TEXT,
          enabled BOOLEAN NOT NULL DEFAULT FALSE,
          consent_text TEXT,
          consented_at TIMESTAMPTZ,
          pending_phone TEXT,
          code_hash TEXT,
          code_expires_at TIMESTAMPTZ,
          code_attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sms_order_consents (
          order_id TEXT PRIMARY KEY,
          buyer_pubkey TEXT,
          phone TEXT NOT NULL,
          consent_text TEXT NOT NULL,
          source TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      ALTER TABLE sms_order_consents ADD COLUMN IF NOT EXISTS source TEXT;
      CREATE TABLE IF NOT EXISTS sms_user_consents (
          pubkey TEXT PRIMARY KEY,
          opted_in BOOLEAN NOT NULL DEFAULT FALSE,
          phone TEXT,
          consent_text TEXT,
          source TEXT,
          consented_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS sms_phone_consents (
          phone TEXT PRIMARY KEY,
          opted_in BOOLEAN NOT NULL DEFAULT FALSE,
          consent_text TEXT,
          source TEXT,
          consented_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS sms_consent_events (
          id SERIAL PRIMARY KEY,
          pubkey TEXT,
          phone TEXT,
          order_id TEXT,
          opted_in BOOLEAN NOT NULL,
          consent_text TEXT,
          source TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      ALTER TABLE sms_consent_events ADD COLUMN IF NOT EXISTS order_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_sms_consent_events_pubkey
        ON sms_consent_events(pubkey, created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_consent_events_order
        ON sms_consent_events(order_id);
      CREATE TABLE IF NOT EXISTS sms_buyer_opt_outs (
          phone TEXT PRIMARY KEY,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS sms_messages (
          id SERIAL PRIMARY KEY,
          dedupe_key TEXT NOT NULL UNIQUE,
          phone TEXT NOT NULL,
          kind TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'sending',
          twilio_sid TEXT,
          error_code INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_sms_messages_phone ON sms_messages(phone, created_at);
    `);

      // Origin of each captured contact: 'popup' (welcome-offer popup, gets a
      // discount code) vs 'subscription' (storefront subscription form, no code).
      // The `source` column was added to popup_email_captures after it shipped and
      // was only mirrored into db/schema.sql, never into this runtime path — so
      // the hosted databases (which bootstrap here, not from schema.sql) never got
      // it, and every popup/subscription capture 500'd with
      // 'column "source" ... does not exist', silently dropping the contact and
      // its welcome discount code. Backfill existing rows once when the column is
      // first added: rows with an empty discount_code were subscription signups,
      // everything else came from the popup. The column-existence guard keeps the
      // backfill a one-time operation. Mirrors the DO block in db/schema.sql.
      await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'popup_email_captures' AND column_name = 'source'
        ) THEN
          ALTER TABLE popup_email_captures ADD COLUMN source TEXT NOT NULL DEFAULT 'popup';
          UPDATE popup_email_captures
             SET source = 'subscription'
           WHERE COALESCE(discount_code, '') = '';
        END IF;
      END $$;
    `);

      await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'email_flows' AND column_name = 'from_name'
        ) THEN
          ALTER TABLE email_flows ADD COLUMN from_name TEXT;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'email_flows' AND column_name = 'reply_to'
        ) THEN
          ALTER TABLE email_flows ADD COLUMN reply_to TEXT;
        END IF;
      END $$;
    `);

      // Allow the 'one_time' flow type on databases created before it existed.
      // Drop any existing CHECK constraint on flow_type (regardless of its
      // auto-generated name) before adding the canonical one, so this works even
      // if the prior constraint was named differently.
      await client.query(`
      DO $$
      DECLARE
        c record;
      BEGIN
        FOR c IN
          SELECT con.conname
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          WHERE rel.relname = 'email_flows'
            AND con.contype = 'c'
            AND pg_get_constraintdef(con.oid) ILIKE '%flow_type%'
        LOOP
          EXECUTE format('ALTER TABLE email_flows DROP CONSTRAINT %I', c.conname);
        END LOOP;
        ALTER TABLE email_flows ADD CONSTRAINT email_flows_flow_type_check
          CHECK (flow_type IN ('welcome_series', 'abandoned_cart', 'post_purchase', 'winback', 'one_time'));
      END $$;
    `);

      await client.query(`
      CREATE TABLE IF NOT EXISTS inventory (
        id SERIAL PRIMARY KEY,
        product_id TEXT NOT NULL,
        seller_pubkey TEXT NOT NULL,
        variant_key TEXT NOT NULL DEFAULT '_default',
        quantity INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'system' CHECK (source IN ('system', 'seller_override', 'nostr_sync')),
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(product_id, variant_key)
      );
      CREATE INDEX IF NOT EXISTS idx_inventory_product_id ON inventory(product_id);
      CREATE INDEX IF NOT EXISTS idx_inventory_seller_pubkey ON inventory(seller_pubkey);

      CREATE TABLE IF NOT EXISTS inventory_log (
        id SERIAL PRIMARY KEY,
        product_id TEXT NOT NULL,
        variant_key TEXT NOT NULL DEFAULT '_default',
        change_amount INTEGER NOT NULL,
        reason TEXT NOT NULL,
        order_id TEXT,
        previous_quantity INTEGER NOT NULL,
        new_quantity INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_inventory_log_product_id ON inventory_log(product_id);
      CREATE INDEX IF NOT EXISTS idx_inventory_log_order_id ON inventory_log(order_id);

      -- Affiliate program tables (mirrors db/schema.sql).
      CREATE TABLE IF NOT EXISTS affiliates (
        id SERIAL PRIMARY KEY,
        seller_pubkey TEXT NOT NULL,
        name TEXT NOT NULL,
        email TEXT,
        affiliate_pubkey TEXT,
        invite_token TEXT NOT NULL UNIQUE,
        invite_claimed_at TIMESTAMP,
        lightning_address TEXT,
        stripe_account_id TEXT,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_affiliates_seller_pubkey ON affiliates(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_affiliates_invite_token ON affiliates(invite_token);
      CREATE INDEX IF NOT EXISTS idx_affiliates_affiliate_pubkey ON affiliates(affiliate_pubkey);

      CREATE TABLE IF NOT EXISTS affiliate_codes (
        id SERIAL PRIMARY KEY,
        affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
        seller_pubkey TEXT NOT NULL,
        code TEXT NOT NULL,
        rebate_type TEXT NOT NULL CHECK (rebate_type IN ('percent', 'fixed')),
        rebate_value NUMERIC(12,2) NOT NULL CHECK (rebate_value >= 0),
        buyer_discount_type TEXT NOT NULL DEFAULT 'percent' CHECK (buyer_discount_type IN ('percent', 'fixed')),
        buyer_discount_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (buyer_discount_value >= 0),
        currency TEXT,
        payout_schedule TEXT NOT NULL DEFAULT 'every_sale' CHECK (payout_schedule IN ('every_sale', 'daily', 'weekly', 'monthly')),
        expiration BIGINT,
        max_uses INTEGER,
        times_used INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(seller_pubkey, code)
      );
      CREATE INDEX IF NOT EXISTS idx_affiliate_codes_seller_pubkey ON affiliate_codes(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_affiliate_codes_affiliate_id ON affiliate_codes(affiliate_id);
      CREATE INDEX IF NOT EXISTS idx_affiliate_codes_code ON affiliate_codes(code);

      CREATE TABLE IF NOT EXISTS affiliate_referrals (
        id SERIAL PRIMARY KEY,
        affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
        code_id INTEGER NOT NULL REFERENCES affiliate_codes(id) ON DELETE CASCADE,
        seller_pubkey TEXT NOT NULL,
        order_id TEXT NOT NULL,
        payment_rail TEXT NOT NULL CHECK (payment_rail IN ('stripe', 'bitcoin')),
        gross_subtotal_smallest NUMERIC(20,0) NOT NULL,
        buyer_discount_smallest NUMERIC(20,0) NOT NULL DEFAULT 0,
        rebate_smallest NUMERIC(20,0) NOT NULL DEFAULT 0,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'payable', 'paid', 'cancelled')),
        payout_id INTEGER,
        realtime_transfer_ref TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(order_id, code_id)
      );
      CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_affiliate_id ON affiliate_referrals(affiliate_id);
      CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_seller_pubkey ON affiliate_referrals(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_status ON affiliate_referrals(status);
      CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_order_id ON affiliate_referrals(order_id);

      CREATE TABLE IF NOT EXISTS affiliate_payouts (
        id SERIAL PRIMARY KEY,
        affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
        seller_pubkey TEXT NOT NULL,
        method TEXT NOT NULL CHECK (method IN ('stripe', 'lightning', 'manual')),
        amount_smallest NUMERIC(20,0) NOT NULL,
        currency TEXT NOT NULL,
        external_ref TEXT,
        note TEXT,
        status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'failed')),
        paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_affiliate_id ON affiliate_payouts(affiliate_id);
      CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_seller_pubkey ON affiliate_payouts(seller_pubkey);
    `);

      // -----------------------------------------------------------------
      // Idempotent affiliate-program migrations. This block mirrors the
      // DO $aff_migrate$ block in db/schema.sql so that environments which
      // bootstrap from this code path (rather than running schema.sql
      // directly) stay in sync.  Safe to re-run.
      // -----------------------------------------------------------------
      await client.query(`
      DO $aff_migrate_inline$
      BEGIN
        EXECUTE 'UPDATE affiliate_codes SET payout_schedule = ''monthly'' WHERE payout_schedule IN (''every_sale'', ''daily'')';
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_codes_payout_schedule_check'
        ) THEN
          ALTER TABLE affiliate_codes DROP CONSTRAINT affiliate_codes_payout_schedule_check;
        END IF;
        ALTER TABLE affiliate_codes
          ADD CONSTRAINT affiliate_codes_payout_schedule_check
          CHECK (payout_schedule IN ('weekly', 'biweekly', 'monthly'));
        ALTER TABLE affiliate_codes ALTER COLUMN payout_schedule SET DEFAULT 'monthly';

        ALTER TABLE affiliate_referrals
          ADD COLUMN IF NOT EXISTS refunded_smallest NUMERIC(20,0) NOT NULL DEFAULT 0;
        ALTER TABLE affiliate_referrals
          ADD COLUMN IF NOT EXISTS refund_event_ref TEXT;
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_referrals_status_check'
        ) THEN
          ALTER TABLE affiliate_referrals DROP CONSTRAINT affiliate_referrals_status_check;
        END IF;
        ALTER TABLE affiliate_referrals
          ADD CONSTRAINT affiliate_referrals_status_check
          CHECK (status IN ('pending', 'payable', 'paid', 'cancelled', 'refunded'));

        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS payouts_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS payout_failure_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS last_payout_failure_at TIMESTAMP;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS last_payout_failure_reason TEXT;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS email_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE affiliates
          ADD COLUMN IF NOT EXISTS stripe_onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE;

        CREATE UNIQUE INDEX IF NOT EXISTS uniq_affiliate_codes_seller_upper_code
          ON affiliate_codes (seller_pubkey, UPPER(code));

        CREATE TABLE IF NOT EXISTS affiliate_clicks (
            id BIGSERIAL PRIMARY KEY,
            seller_pubkey TEXT NOT NULL,
            code TEXT NOT NULL,
            landing_path TEXT,
            referer_host TEXT,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_seller_code
          ON affiliate_clicks(seller_pubkey, code);
        CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_created_at
          ON affiliate_clicks(created_at);
      END
      $aff_migrate_inline$;

      DO $sub_migrate_inline$
      BEGIN
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS connected_account_id TEXT;
        -- Multi-line subscriptions: one Stripe subscription may now back
        -- several rows (one per recurring cart item), so the legacy
        -- single-column UNIQUE is replaced by the composite unique index
        -- created outside this block.
        ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_stripe_subscription_id_key;
        ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
        ALTER TABLE subscriptions
          ADD CONSTRAINT subscriptions_status_check
          CHECK (status IN ('pending', 'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'));
      END
      $sub_migrate_inline$;
    `);

      // -----------------------------------------------------------------
      // Pro membership tier. Effective status is resolved in code from the
      // forward-looking lapse timeline stored here. Mirrors db/schema.sql.
      // -----------------------------------------------------------------
      await client.query(`
      CREATE TABLE IF NOT EXISTS pro_memberships (
          id SERIAL PRIMARY KEY,
          pubkey TEXT NOT NULL UNIQUE,
          billing_method TEXT CHECK (billing_method IN ('stripe', 'manual', 'apple')),
          term TEXT CHECK (term IN ('monthly', 'yearly')),
          status TEXT NOT NULL DEFAULT 'free',
          stripe_customer_id TEXT,
          stripe_subscription_id TEXT,
          trial_end TIMESTAMP,
          current_period_end TIMESTAMP,
          grace_until TIMESTAMP,
          readonly_until TIMESTAMP,
          cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
          trial_reminder_sent_at TIMESTAMP,
          due_reminder_sent_at TIMESTAMP,
          readonly_notice_sent_at TIMESTAMP,
          hidden_notice_sent_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE pro_memberships
        ADD COLUMN IF NOT EXISTS lifetime BOOLEAN NOT NULL DEFAULT FALSE;

      -- Apple in-app purchases (iOS app) are a third billing rail.
      ALTER TABLE pro_memberships
        DROP CONSTRAINT IF EXISTS pro_memberships_billing_method_check;
      ALTER TABLE pro_memberships
        ADD CONSTRAINT pro_memberships_billing_method_check
        CHECK (billing_method IN ('stripe', 'manual', 'apple'));

      CREATE INDEX IF NOT EXISTS idx_pro_memberships_pubkey ON pro_memberships(pubkey);
      CREATE INDEX IF NOT EXISTS idx_pro_memberships_stripe_subscription_id ON pro_memberships(stripe_subscription_id);
      CREATE INDEX IF NOT EXISTS idx_pro_memberships_stripe_customer_id ON pro_memberships(stripe_customer_id);

      CREATE TABLE IF NOT EXISTS pro_manual_invoices (
          id SERIAL PRIMARY KEY,
          invoice_id TEXT NOT NULL UNIQUE,
          pubkey TEXT NOT NULL,
          term TEXT NOT NULL CHECK (term IN ('monthly', 'yearly')),
          method TEXT NOT NULL CHECK (method IN ('bitcoin', 'fiat')),
          amount_usd_cents INTEGER NOT NULL,
          amount_sats INTEGER,
          bolt11 TEXT,
          verify_url TEXT,
          payment_hash TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'canceled')),
          due_at TIMESTAMP NOT NULL,
          paid_at TIMESTAMP,
          membership_applied_at TIMESTAMP,
          coverage_start TIMESTAMP,
          coverage_end TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE pro_manual_invoices
        ADD COLUMN IF NOT EXISTS membership_applied_at TIMESTAMP;

      ALTER TABLE pro_manual_invoices
        ADD COLUMN IF NOT EXISTS coverage_start TIMESTAMP;

      ALTER TABLE pro_manual_invoices
        ADD COLUMN IF NOT EXISTS coverage_end TIMESTAMP;

      ALTER TABLE pro_manual_invoices
        ADD COLUMN IF NOT EXISTS lifetime BOOLEAN NOT NULL DEFAULT FALSE;

      -- Lifetime invoices carry a NULL term, so the original NOT NULL must go.
      ALTER TABLE pro_manual_invoices
        ALTER COLUMN term DROP NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_pro_manual_invoices_pubkey ON pro_manual_invoices(pubkey);
      CREATE INDEX IF NOT EXISTS idx_pro_manual_invoices_status ON pro_manual_invoices(status);
      CREATE INDEX IF NOT EXISTS idx_pro_manual_invoices_invoice_id ON pro_manual_invoices(invoice_id);

      CREATE TABLE IF NOT EXISTS pro_settings (
          key TEXT PRIMARY KEY,
          value TEXT,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

      // Cashu escrow: verified buyer commitments + durable release/refund
      // outbox. Keep in sync with db/schema.sql (self-host bootstrap).
      await client.query(`
      CREATE TABLE IF NOT EXISTS cashu_escrow_registrations (
        escrow_id TEXT PRIMARY KEY,
        buyer_pubkey TEXT NOT NULL,
        seller_pubkey TEXT NOT NULL,
        order_id TEXT NOT NULL,
        amount_sats BIGINT NOT NULL CHECK (amount_sats > 0),
        mint_url TEXT NOT NULL,
        arbiter_pubkey TEXT,
        expires_at TIMESTAMP NOT NULL,
        commitment_event JSONB NOT NULL,
        status TEXT NOT NULL DEFAULT 'locked'
          CHECK (status IN ('locked', 'released', 'refunded')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_cashu_escrow_registrations_seller
        ON cashu_escrow_registrations(seller_pubkey);
      CREATE INDEX IF NOT EXISTS idx_cashu_escrow_registrations_buyer
        ON cashu_escrow_registrations(buyer_pubkey);
      CREATE INDEX IF NOT EXISTS idx_cashu_escrow_registrations_expiry
        ON cashu_escrow_registrations(status, expires_at);

      -- One payout action per escrow: outbox_id IS the escrow id, and the
      -- UNIQUE keeps that true even for writers bypassing the service layer.
      CREATE TABLE IF NOT EXISTS cashu_escrow_outbox (
        outbox_id TEXT PRIMARY KEY,
        escrow_id TEXT NOT NULL UNIQUE
          REFERENCES cashu_escrow_registrations(escrow_id),
        action TEXT NOT NULL CHECK (action IN ('release', 'refund')),
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'processing', 'done')),
        attempts INTEGER NOT NULL DEFAULT 0,
        claim_token TEXT,
        claimed_at TIMESTAMP,
        last_error TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_cashu_escrow_outbox_pending
        ON cashu_escrow_outbox(status, created_at);

      -- Payout worker (task: escrow payouts). payout_payload carries the
      -- payee-signed P2PK proofs the worker swaps at the mint;
      -- payout_outputs records the payee-locked output proofs at finalize
      -- so a crash can never silently burn them.
      ALTER TABLE cashu_escrow_outbox ADD COLUMN IF NOT EXISTS payout_payload JSONB;
      ALTER TABLE cashu_escrow_outbox ADD COLUMN IF NOT EXISTS payout_outputs JSONB;
      -- Payee-locked swap outputs persisted before the mint call (crash
      -- recovery via NUT-09 restore).
      ALTER TABLE cashu_escrow_outbox ADD COLUMN IF NOT EXISTS prepared_outputs JSONB;
    `);

      await ensureAuthedSellersTable(client);

      // Tables that also self-create lazily in their own modules. They are
      // registered here too so a quiet dev database still contains every table
      // prod has — otherwise the publish schema-diff reads a prod-only table as
      // "removed" and forces a destructive rename/drop choice. The module's DDL
      // stays the source of truth; IF NOT EXISTS makes coexistence safe, and the
      // lazy ensure* functions keep their data migrations (they no-op on the DDL).
      const ucpStatusList = CHECKOUT_STATUSES.map((s) => `'${s}'`).join(",");
      await client.query(`
      -- Stripe webhook event dedup claims (utils/stripe/processed-events.ts)
      CREATE TABLE IF NOT EXISTS stripe_processed_events (
        event_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        processed_at BIGINT NOT NULL,
        status TEXT NOT NULL DEFAULT 'processing',
        claimed_at BIGINT
      );
      ALTER TABLE stripe_processed_events
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'processing';
      ALTER TABLE stripe_processed_events
        ADD COLUMN IF NOT EXISTS claimed_at BIGINT;
      CREATE INDEX IF NOT EXISTS idx_stripe_processed_events_processed_at
        ON stripe_processed_events(processed_at);

      -- Stripe payment-intent lifecycle (utils/stripe/pending-payments.ts)
      CREATE TABLE IF NOT EXISTS stripe_pending_payments (
        intent_ref TEXT PRIMARY KEY,
        payment_intent_id TEXT,
        amount BIGINT NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        last_error_message TEXT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_stripe_pending_payments_status
        ON stripe_pending_payments(status);
      CREATE INDEX IF NOT EXISTS idx_stripe_pending_payments_payment_intent_id
        ON stripe_pending_payments(payment_intent_id);

      -- Multi-seller payout claims (utils/stripe/payout-claims.ts). The
      -- partial unique index makes transfer adoption globally one-to-one:
      -- a transfer id can be recorded on exactly one claim.
      CREATE TABLE IF NOT EXISTS stripe_payout_claims (
        payment_intent_id TEXT NOT NULL,
        seller_pubkey TEXT NOT NULL,
        transfer_id TEXT,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (payment_intent_id, seller_pubkey)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS stripe_payout_claims_transfer_id_key
        ON stripe_payout_claims(transfer_id) WHERE transfer_id IS NOT NULL;

      -- UCP checkout sessions (utils/ucp/checkout-store.ts)
      CREATE TABLE IF NOT EXISTS ucp_checkout_sessions (
        id TEXT PRIMARY KEY,
        api_key_id INTEGER REFERENCES mcp_api_keys(id),
        buyer_pubkey TEXT NOT NULL,
        seller_pubkey TEXT NOT NULL,
        product_id TEXT NOT NULL,
        mcp_order_id TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'incomplete' CHECK (status IN (${ucpStatusList})),
        payment_method TEXT NOT NULL,
        amount_total NUMERIC(12,2) NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'usd',
        request JSONB,
        quote JSONB,
        payment JSONB,
        messages JSONB NOT NULL DEFAULT '[]'::jsonb,
        error TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_ucp_checkout_sessions_buyer ON ucp_checkout_sessions(buyer_pubkey);
      CREATE INDEX IF NOT EXISTS idx_ucp_checkout_sessions_order ON ucp_checkout_sessions(mcp_order_id);
      CREATE INDEX IF NOT EXISTS idx_ucp_checkout_sessions_status ON ucp_checkout_sessions(status);

      -- OAuth handoffs are also initialized lazily by oauth-handoff.ts.
      CREATE TABLE IF NOT EXISTS oauth_login_handoffs (
        token_hash TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS oauth_login_handoffs_expiry
        ON oauth_login_handoffs(expires_at);
    `);

      // Mobile notification DDL runs inside the shared advisory-locked
      // transaction — never outside it (see withSchemaDdlLock contract).
      await ensureMobileNotificationSchema(client);
      await ensurePrivacySchema(client);
      await client.query(`
        CREATE TABLE IF NOT EXISTS seller_calendars (
          seller text PRIMARY KEY, state jsonb NOT NULL DEFAULT '{}', due bigint
        );
        CREATE INDEX IF NOT EXISTS calendars_due ON seller_calendars(due);
        CREATE TABLE IF NOT EXISTS booking_codes (
          id text PRIMARY KEY, digest text NOT NULL, expires bigint NOT NULL
        )
      `);
      // Durable public-content decisions, keyed by the digest of exactly the
      // assessed payload, so public reads stop re-running the AI classifier.
      await client.query(`
        CREATE TABLE IF NOT EXISTS content_moderation_decisions (
          key TEXT PRIMARY KEY,
          policy_version TEXT NOT NULL,
          allowed BOOLEAN NOT NULL,
          recheck_at TIMESTAMPTZ NOT NULL,
          decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
      // Regulation corpus tables (rule engine + chat) share the same locked
      // transaction.
      await ensureRegulationsSchema(client);
      await ensureFarmMapSchema(client);
      await client.query(
        `INSERT INTO schema_bootstrap (id, version, applied_at)
         VALUES (1, $1, NOW())
         ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, applied_at = NOW()`,
        [schemaVersion]
      );
    });

    // Optional pgvector support runs AFTER the schema transaction commits,
    // on a fresh pooled connection: a missing extension must never abort the
    // DDL batch above (its failure would turn COMMIT into a silent rollback).
    await ensureRegulationsVectorSupport(client);

    // One-time data migration for rows cached before name_slug existed. Runs
    // after the DDL commit so it never holds the profile_events exclusive
    // lock across a table scan. Slug reads await this whole init, so they can
    // only observe a fully backfilled table.
    await backfillProfileNameSlugs(client);
    await backfillProductListingKeys(client);

    // Publish the initialized state only after the schema transaction has
    // COMMITTED (withSchemaDdlLock resolves post-commit). Setting it inside
    // the callback would let a commit failure strand us "initialized" with
    // the schema rolled back, and let concurrent callers observe committed
    // state before it exists.
    tablesInitialized = true;
    if (!schemaMigrateInProgress) {
      void import("../sms/sms-service")
        .then((sms) => sms.pruneSmsConsentRecordsThrottled())
        .catch(() => {});
    }
  } catch (error) {
    console.error("Failed to initialize tables:", error);
    throw error;
  } finally {
    if (ownsClient && client) {
      client.release();
    }
  }
}

// One-time, bounded backfill of profile_events.name_slug for rows cached
// before the column existed (new writes are maintained by the
// profile_events_sync_name_slug trigger). Completion is recorded in
// pro_settings so later restarts skip the scan entirely — rows whose name
// legitimately produces no slug stay NULL forever and must not be re-scanned
// on every boot.
const PROFILE_NAME_SLUG_BACKFILL_MARKER = "profile_name_slug_backfill_v1";
const PROFILE_NAME_SLUG_BACKFILL_BATCH_SIZE = 500;

async function backfillProfileNameSlugs(
  existingClient?: PoolClient
): Promise<void> {
  const dbPool = getDbPool();
  const client = existingClient ?? (await dbPool.connect());
  const ownsClient = !existingClient;
  try {
    const marker = await client.query(
      `SELECT value FROM pro_settings WHERE key = $1`,
      [PROFILE_NAME_SLUG_BACKFILL_MARKER]
    );
    if (marker.rows.length > 0) {
      return;
    }

    // Walk the table in id order, one bounded batch per statement. The cursor
    // advances past every selected row — including rows whose slug computes
    // to NULL — so each row is visited exactly once.
    let cursor = "";
    for (;;) {
      const candidates = await client.query(
        `SELECT id FROM profile_events
         WHERE kind = 0 AND name_slug IS NULL AND id > $1
         ORDER BY id
         LIMIT $2`,
        [cursor, PROFILE_NAME_SLUG_BACKFILL_BATCH_SIZE]
      );
      if (candidates.rows.length === 0) {
        break;
      }
      const ids: string[] = candidates.rows.map((row: any) => row.id);
      await client.query(
        `UPDATE profile_events
         SET name_slug = profile_name_slug_from_content(content)
         WHERE id = ANY($1::text[])`,
        [ids]
      );
      cursor = ids[ids.length - 1]!;
    }

    await client.query(
      `INSERT INTO pro_settings (key, value)
       VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
      [PROFILE_NAME_SLUG_BACKFILL_MARKER, new Date().toISOString()]
    );
  } finally {
    if (ownsClient) client.release();
  }
}

const PRODUCT_LISTING_KEYS_BACKFILL_MARKER = "product_listing_keys_backfill_v1";
const PRODUCT_LISTING_KEYS_BACKFILL_BATCH_SIZE = 500;

async function backfillProductListingKeys(
  existingClient?: PoolClient
): Promise<void> {
  const dbPool = getDbPool();
  const client = existingClient ?? (await dbPool.connect());
  const ownsClient = !existingClient;
  try {
    const marker = await client.query(
      `SELECT value FROM pro_settings WHERE key = $1`,
      [PRODUCT_LISTING_KEYS_BACKFILL_MARKER]
    );
    if (marker.rows.length > 0) {
      return;
    }

    let cursor = "";
    for (;;) {
      const candidates = await client.query(
        `SELECT id FROM product_events
         WHERE d_tag IS NULL AND id > $1
         ORDER BY id
         LIMIT $2`,
        [cursor, PRODUCT_LISTING_KEYS_BACKFILL_BATCH_SIZE]
      );
      if (candidates.rows.length === 0) {
        break;
      }
      const ids: string[] = candidates.rows.map((row: any) => row.id);
      await client.query(
        `UPDATE product_events
         SET d_tag = product_events_d_tag_from_tags(tags, id),
             title_slug = product_events_title_slug_from_tags(tags)
         WHERE id = ANY($1::text[])`,
        [ids]
      );
      cursor = ids[ids.length - 1]!;
    }

    await client.query(
      `INSERT INTO pro_settings (key, value)
       VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
      [PRODUCT_LISTING_KEYS_BACKFILL_MARKER, new Date().toISOString()]
    );
  } finally {
    if (ownsClient) client.release();
  }
}

// Map event kinds to table names
export function getTableForKind(kind: number): string | null {
  // Products
  if (kind === 30402) return "product_events";

  // Long-form / blog posts (NIP-23)
  if (kind === 30023) return "long_form_events";

  // Reviews
  if (kind === 31555) return "review_events";

  // Reports (NIP-56)
  if (kind === 1984) return "report_events";

  // Comments/replies (NIP-22) — for kind 1111 without community context
  if (kind === 1111) return "comment_events";

  // Messages
  if (kind === 1059) return "message_events";

  // Profiles
  if (kind === 0 || kind === 30019) return "profile_events";

  // Wallet
  if ([7375, 7376, 17375, 37375].includes(kind)) return "wallet_events";

  // Community
  if ([34550, 4550].includes(kind)) return "community_events";

  // Config
  if ([10002, 10063, 30405].includes(kind)) return "config_events";

  return null;
}

function getTableForEvent(event: NostrEvent): string | null {
  if (event.kind === 1111) {
    const hasCommunityRef = event.tags.some(
      (t) =>
        (t[0] === "a" && t[1]?.startsWith("34550:")) ||
        (t[0] === "A" && t[1]?.startsWith("34550:")) ||
        (t[0] === "K" && t[1] === "34550")
    );
    if (hasCommunityRef) return "community_events";
    return "comment_events";
  }
  return getTableForKind(event.kind);
}

// Helper function to check if event kind should only keep latest per pubkey
export function shouldKeepOnlyLatest(kind: number): boolean {
  // Wallet config (17375), wallet state (37375), relay list (10002), blossom servers (10063)
  // User profile (0), shop profile (30019), community definition (34550)
  return [17375, 37375, 10002, 10063, 0, 30019, 34550].includes(kind);
}

// Helper function to check if event is a review (needs special handling per product)
export function isReviewEvent(kind: number): boolean {
  return kind === 31555;
}

export function buildReviewDTagFilter(dTag: string): string {
  return JSON.stringify([["d", dTag]]);
}

// Cache a single event to the database
export async function cacheEvent(event: NostrEvent): Promise<void> {
  await assertPublicEventAllowed(event);
  const table = getTableForEvent(event);
  if (!table) {
    console.warn(`No table mapping for event kind ${event.kind}`);
    return;
  }

  await ensureTablesInitialized();
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query("BEGIN");
    if (!(await filterSuppressedCacheEvents(client, [event])).length) {
      await client.query("COMMIT");
      return;
    }
    // For events that should only keep the latest version per pubkey
    if (shouldKeepOnlyLatest(event.kind)) {
      // Delete older events from the same pubkey with the same kind
      const deleteQuery = {
        text: `DELETE FROM ${table} WHERE pubkey = $1 AND kind = $2`,
        values: [event.pubkey, event.kind] as any[],
      };
      await client.query(deleteQuery);

      // Insert the new event
      const insertQuery = {
        text: `INSERT INTO ${table} (id, pubkey, created_at, kind, tags, content, sig)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        values: [
          event.id,
          event.pubkey,
          event.created_at,
          event.kind,
          JSON.stringify(event.tags),
          event.content,
          event.sig,
        ] as any[],
      };
      await client.query(insertQuery);
    } else if (isReviewEvent(event.kind)) {
      // For reviews, keep only the latest per pubkey per product

      // Extract the product identifier from the 'd' tag (format: "30402:merchant_pubkey:product_d_tag")
      const dTag = event.tags.find((tag) => tag[0] === "d")?.[1];

      if (dTag) {
        // Delete older reviews from the same pubkey for the same product
        const deleteQuery = {
          text: `DELETE FROM ${table} WHERE pubkey = $1 AND kind = $2 AND tags @> $3::jsonb`,
          values: [
            event.pubkey,
            event.kind,
            buildReviewDTagFilter(dTag),
          ] as any[],
        };
        await client.query(deleteQuery);
      }

      // Insert the new review
      const insertQuery = {
        text: `INSERT INTO ${table} (id, pubkey, created_at, kind, tags, content, sig)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        values: [
          event.id,
          event.pubkey,
          event.created_at,
          event.kind,
          JSON.stringify(event.tags),
          event.content,
          event.sig,
        ] as any[],
      };
      await client.query(insertQuery);
    } else {
      // For other events, use the normal upsert behavior
      const query = {
        text: `INSERT INTO ${table} (id, pubkey, created_at, kind, tags, content, sig)
               VALUES ($1, $2, $3, $4, $5, $6, $7)
               ON CONFLICT (id) DO UPDATE SET
                 pubkey = EXCLUDED.pubkey,
                 created_at = EXCLUDED.created_at,
                 tags = EXCLUDED.tags,
                 content = EXCLUDED.content,
                 sig = EXCLUDED.sig,
                 cached_at = CURRENT_TIMESTAMP`,
        values: [
          event.id,
          event.pubkey,
          event.created_at,
          event.kind,
          JSON.stringify(event.tags),
          event.content,
          event.sig,
        ] as any[],
      };
      await client.query(query);
    }
    if (event.kind === 30402) {
      // Share the transaction/owner lock: a deleted or suppressed event must
      // never initialize stock, and deletion cannot run between these writes.
      const { initializeProductEventStock } =
        await import("./inventory-service");
      const quantities = new Map<string, number>();
      for (const tag of event.tags) {
        if (tag[0] === "quantity" && tag[1]?.trim())
          quantities.set("_default", Number(tag[1]));
        if (tag[0] === "size" && tag[1] && tag[2]?.trim())
          quantities.set(`size:${tag[1]}`, Number(tag[2]));
      }
      await initializeProductEventStock(
        event.id,
        event.pubkey,
        quantities,
        client
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to rollback transaction:", rollbackError);
      }
    }
    console.error("Failed to cache event %s:", event.id, error);
    if (event.kind === 30402) throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Cache multiple events in a batch with retry logic for deadlocks
export async function cacheEvents(events: NostrEvent[]): Promise<void> {
  if (events.length === 0) return;
  // Reject the whole batch before any writes; a denied edit cannot delete the
  // previous safe version or partially replace a profile.
  for (const event of events) await assertPublicEventAllowed(event);

  // Queue the operation to prevent overwhelming the pool
  return new Promise((resolve, reject) => {
    cacheQueue = cacheQueue
      .then(async () => {
        const maxRetries = 3;
        let attempt = 0;

        while (attempt < maxRetries) {
          try {
            await cacheEventsTransaction(events);
            resolve();
            return;
          } catch (error: any) {
            const isDeadlock = error?.code === "40P01";
            const isConnectionError =
              error?.message?.includes("Connection terminated") ||
              error?.message?.includes("Connection timeout");

            if ((isDeadlock || isConnectionError) && attempt < maxRetries - 1) {
              attempt++;
              const delay = 100 * Math.pow(2, attempt);
              await new Promise((res) => setTimeout(res, delay));
            } else {
              reject(error);
              return;
            }
          }
        }
      })
      .catch(reject);
  });
}

// Max rows per single multi-row statement; keeps parameter counts well under
// Postgres' 65535-parameter limit while a route-sized batch stays O(1) round trips
const CACHE_EVENTS_ROWS_PER_STATEMENT = 500;

function buildMultiRowValuesClause(
  rowWidth: number,
  rowCount: number,
  paramStartIndex = 1
): string {
  const rows: string[] = [];
  for (let r = 0; r < rowCount; r++) {
    const placeholders: string[] = [];
    for (let c = 0; c < rowWidth; c++) {
      placeholders.push(`$${paramStartIndex + r * rowWidth + c}`);
    }
    rows.push(`(${placeholders.join(", ")})`);
  }
  return rows.join(", ");
}

// One set-based upsert for a whole batch of events targeting the same table
async function upsertEventRows(
  client: { query: (query: { text: string; values: any[] }) => Promise<any> },
  table: string,
  events: NostrEvent[]
): Promise<void> {
  for (let i = 0; i < events.length; i += CACHE_EVENTS_ROWS_PER_STATEMENT) {
    const batch = events.slice(i, i + CACHE_EVENTS_ROWS_PER_STATEMENT);
    const valuesClause = buildMultiRowValuesClause(7, batch.length);
    const values: any[] = [];
    for (const event of batch) {
      values.push(
        event.id,
        event.pubkey,
        event.created_at,
        event.kind,
        JSON.stringify(event.tags),
        event.content,
        event.sig
      );
    }
    await client.query({
      text: `INSERT INTO ${table} (id, pubkey, created_at, kind, tags, content, sig)
             VALUES ${valuesClause}
             ON CONFLICT (id) DO UPDATE SET
               pubkey = EXCLUDED.pubkey,
               created_at = EXCLUDED.created_at,
               tags = EXCLUDED.tags,
               content = EXCLUDED.content,
               sig = EXCLUDED.sig,
               cached_at = CURRENT_TIMESTAMP`,
      values,
    });
  }
}

// Internal function to perform the actual transaction
async function cacheEventsTransaction(events: NostrEvent[]): Promise<void> {
  await ensureTablesInitialized();
  const eventsByTable = new Map<string, NostrEvent[]>();

  // Group events by table
  for (const event of events) {
    const table = getTableForEvent(event);
    if (table) {
      if (!eventsByTable.has(table)) {
        eventsByTable.set(table, []);
      }
      eventsByTable.get(table)!.push(event);
    }
  }

  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query("BEGIN");
    const permittedIds = new Set(
      (await filterSuppressedCacheEvents(client, events)).map(
        (event) => event.id
      )
    );

    for (const [table, candidates] of eventsByTable.entries()) {
      const tableEvents = candidates.filter((event) =>
        permittedIds.has(event.id)
      );
      if (!tableEvents.length) continue;
      // Group events by type
      const latestOnlyEvents = tableEvents.filter((e) =>
        shouldKeepOnlyLatest(e.kind)
      );
      const reviewEvents = tableEvents.filter((e) => isReviewEvent(e.kind));
      const regularEvents = tableEvents.filter(
        (e) => !shouldKeepOnlyLatest(e.kind) && !isReviewEvent(e.kind)
      );

      // Handle latest-only events (per pubkey) - batch by pubkey+kind to reduce queries
      const latestByPubkeyKind = new Map<string, NostrEvent>();
      for (const event of latestOnlyEvents) {
        const key = `${event.pubkey}:${event.kind}`;
        const existing = latestByPubkeyKind.get(key);
        if (!existing || event.created_at > existing.created_at) {
          latestByPubkeyKind.set(key, event);
        }
      }
      const dedupedLatestOnly = [...latestByPubkeyKind.values()];

      if (dedupedLatestOnly.length > 0) {
        // First, set-based delete of superseded rows for every pubkey+kind in the batch
        for (
          let i = 0;
          i < dedupedLatestOnly.length;
          i += CACHE_EVENTS_ROWS_PER_STATEMENT
        ) {
          const batch = dedupedLatestOnly.slice(
            i,
            i + CACHE_EVENTS_ROWS_PER_STATEMENT
          );
          const valuesClause = buildMultiRowValuesClause(3, batch.length);
          const values: any[] = [];
          for (const event of batch) {
            values.push(event.pubkey, event.kind, event.id);
          }
          await client.query({
            text: `DELETE FROM ${table} t
                   USING (VALUES ${valuesClause}) AS v(pubkey, kind, id)
                   WHERE t.pubkey = v.pubkey::text
                     AND t.kind = v.kind::integer
                     AND t.id != v.id::text`,
            values,
          });
        }

        // Then one multi-row upsert
        await upsertEventRows(client, table, dedupedLatestOnly);
      }

      // Handle review events (latest per pubkey per product) - batch by pubkey+dtag
      const latestReviewByPubkeyDtag = new Map<
        string,
        { event: NostrEvent; dTag: string }
      >();
      for (const event of reviewEvents) {
        const dTag = event.tags.find((tag) => tag[0] === "d")?.[1];
        if (dTag) {
          const key = `${event.pubkey}:${dTag}`;
          const existing = latestReviewByPubkeyDtag.get(key);
          if (!existing || event.created_at > existing.event.created_at) {
            latestReviewByPubkeyDtag.set(key, { event, dTag });
          }
        }
      }
      const dedupedReviews = [...latestReviewByPubkeyDtag.values()];

      if (dedupedReviews.length > 0) {
        // First, set-based delete of superseded rows for every pubkey+d-tag in the batch
        for (
          let i = 0;
          i < dedupedReviews.length;
          i += CACHE_EVENTS_ROWS_PER_STATEMENT
        ) {
          const batch = dedupedReviews.slice(
            i,
            i + CACHE_EVENTS_ROWS_PER_STATEMENT
          );
          const valuesClause = buildMultiRowValuesClause(4, batch.length);
          const values: any[] = [];
          for (const { event, dTag } of batch) {
            values.push(
              event.pubkey,
              event.kind,
              buildReviewDTagFilter(dTag),
              event.id
            );
          }
          await client.query({
            text: `DELETE FROM ${table} t
                   USING (VALUES ${valuesClause}) AS v(pubkey, kind, dfilter, id)
                   WHERE t.pubkey = v.pubkey::text
                     AND t.kind = v.kind::integer
                     AND t.tags @> v.dfilter::jsonb
                     AND t.id != v.id::text`,
            values,
          });
        }

        // Then one multi-row upsert
        await upsertEventRows(
          client,
          table,
          dedupedReviews.map(({ event }) => event)
        );
      }

      // Handle regular events with one multi-row upsert. Dedup by id first:
      // a multi-row INSERT ... ON CONFLICT cannot touch the same row twice
      // in one statement.
      const regularById = new Map<string, NostrEvent>();
      for (const event of regularEvents) {
        const existing = regularById.get(event.id);
        if (!existing || event.created_at > existing.created_at) {
          regularById.set(event.id, event);
        }
      }
      await upsertEventRows(client, table, [...regularById.values()]);
    }

    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to rollback transaction:", rollbackError);
      }
    }
    console.error("Failed to cache events batch:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Fetch events from cache by kind and optional filters
export async function fetchCachedEvents(
  kind: number,
  filters?: {
    pubkey?: string;
    limit?: number;
    offset?: number;
    since?: number;
    until?: number;
  }
): Promise<NostrEvent[]> {
  await ensureTablesInitialized();
  const table = getTableForKind(kind);
  if (!table) return [];

  try {
    let query = `SELECT id, pubkey, created_at, kind, tags, content, sig FROM ${table} WHERE kind = $1`;
    const params: any[] = [kind];
    let paramIndex = 2;

    if (filters?.pubkey) {
      query += ` AND pubkey = $${paramIndex++}`;
      params.push(filters.pubkey);
    }

    if (filters?.since) {
      query += ` AND created_at >= $${paramIndex++}`;
      params.push(filters.since);
    }

    if (filters?.until) {
      query += ` AND created_at <= $${paramIndex++}`;
      params.push(filters.until);
    }

    query += " ORDER BY created_at DESC";

    if (filters?.limit) {
      query += ` LIMIT $${paramIndex++}`;
      params.push(filters.limit);
    }

    if (filters?.offset) {
      query += ` OFFSET $${paramIndex++}`;
      params.push(filters.offset);
    }

    const rows = await withDbClient(async (client) => {
      const result = await client.query(query, params);
      return result.rows;
    });

    // Whole-kind lists (all communities, all reviews) use the list deadline;
    // a single author's events wait for the answer.
    return (
      await filterAllowedPublicEvents(rows, {
        deadlineMs: filters?.pubkey ? undefined : MARKETPLACE_LIST_DEADLINE_MS,
      })
    ).map((row) => eventFromRow(row));
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch cached events:", error);
    return [];
  }
}

// Delete cached event by ID
export async function deleteCachedEvent(
  eventId: string,
  kind: number
): Promise<void> {
  const table = getTableForKind(kind);
  if (!table) return;

  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(`DELETE FROM ${table} WHERE id = $1`, [eventId]);
  } catch (error) {
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
    console.error(`Failed to delete cached event ${eventId}:`, error);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Delete cached events by IDs across all tables
export async function deleteCachedEventsByIds(
  eventIds: string[]
): Promise<void> {
  if (eventIds.length === 0) return;

  const dbPool = getDbPool();
  let client;

  // All tables that can store events
  const otherTables = [
    "review_events",
    "report_events",
    "message_events",
    "profile_events",
    "wallet_events",
    "community_events",
    "config_events",
  ];

  try {
    client = await dbPool.connect();
    await client.query("BEGIN");

    // For product_events: delete by ID, and also remove any versions that are
    // strictly OLDER than the deleted event (same pubkey + d-tag, smaller
    // created_at). This cleans up stale versions without touching a newer
    // version that may already exist (e.g. an edit published before the old
    // one was explicitly removed).
    await client.query(
      `WITH refs AS (
         SELECT
           ref.pubkey,
           ref.created_at,
           d.d_tag
         FROM product_events ref
         CROSS JOIN LATERAL (
           SELECT elem->>1 AS d_tag
           FROM jsonb_array_elements(ref.tags) elem
           WHERE elem->>0 = 'd'
           LIMIT 1
         ) d
         WHERE ref.id = ANY($1)
       )
       DELETE FROM product_events pe
       WHERE pe.id = ANY($1)
         OR EXISTS (
           SELECT 1
           FROM refs
           WHERE pe.kind = 30402
             AND pe.pubkey = refs.pubkey
             AND pe.created_at < refs.created_at
             AND EXISTS (
               SELECT 1
               FROM jsonb_array_elements(pe.tags) elem
               WHERE elem->>0 = 'd'
                 AND elem->>1 = refs.d_tag
             )
         )`,
      [eventIds]
    );

    // For long_form_events (blog posts): same addressable cleanup as products
    // — delete the targeted ids plus any strictly-older versions sharing the
    // pubkey + d-tag, so a deleted post can't resurrect an older version on the
    // dedup-latest read path.
    await client.query(
      `WITH refs AS (
         SELECT
           ref.pubkey,
           ref.created_at,
           d.d_tag
         FROM long_form_events ref
         CROSS JOIN LATERAL (
           SELECT elem->>1 AS d_tag
           FROM jsonb_array_elements(ref.tags) elem
           WHERE elem->>0 = 'd'
           LIMIT 1
         ) d
         WHERE ref.id = ANY($1)
       )
       DELETE FROM long_form_events lfe
       WHERE lfe.id = ANY($1)
         OR EXISTS (
           SELECT 1
           FROM refs
           WHERE lfe.kind = 30023
             AND lfe.pubkey = refs.pubkey
             AND lfe.created_at < refs.created_at
             AND EXISTS (
               SELECT 1
               FROM jsonb_array_elements(lfe.tags) elem
               WHERE elem->>0 = 'd'
                 AND elem->>1 = refs.d_tag
             )
         )`,
      [eventIds]
    );

    // For all other tables, delete by ID only
    for (const table of otherTables) {
      await client.query(`DELETE FROM ${table} WHERE id = ANY($1)`, [eventIds]);
    }

    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to rollback transaction:", rollbackError);
      }
    }
    console.error("Failed to delete cached events:", error);
  } finally {
    if (client) {
      client.release();
    }
  }
}

export async function cachedEventsBelongToPubkey(
  eventIds: string[],
  pubkey: string
): Promise<boolean> {
  if (eventIds.length === 0) return true;

  const uniqueEventIds = Array.from(new Set(eventIds));

  const dbPool = getDbPool();
  let client;

  const eventTables = [
    "product_events",
    "long_form_events",
    "review_events",
    "message_events",
    "profile_events",
    "wallet_events",
    "community_events",
    "config_events",
  ];

  try {
    client = await dbPool.connect();
    const unionQuery = eventTables
      .map((table) => `SELECT id, pubkey FROM ${table} WHERE id = ANY($1)`)
      .join(" UNION ALL ");

    const result = await client.query<{ id: string; pubkey: string }>(
      unionQuery,
      [uniqueEventIds]
    );

    // Fail closed: every requested ID must exist somewhere in the cache AND
    // every row found for those IDs must belong to the caller. An unknown ID
    // (no row in any table) is treated as not-owned so the route refuses the
    // whole batch instead of silently succeeding.
    const ownedIds = new Set<string>();
    for (const row of result.rows) {
      if (row.pubkey !== pubkey) {
        return false;
      }
      ownedIds.add(row.id);
    }

    return uniqueEventIds.every((id) => ownedIds.has(id));
  } catch (error) {
    console.error("Failed to verify cached event ownership:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Fetch all products from database, returning only the latest version per
// (pubkey, d-tag) so that updated or deleted-then-re-listed products never
// show stale duplicates.
export async function fetchAllProductsFromDb(
  limit = 500,
  offset = 0
): Promise<NostrEvent[]> {
  return (await fetchAllProductsPageFromDb(limit, offset)).events;
}

export type ProductEventPage = {
  events: NostrEvent[];
  nextOffset: number | null;
};

export async function fetchAllProductsPageFromDb(
  limit = 500,
  offset = 0
): Promise<ProductEventPage> {
  try {
    // Inner query: DISTINCT ON (pubkey, d_tag) with ORDER BY created_at DESC
    // selects the single newest event per listing address.
    // Outer query re-sorts by created_at DESC so callers get recent products
    // first, then applies LIMIT/OFFSET for batched pagination.
    const rows = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT pe.id, pe.pubkey, pe.created_at, pe.kind,
              pe.tags, pe.content, pe.sig
       FROM (
         SELECT DISTINCT ON (p.pubkey, d.d_tag)
           p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content, p.sig
         FROM product_events p,
         LATERAL (
           SELECT COALESCE(
             (SELECT elem->>1
              FROM jsonb_array_elements(p.tags) elem
              WHERE elem->>0 = 'd'
              LIMIT 1),
             p.id
           ) AS d_tag
         ) d
         WHERE p.kind = 30402
         ORDER BY p.pubkey, d.d_tag, p.created_at DESC
       ) pe
       ORDER BY pe.created_at DESC
       LIMIT $1 OFFSET $2`,
        [limit, offset]
      );
      return result.rows;
    });

    const events = (
      await filterAllowedPublicEvents(rows, {
        deadlineMs: MARKETPLACE_LIST_DEADLINE_MS,
      })
    ).map((row) => eventFromRow(row));
    return {
      events,
      nextOffset: rows.length === limit ? offset + limit : null,
    };
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch products from database:", error);
    return { events: [], nextOffset: null };
  }
}

// Fetch a single seller's products, returning only the latest version per
// (pubkey, d-tag) so an updated or deleted-then-re-listed product never shows a
// stale duplicate on the seller's storefront. Mirrors fetchAllProductsFromDb's
// DISTINCT ON dedup, scoped to one pubkey — the product_events table keeps every
// version (id is the PK), and the prior fetchCachedEvents path returned them all.
export async function fetchProductsByPubkeyFromDb(
  pubkey: string,
  limit = 500,
  offset = 0
): Promise<NostrEvent[]> {
  return (await fetchProductsByPubkeyPageFromDb(pubkey, limit, offset)).events;
}

export async function fetchProductsByPubkeyPageFromDb(
  pubkey: string,
  limit = 500,
  offset = 0
): Promise<ProductEventPage> {
  await ensureTablesInitialized();

  try {
    const rows = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT pe.id, pe.pubkey, pe.created_at, pe.kind,
              pe.tags, pe.content, pe.sig
       FROM (
         SELECT DISTINCT ON (p.pubkey, d.d_tag)
           p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content, p.sig
         FROM product_events p,
         LATERAL (
           SELECT COALESCE(
             (SELECT elem->>1
              FROM jsonb_array_elements(p.tags) elem
              WHERE elem->>0 = 'd'
              LIMIT 1),
             p.id
           ) AS d_tag
         ) d
         WHERE p.kind = 30402 AND p.pubkey = $1
         ORDER BY p.pubkey, d.d_tag, p.created_at DESC, p.id DESC
       ) pe
       ORDER BY pe.created_at DESC, pe.id DESC
       LIMIT $2 OFFSET $3`,
        [pubkey, limit, offset]
      );
      return result.rows;
    });

    const events = (await filterAllowedPublicEvents(rows)).map((row) =>
      eventFromRow(row)
    );
    return {
      events,
      nextOffset: rows.length === limit ? offset + limit : null,
    };
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch products by pubkey from database:",
      error
    );
    return { events: [], nextOffset: null };
  }
}

export async function fetchProductByIdFromDb(
  id: string
): Promise<NostrEvent | null> {
  await ensureTablesInitialized();
  try {
    const row = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT id, pubkey, created_at, kind, tags, content, sig
         FROM product_events WHERE id = $1 LIMIT 1`,
        [id]
      );
      return result.rows[0];
    });
    return await moderateRow(row);
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch product by id:", error);
    return null;
  }
}

function isUndefinedColumnError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "42703"
  );
}

const LATEST_PRODUCT_VERSION_SQL = `NOT EXISTS (
    SELECT 1 FROM product_events newer
    WHERE newer.pubkey = p.pubkey
      AND newer.d_tag = p.d_tag
      AND (
        newer.created_at > p.created_at
        OR (newer.created_at = p.created_at AND newer.id > p.id)
      )
  )`;

export async function fetchProductByDTagAndPubkey(
  dTag: string,
  pubkey: string
): Promise<NostrEvent | null> {
  try {
    await ensureTablesInitialized();
    const row = await withDbClient(async (client) => {
      try {
        const result = await client.query(
          `SELECT id, pubkey, created_at, kind, tags, content, sig
           FROM product_events
           WHERE pubkey = $1 AND d_tag = $2
           ORDER BY created_at DESC, id DESC LIMIT 1`,
          [pubkey, dTag]
        );
        return result.rows[0];
      } catch (error) {
        if (!isUndefinedColumnError(error)) throw error;
        const result = await client.query(
          `SELECT id, pubkey, created_at, kind, tags, content, sig
           FROM product_events
           WHERE pubkey = $1
             AND EXISTS (
               SELECT 1 FROM jsonb_array_elements(tags) t
               WHERE t->>0 = 'd' AND t->>1 = $2
             )
           ORDER BY created_at DESC LIMIT 1`,
          [pubkey, dTag]
        );
        return result.rows[0];
      }
    });
    return await moderateRow(row);
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch product by d-tag and pubkey:", error);
    return null;
  }
}

// Resolve a product event id only when that row is still the latest version
// of its (pubkey, d-tag) address. Catalog scans never return superseded ids.
export async function fetchLatestProductByIdFromDb(
  id: string
): Promise<NostrEvent | null> {
  const event = await fetchProductByIdFromDb(id);
  if (!event) return null;
  const dTag = event.tags?.find((tag) => tag[0] === "d")?.[1] || event.id;
  const latest = await fetchProductByDTagAndPubkey(dTag, event.pubkey);
  if (!latest || latest.id !== event.id) return null;
  return event;
}

/**
 * Fetch a seller's blog posts (kind:30023), deduped to the latest version per
 * d-tag (addressable replacement), returned newest-first by created_at. The
 * caller parses with parseBlogPostEvent and may re-sort by published_at.
 */
export async function fetchBlogPostsByPubkeyFromDb(
  pubkey: string
): Promise<NostrEvent[]> {
  try {
    const rows = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT DISTINCT ON (d_tag) id, pubkey, created_at, kind, tags, content, sig
       FROM (
         SELECT id, pubkey, created_at, kind, tags, content, sig,
           (SELECT elem->>1 FROM jsonb_array_elements(tags) elem
            WHERE elem->>0 = 'd' LIMIT 1) AS d_tag
         FROM long_form_events
         WHERE pubkey = $1 AND kind = 30023
       ) sub
       WHERE d_tag IS NOT NULL
       ORDER BY d_tag, created_at DESC`,
        [pubkey]
      );
      return result.rows;
    });
    return (await filterAllowedPublicEvents(rows))
      .map((row) => eventFromRow(row))
      .sort((a, b) => b.created_at - a.created_at);
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch blog posts by pubkey:", error);
    return [];
  }
}

/**
 * Fetch every registered storefront's blog posts (kind:30023) joined to the
 * shop slug, deduped to the latest version per (pubkey, d-tag). Used to build
 * the global sitemap's per-stall blog URLs in one round trip instead of a query
 * per slug. The caller parses each event with parseBlogPostEvent and derives the
 * readable post slug; the optional external link-out is never fetched here.
 */
export async function fetchStorefrontBlogPostEventsForSitemap(
  limit = 2000
): Promise<Array<{ slug: string; event: NostrEvent }>> {
  try {
    const rows = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT DISTINCT ON (s.pubkey, d_tag)
         s.slug AS slug, sub.id, sub.pubkey, sub.created_at, sub.kind,
         sub.tags, sub.content, sub.sig
       FROM shop_slugs s
       JOIN (
         SELECT id, pubkey, created_at, kind, tags, content, sig,
           (SELECT elem->>1 FROM jsonb_array_elements(tags) elem
            WHERE elem->>0 = 'd' LIMIT 1) AS d_tag
         FROM long_form_events
         WHERE kind = 30023
       ) sub ON sub.pubkey = s.pubkey
       WHERE sub.d_tag IS NOT NULL
       ORDER BY s.pubkey, d_tag, sub.created_at DESC
       LIMIT $1`,
        [limit]
      );
      return result.rows;
    });
    return (await filterAllowedPublicEvents(rows)).map((row) => ({
      slug: row.slug as string,
      event: eventFromRow(row),
    }));
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch storefront blog posts for sitemap:",
      error
    );
    return [];
  }
}

/**
 * Fetch the latest version of a single blog post (kind:30023) by its d-tag and
 * author pubkey. Mirrors fetchProductByDTagAndPubkey.
 */
export async function fetchBlogPostByDTagAndPubkey(
  dTag: string,
  pubkey: string
): Promise<NostrEvent | null> {
  try {
    const row = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT id, pubkey, created_at, kind, tags, content, sig
         FROM long_form_events
         WHERE pubkey = $1
           AND EXISTS (
             SELECT 1 FROM jsonb_array_elements(tags) t
             WHERE t->>0 = 'd' AND t->>1 = $2
           )
         ORDER BY created_at DESC LIMIT 1`,
        [pubkey, dTag]
      );
      return result.rows[0];
    });
    return await moderateRow(row);
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch blog post by d-tag and pubkey:",
      error
    );
    return null;
  }
}

// Resolves a profile name slug to a seller pubkey via the trigger-maintained
// name_slug column (indexed), rather than scanning and JSON-parsing every
// kind-0 row. Semantics mirror the previous JS scan: a unique exact slug wins,
// more than one exact match is ambiguous (null), and otherwise the
// "<slug>-<pubkey prefix>" form resolves to the newest matching row.
export async function fetchProfilePubkeyByNameSlug(
  nameSlug: string
): Promise<string | null> {
  const dbPool = getDbPool();
  let client;
  try {
    // The lookup depends on the name_slug column added by schema init (and on
    // its one-time backfill of pre-existing rows). Wait for init instead of
    // racing it — a query against a not-yet-migrated database would throw and
    // degrade into a false 404 for a real seller.
    await ensureTablesInitialized();
    client = await dbPool.connect();

    const exactResult = await client.query(
      `SELECT pubkey FROM profile_events
       WHERE kind = 0 AND name_slug = $1`,
      [nameSlug]
    );
    if (exactResult.rows.length > 1) {
      return null;
    }
    if (exactResult.rows.length === 1) {
      return exactResult.rows[0].pubkey;
    }

    const pubkeySuffixMatch = nameSlug.match(/^(.+)-([a-f0-9]{8})$/);
    const baseSlug = pubkeySuffixMatch?.[1];
    const pubkeyFragment = pubkeySuffixMatch?.[2];
    if (!baseSlug || !pubkeyFragment) {
      return null;
    }

    const disambiguatedResult = await client.query(
      `SELECT pubkey FROM profile_events
       WHERE kind = 0 AND name_slug = $1 AND pubkey LIKE $2 || '%'
       ORDER BY created_at DESC
       LIMIT 1`,
      [baseSlug, pubkeyFragment]
    );
    return disambiguatedResult.rows[0]?.pubkey ?? null;
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch profile pubkey by name slug:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

export async function fetchShopProfileByPubkeyFromDb(
  pubkey: string
): Promise<NostrEvent | null> {
  try {
    const row = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT id, pubkey, created_at, kind, tags, content, sig
         FROM profile_events
         WHERE pubkey = $1 AND kind = 30019
         ORDER BY created_at DESC LIMIT 1`,
        [pubkey]
      );
      return result.rows[0];
    });
    return await moderateRow(row);
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch shop profile by pubkey:", error);
    return null;
  }
}

export async function fetchShopPubkeyBySlug(
  slug: string
): Promise<string | null> {
  try {
    const pubkey = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT pubkey FROM shop_slugs WHERE slug = $1 LIMIT 1`,
        [slug.toLowerCase().trim()]
      );
      return (result.rows[0]?.pubkey as string | undefined) ?? null;
    });
    if (pubkey) return pubkey;
    return selfHostTenantSlugFallback(slug);
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch shop pubkey by slug:", error);
    // A DB error is not a miss: callers must 503, never 404. Self-host
    // fallback stays miss-only so an outage cannot look like an unknown stall.
    throw error;
  }
}

// A single-tenant self-host instance starts with an EMPTY slug registry: the
// seller claimed their slug in the PLATFORM's database, not this one. The
// instance already knows its tenant via SS_SELF_HOST_PUBKEY/SS_SELF_HOST_SLUG,
// so resolve the tenant slug from config on a DB miss instead of 404ing the
// storefront root until something syncs the row. Platform (multi-tenant)
// behavior is unchanged: the fallback returns null when self-host is off, and
// an existing DB row always wins.
function selfHostTenantSlugFallback(slug: string): string | null {
  const cfg = getSelfHostConfig();
  if (!cfg.enabled || !cfg.tenantPubkey || !cfg.tenantSlug) return null;
  return slug.toLowerCase().trim() === cfg.tenantSlug.toLowerCase()
    ? cfg.tenantPubkey
    : null;
}

/** Resolve a seller's registered storefront slug (pubkey → slug), or null. */
export async function getShopSlugByPubkey(
  pubkey: string
): Promise<string | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT slug FROM shop_slugs WHERE pubkey = $1 LIMIT 1`,
      [pubkey]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0].slug;
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch shop slug by pubkey:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

export async function fetchCommunityByPubkeyAndIdentifier(
  pubkey: string,
  identifier: string
): Promise<NostrEvent | null> {
  try {
    const row = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT id, pubkey, created_at, kind, tags, content, sig
         FROM community_events
         WHERE pubkey = $1 AND kind = 34550
           AND EXISTS (
             SELECT 1 FROM jsonb_array_elements(tags) t
             WHERE t->>0 = 'd' AND t->>1 = $2
           )
         ORDER BY created_at DESC LIMIT 1`,
        [pubkey, identifier]
      );
      return result.rows[0];
    });
    return await moderateRow(row);
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch community by pubkey and identifier:",
      error
    );
    return null;
  }
}

export async function fetchProfileByPubkeyFromDb(
  pubkey: string
): Promise<NostrEvent | null> {
  try {
    const row = await withDbClient(async (client) => {
      const result = await client.query(
        `SELECT id, pubkey, created_at, kind, tags, content, sig FROM profile_events
         WHERE pubkey = $1 AND kind = 0
         ORDER BY created_at DESC LIMIT 1`,
        [pubkey]
      );
      return result.rows[0];
    });
    return await moderateRow(row);
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch profile from database:", error);
    return null;
  }
}

export async function fetchCommentsByReviewIds(
  reviewEventIds: string[]
): Promise<NostrEvent[]> {
  if (!reviewEventIds.length) return [];

  try {
    const placeholders = reviewEventIds.map((_, i) => `$${i + 1}`).join(", ");
    const query = `
      SELECT id, pubkey, created_at, kind, tags, content, sig
      FROM comment_events
      WHERE EXISTS (
        SELECT 1 FROM jsonb_array_elements(tags) AS tag
        WHERE (tag->>0 = 'e' OR tag->>0 = 'E')
        AND tag->>1 IN (${placeholders})
      )
    `;
    const rows = await withDbClient(async (client) => {
      const result = await client.query(query, reviewEventIds);
      return result.rows;
    });
    return (await filterAllowedPublicEvents(rows)).map((row) =>
      eventFromRow(row)
    );
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch comments by review IDs:", error);
    return [];
  }
}

// Fetch all reviews from database
export async function fetchAllReviewsFromDb(): Promise<NostrEvent[]> {
  return fetchCachedEvents(31555);
}

// Fetch review events (kind 31555) whose "d" tag matches one of the given
// product addresses ("<kind>:<pubkey>:<d-tag>"). Filtering happens in SQL via
// a jsonb containment query against the GIN index on tags, so a small shop no
// longer downloads every platform review just to discard the ones for other
// products. Throws on DB error: the API route must surface a 500 so the
// client falls back to relay fetch instead of silently showing zero reviews.
export async function fetchReviewsByAddressesFromDb(
  addresses: string[]
): Promise<NostrEvent[]> {
  if (!addresses.length) return [];

  const patterns = addresses.map((address) => JSON.stringify([["d", address]]));
  const query = `
      SELECT id, pubkey, created_at, kind, tags, content, sig
      FROM review_events
      WHERE tags @> ANY($1::jsonb[])
      ORDER BY created_at DESC
    `;
  const rows = await withDbClient(async (client) => {
    const result = await client.query(query, [patterns]);
    return result.rows;
  });
  return (await filterAllowedPublicEvents(rows)).map((row) =>
    eventFromRow(row)
  );
}

// Fetch NIP-56 report events (kind 1984) that reference any of the given
// product event ids (#e) or profile pubkeys (#p), most recent first.
export async function fetchRelevantReportsFromDb(
  productIds: string[],
  profilePubkeys: string[],
  limit = 500
): Promise<NostrEvent[]> {
  if (productIds.length === 0 && profilePubkeys.length === 0) {
    return [];
  }

  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const clauses: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    if (profilePubkeys.length > 0) {
      clauses.push(`
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements(tags) elem
          WHERE elem->>0 = 'p' AND elem->>1 = ANY($${paramIndex++})
        )
      `);
      params.push(profilePubkeys);
    }

    if (productIds.length > 0) {
      clauses.push(`
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements(tags) elem
          WHERE elem->>0 = 'e' AND elem->>1 = ANY($${paramIndex++})
        )
      `);
      params.push(productIds);
    }

    const boundedLimit = Math.max(1, Math.min(limit, 500));
    params.push(boundedLimit);

    const result = await client.query(
      `SELECT id, pubkey, created_at, kind, tags, content, sig
       FROM report_events
       WHERE ${clauses.join(" OR ")}
       ORDER BY created_at DESC
       LIMIT $${paramIndex}`,
      params
    );

    return result.rows.map((row) => ({
      id: row.id,
      pubkey: row.pubkey,
      created_at: row.created_at,
      kind: row.kind,
      tags: row.tags,
      content: row.content,
      sig: row.sig,
    }));
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch relevant reports from database:",
      error
    );
    return [];
  } finally {
    if (client) client.release();
  }
}

// Fetch all messages from database with read status
export async function fetchAllMessagesFromDb(
  pubkey?: string,
  page?: { limit: number; before?: { createdAt: number; id: string } }
): Promise<(NostrEvent & { is_read: boolean })[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    let query = `SELECT id, pubkey, created_at, kind, tags, content, sig, COALESCE(is_read, FALSE) as is_read 
                 FROM message_events WHERE 1=1`;
    const params: any[] = [];
    let paramIndex = 1;

    if (pubkey) {
      query += ` AND EXISTS (SELECT 1 FROM jsonb_array_elements(tags) elem WHERE elem->>0 = 'p' AND elem->>1 = $${paramIndex++})`;
      params.push(pubkey);
    }

    if (page?.before) {
      query += ` AND (created_at, id) < ($${paramIndex++}, $${paramIndex++})`;
      params.push(page.before.createdAt, page.before.id);
    }

    query += " ORDER BY created_at DESC";
    if (page) {
      query += `, id DESC LIMIT $${paramIndex}`;
      params.push(page.limit);
    }

    const result = await client.query(query, params);

    return result.rows.map((row) => ({
      id: row.id,
      pubkey: row.pubkey,
      // node-postgres returns BIGINT columns as strings by default. Keep the
      // HTTP event shape faithful to Nostr so strict mobile clients do not
      // discard otherwise valid encrypted messages before verification.
      created_at: Number(row.created_at),
      kind: row.kind,
      tags: row.tags,
      content: row.content,
      sig: row.sig,
      is_read: row.is_read,
    }));
  } catch (error) {
    if (page) throw error;
    logSwallowedDbOutage("Failed to fetch messages from database:", error);
    return [];
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Mark messages as read in database. Returns the number of rows actually
// marked; rows owned by another pubkey are never touched.
export async function markMessagesAsRead(
  messageIds: string[],
  pubkey: string
): Promise<number> {
  if (messageIds.length === 0) return 0;

  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `UPDATE message_events
       SET is_read = TRUE
       WHERE id = ANY($1)
       AND (
         pubkey = $2
         OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements(tags) elem
           WHERE elem->>0 = 'p' AND elem->>1 = $2
         )
       )`,
      [messageIds, pubkey] as any[]
    );
    return result.rowCount ?? 0;
  } catch (error) {
    console.error("Failed to mark messages as read:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Get unread message count for a user. NIP-17 gift wraps carry an ephemeral
// outer pubkey, so the seller is identified by the recipient p-tag — the same
// scoping fetchAllMessagesFromDb and markMessagesAsRead use. Keeping the
// pubkey = $1 branch covers any pre-NIP-17 rows addressed by outer pubkey.
export async function getUnreadMessageCount(pubkey: string): Promise<number> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT COUNT(*) FROM message_events
       WHERE (is_read = FALSE OR is_read IS NULL)
       AND (
         pubkey = $1
         OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements(tags) elem
           WHERE elem->>0 = 'p' AND elem->>1 = $1
         )
       )`,
      [pubkey]
    );
    return parseInt(result.rows[0].count, 10);
  } catch (error) {
    console.error("Failed to get unread message count:", error);
    return 0;
  } finally {
    if (client) {
      client.release();
    }
  }
}

export type CanonicalOrderStatus =
  | "pending"
  | "confirmed"
  | "shipped"
  | "completed"
  | "canceled";

export interface SellerOrderTransitionInput {
  actorPubkey: string;
  sellerPubkey: string;
  buyerPubkey: string | null;
  orderId: string;
  expectedStatus: CanonicalOrderStatus;
  status: Exclude<CanonicalOrderStatus, "pending">;
  messageId?: string;
  transitionId: string;
}

export type SellerOrderTransitionResult =
  | {
      outcome: "updated" | "idempotent";
      status: CanonicalOrderStatus;
      version: number;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | {
      outcome: "conflict";
      currentStatus?: CanonicalOrderStatus;
    };

interface SellerOrderStateRow {
  seller_pubkey: string;
  buyer_pubkey: string | null;
  source_message_id: string;
  status: CanonicalOrderStatus;
  version: number;
  last_transition_id: string | null;
}

interface SellerOrderTransitionRow {
  actor_pubkey: string;
  next_status: CanonicalOrderStatus;
  order_version: number;
}

function isAllowedOrderTransition(
  row: SellerOrderStateRow,
  actorPubkey: string,
  expectedStatus: CanonicalOrderStatus,
  status: Exclude<CanonicalOrderStatus, "pending">
): boolean {
  if (actorPubkey === row.seller_pubkey) {
    return (
      (expectedStatus === "pending" && status === "confirmed") ||
      (expectedStatus === "confirmed" && status === "shipped") ||
      (expectedStatus === "shipped" && status === "completed")
    );
  }

  return (
    actorPubkey === row.buyer_pubkey &&
    status === "canceled" &&
    (expectedStatus === "pending" || expectedStatus === "confirmed")
  );
}

export async function transitionSellerOrderStatus(
  input: SellerOrderTransitionInput
): Promise<SellerOrderTransitionResult> {
  await ensureTablesInitialized();
  const client = await getDbPool().connect();

  try {
    await client.query("BEGIN");

    let result = await client.query<SellerOrderStateRow>(
      `SELECT seller_pubkey, buyer_pubkey, source_message_id, status,
              version, last_transition_id
       FROM seller_order_states
       WHERE seller_pubkey = $1 AND order_id = $2
       FOR UPDATE`,
      [input.sellerPubkey, input.orderId]
    );

    if (result.rows.length === 0) {
      // Init is seller-only: gift-wrap IDs and their p-tags are publicly
      // visible on relays, so knowing a wrap's id does NOT prove the caller
      // authored it. Allowing a self-declared buyer to init a "canceled"
      // state would let anyone squat the UNIQUE (seller_pubkey,
      // source_message_id) slot for an observed wrap and permanently block
      // the real order from being initialized. Buyer-cancel before the
      // seller opens the order therefore stays forbidden until a
      // cryptographically verifiable buyer binding (e.g. presenting the
      // signed order rumor) exists; persistSellerOrderStatusThrough
      // separately guards against coercing canceled orders forward.
      if (
        input.actorPubkey !== input.sellerPubkey ||
        !input.messageId ||
        input.expectedStatus !== "pending"
      ) {
        await client.query("ROLLBACK");
        return { outcome: "forbidden" };
      }

      const source = await client.query(
        `SELECT 1
         FROM message_events
         WHERE id = $1
           AND kind = 1059
           AND EXISTS (
             SELECT 1
             FROM jsonb_array_elements(tags) elem
             WHERE elem->>0 = 'p' AND elem->>1 = $2
           )`,
        [input.messageId, input.sellerPubkey]
      );
      if (source.rows.length === 0) {
        await client.query("ROLLBACK");
        return { outcome: "forbidden" };
      }

      await client.query(
        `INSERT INTO seller_order_states (
           seller_pubkey, order_id, buyer_pubkey, source_message_id
         )
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [input.sellerPubkey, input.orderId, input.buyerPubkey, input.messageId]
      );

      result = await client.query<SellerOrderStateRow>(
        `SELECT seller_pubkey, buyer_pubkey, source_message_id, status,
                version, last_transition_id
         FROM seller_order_states
         WHERE seller_pubkey = $1 AND order_id = $2
         FOR UPDATE`,
        [input.sellerPubkey, input.orderId]
      );
    }

    const row = result.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return { outcome: "not_found" };
    }

    if (
      (input.messageId && row.source_message_id !== input.messageId) ||
      (input.actorPubkey === row.seller_pubkey &&
        input.buyerPubkey !== null &&
        row.buyer_pubkey !== input.buyerPubkey)
    ) {
      await client.query("ROLLBACK");
      return { outcome: "forbidden" };
    }

    const actorCanSetTarget =
      (input.actorPubkey === row.seller_pubkey &&
        (input.status === "confirmed" ||
          input.status === "shipped" ||
          input.status === "completed")) ||
      (input.actorPubkey === row.buyer_pubkey && input.status === "canceled");
    if (!actorCanSetTarget) {
      await client.query("ROLLBACK");
      return { outcome: "forbidden" };
    }

    const priorTransition = await client.query<SellerOrderTransitionRow>(
      `SELECT actor_pubkey, next_status, order_version
         FROM seller_order_status_transitions
         WHERE seller_pubkey = $1
           AND order_id = $2
           AND transition_id = $3`,
      [input.sellerPubkey, input.orderId, input.transitionId]
    );
    const prior = priorTransition.rows[0];
    if (prior) {
      await client.query("COMMIT");
      return prior.actor_pubkey === input.actorPubkey &&
        prior.next_status === input.status
        ? {
            outcome: "idempotent",
            status: prior.next_status,
            version: prior.order_version,
          }
        : { outcome: "forbidden" };
    }

    if (
      row.status !== input.expectedStatus ||
      !isAllowedOrderTransition(
        row,
        input.actorPubkey,
        input.expectedStatus,
        input.status
      )
    ) {
      await client.query("ROLLBACK");
      return { outcome: "conflict", currentStatus: row.status };
    }

    const updated = await client.query<{ version: number }>(
      `UPDATE seller_order_states
       SET status = $1,
           version = version + 1,
           last_transition_id = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE seller_pubkey = $3
         AND order_id = $4
         AND status = $5
         AND version = $6
       RETURNING version`,
      [
        input.status,
        input.transitionId,
        input.sellerPubkey,
        input.orderId,
        input.expectedStatus,
        row.version,
      ]
    );
    if (updated.rows.length !== 1) {
      await client.query("ROLLBACK");
      return { outcome: "conflict", currentStatus: row.status };
    }

    await client.query(
      `INSERT INTO seller_order_status_transitions (
         seller_pubkey, order_id, transition_id, actor_pubkey,
         previous_status, next_status, order_version
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        input.sellerPubkey,
        input.orderId,
        input.transitionId,
        input.actorPubkey,
        input.expectedStatus,
        input.status,
        updated.rows[0]!.version,
      ]
    );

    await client.query("COMMIT");
    return {
      outcome: "updated",
      status: input.status,
      version: updated.rows[0]!.version,
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Keep the original database failure.
    }
    console.error("Failed to transition seller order status:", error);
    throw error;
  } finally {
    client.release();
  }
}

export async function getOrderParticipants(
  orderId: string,
  sellerPubkey: string
): Promise<{
  buyerPubkey: string | null;
  sellerPubkey: string | null;
}> {
  await ensureTablesInitialized();
  const client = await getDbPool().connect();
  try {
    const result = await client.query<{
      buyer_pubkey: string | null;
      seller_pubkey: string;
    }>(
      `SELECT buyer_pubkey, seller_pubkey
       FROM seller_order_states
       WHERE order_id = $1 AND seller_pubkey = $2`,
      [orderId, sellerPubkey]
    );
    const row = result.rows[0];
    return row
      ? {
          buyerPubkey: row.buyer_pubkey,
          sellerPubkey: row.seller_pubkey,
        }
      : { buyerPubkey: null, sellerPubkey: null };
  } finally {
    client.release();
  }
}

export interface SellerOrderState {
  sellerPubkey: string;
  buyerPubkey: string | null;
  orderId: string;
  status: CanonicalOrderStatus;
  version: number;
}

export async function getSellerOrderState(
  orderId: string,
  sellerPubkey: string
): Promise<SellerOrderState | null> {
  await ensureTablesInitialized();
  const result = await getDbPool().query<{
    seller_pubkey: string;
    buyer_pubkey: string | null;
    order_id: string;
    status: CanonicalOrderStatus;
    version: number;
  }>(
    `SELECT seller_pubkey, buyer_pubkey, order_id, status, version
     FROM seller_order_states
     WHERE order_id = $1 AND seller_pubkey = $2
     LIMIT 1`,
    [orderId, sellerPubkey]
  );
  const row = result.rows[0];
  return row
    ? {
        sellerPubkey: row.seller_pubkey,
        buyerPubkey: row.buyer_pubkey,
        orderId: row.order_id,
        status: row.status,
        version: row.version,
      }
    : null;
}

export async function getOrderStatuses(
  orderIds: string[],
  sellerPubkey: string
): Promise<Record<string, string>> {
  if (orderIds.length === 0) return {};

  await ensureTablesInitialized();
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT order_id, status
       FROM seller_order_states
       WHERE order_id = ANY($1)
         AND seller_pubkey = $2`,
      [orderIds, sellerPubkey]
    );

    const statuses: Record<string, string> = {};
    for (const row of result.rows) {
      if (row.order_id && row.status) {
        statuses[row.order_id] = row.status;
      }
    }

    return statuses;
  } catch (error) {
    console.error("Failed to get order statuses:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Fetch profiles from database (both user and shop profiles). Without a
// filter this returns the full table; callers that only need specific
// sellers/kinds must pass them so the filtering happens in SQL.
export async function fetchAllProfilesFromDb(filter?: {
  pubkeys?: string[];
  kinds?: number[];
}): Promise<NostrEvent[]> {
  try {
    const query = `SELECT id, pubkey, created_at, kind, tags, content, sig
                   FROM profile_events
                   WHERE ($1::text[] IS NULL OR pubkey = ANY($1))
                     AND ($2::integer[] IS NULL OR kind = ANY($2))
                   ORDER BY created_at DESC`;

    const rows = await withDbClient(async (client) => {
      const result = await client.query(query, [
        filter?.pubkeys?.length ? filter.pubkeys : null,
        filter?.kinds?.length ? filter.kinds : null,
      ]);
      return result.rows;
    });

    // Bulk profile lists (marketplace, all sellers) must not wait for every
    // never-checked profile; a lookup of a few specific sellers (a storefront,
    // a checkout) waits for the answer so that page is never missing its owner.
    const targeted = !!filter?.pubkeys?.length && filter.pubkeys.length <= 10;
    return (
      await filterAllowedPublicEvents(rows, {
        deadlineMs: targeted ? undefined : MARKETPLACE_LIST_DEADLINE_MS,
      })
    ).map((row) => eventFromRow(row));
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch profiles from database:", error);
    return [];
  }
}

// Fetch wallet events from database
export async function fetchAllWalletEventsFromDb(
  pubkey: string
): Promise<NostrEvent[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const query = `SELECT id, pubkey, created_at, kind, tags, content, sig 
                   FROM wallet_events 
                   WHERE pubkey = $1
                   ORDER BY created_at DESC`;

    const result = await client.query(query, [pubkey]);

    return result.rows.map((row) => ({
      id: row.id,
      pubkey: row.pubkey,
      created_at: row.created_at,
      kind: row.kind,
      tags: row.tags,
      content: row.content,
      sig: row.sig,
    }));
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch wallet events from database:", error);
    return [];
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Fetch all communities from database
export async function fetchAllCommunitiesFromDb(): Promise<NostrEvent[]> {
  return fetchCachedEvents(34550);
}

export async function fetchCommunityPostsFromDb(
  communityAddress: string
): Promise<NostrEvent[]> {
  try {
    const query = `
      SELECT id, pubkey, created_at, kind, tags, content, sig
      FROM community_events
      WHERE kind = 1111
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(tags) AS tag
        WHERE tag->>0 = 'a' AND tag->>1 = $1
      )
      ORDER BY created_at DESC
    `;
    const rows = await withDbClient(async (client) => {
      const result = await client.query(query, [communityAddress]);
      return result.rows;
    });
    return (await filterAllowedPublicEvents(rows)).map((row) =>
      eventFromRow(row)
    );
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch community posts from database:",
      error
    );
    return [];
  }
}

export async function fetchCommunityApprovalsFromDb(
  communityAddress: string
): Promise<NostrEvent[]> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const query = `
      SELECT id, pubkey, created_at, kind, tags, content, sig
      FROM community_events
      WHERE kind = 4550
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(tags) AS tag
        WHERE tag->>0 = 'a' AND tag->>1 = $1
      )
      ORDER BY created_at DESC
    `;
    const result = await client.query(query, [communityAddress]);
    return result.rows.map((row: any) => ({
      id: row.id,
      pubkey: row.pubkey,
      created_at: row.created_at,
      kind: row.kind,
      tags: row.tags,
      content: row.content,
      sig: row.sig,
    }));
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch community approvals from database:",
      error
    );
    return [];
  } finally {
    if (client) client.release();
  }
}

// Fetch relay config events from database
export async function fetchRelayConfigFromDb(
  pubkey: string
): Promise<NostrEvent[]> {
  return fetchCachedEvents(10002, { pubkey });
}

// Fetch blossom server config from database
export async function fetchBlossomConfigFromDb(
  pubkey: string
): Promise<NostrEvent[]> {
  return fetchCachedEvents(10063, { pubkey });
}

// Shipping discount type — see `discount_codes.shipping_discount_type` CHECK.
//   - 'none'    : code has no shipping discount (regular product-only code)
//   - 'free'    : shipping is waived for that seller's portion of the order
//   - 'percent' : `shipping_discount_value` % off shipping (0-100)
//   - 'fixed'   : `shipping_discount_value` units off shipping, denominated
//                 in the cart's display currency (or sats for sats carts)
export type ShippingDiscountType = "none" | "free" | "percent" | "fixed";

// Add discount code
export async function addDiscountCode(
  code: string,
  pubkey: string,
  discountPercentage: number,
  expiration?: number,
  maxUses?: number,
  shippingDiscountType: ShippingDiscountType = "none",
  shippingDiscountValue: number = 0
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const query = {
      text: `INSERT INTO discount_codes (
               code, pubkey, discount_percentage, expiration, max_uses,
               shipping_discount_type, shipping_discount_value
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (code, pubkey) DO UPDATE SET
               discount_percentage = EXCLUDED.discount_percentage,
               expiration = EXCLUDED.expiration,
               max_uses = EXCLUDED.max_uses,
               shipping_discount_type = EXCLUDED.shipping_discount_type,
               shipping_discount_value = EXCLUDED.shipping_discount_value`,
      values: [
        code,
        pubkey,
        discountPercentage,
        expiration ?? null,
        maxUses ?? null,
        shippingDiscountType,
        // 'free' codes ignore value; normalize to 0 so the row is consistent.
        shippingDiscountType === "free" ? 0 : shippingDiscountValue,
      ] as any[],
    };
    await client.query(query);
  } catch (error) {
    console.error("Failed to add discount code:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Get discount codes for a merchant
export async function getDiscountCodesByPubkey(pubkey: string): Promise<
  Array<{
    code: string;
    discount_percentage: number;
    expiration: number | null;
    max_uses: number | null;
    times_used: number;
    shipping_discount_type: ShippingDiscountType;
    shipping_discount_value: number;
  }>
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT code, discount_percentage, expiration, max_uses, times_used,
              shipping_discount_type, shipping_discount_value
         FROM discount_codes
        WHERE pubkey = $1
        ORDER BY created_at DESC`,
      [pubkey]
    );
    return result.rows.map((row) => ({
      code: row.code,
      discount_percentage: Number(row.discount_percentage),
      expiration: row.expiration === null ? null : Number(row.expiration),
      max_uses: row.max_uses === null ? null : Number(row.max_uses),
      times_used: Number(row.times_used ?? 0),
      shipping_discount_type:
        (row.shipping_discount_type as ShippingDiscountType) || "none",
      shipping_discount_value: Number(row.shipping_discount_value ?? 0),
    }));
  } catch (error) {
    // Rethrow: an empty list must mean "seller has no codes", never a DB
    // outage. Callers that want to degrade on error catch explicitly.
    console.error("Failed to fetch discount codes:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Strip Unicode invisibles that Postgres BTRIM doesn't catch — NBSP, the
// narrow/figure no-break spaces, zero-width spaces/joiners, word joiner,
// and BOM. These routinely slip in when a buyer copy/pastes a welcome code
// out of an email or popup, and otherwise cause the case-insensitive
// trim-tolerant lookup below to silently miss. Exported for parity with
// any future call sites that look codes up by `code`.
export function normalizeDiscountCode(code: string): string {
  if (typeof code !== "string") return code;
  return code.replace(/[\u00A0\u2007\u202F\u200B-\u200D\u2060\uFEFF]/g, "");
}

// Validate and get discount code
export async function validateDiscountCode(
  code: string,
  pubkey: string
): Promise<{
  valid: boolean;
  discount_percentage?: number;
  shipping_discount_type?: ShippingDiscountType;
  shipping_discount_value?: number;
}> {
  // Discount codes are a paid feature. A membership lookup error throws, so an
  // outage is never misreported as an invalid code.
  // Imported lazily: the membership module imports this one.
  const { isPubkeyProEntitled } = await import("@/utils/pro/membership");
  if (!(await isPubkeyProEntitled(pubkey))) return { valid: false };

  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    // Case-insensitive + whitespace-tolerant match: sellers issue codes in
    // mixed case (e.g. WELCOMEABC123) and buyers often type them with
    // different casing or with stray spaces. Comparing on UPPER(TRIM(...))
    // on both sides avoids false "invalid code" failures.
    const normalizedCode = normalizeDiscountCode(code);
    const result = await client.query(
      `SELECT discount_percentage, expiration, max_uses, times_used,
              shipping_discount_type, shipping_discount_value
       FROM discount_codes
       WHERE UPPER(BTRIM(code)) = UPPER(BTRIM($1)) AND pubkey = $2`,
      [normalizedCode, pubkey]
    );

    if (result.rows.length === 0) {
      return { valid: false };
    }

    const {
      discount_percentage,
      expiration,
      max_uses,
      times_used,
      shipping_discount_type,
      shipping_discount_value,
    } = result.rows[0];

    if (expiration && Date.now() / 1000 > expiration) {
      return { valid: false };
    }

    if (max_uses !== null && times_used >= max_uses) {
      return { valid: false };
    }

    return {
      valid: true,
      discount_percentage: Number(discount_percentage),
      shipping_discount_type:
        (shipping_discount_type as ShippingDiscountType) || "none",
      shipping_discount_value: Number(shipping_discount_value ?? 0),
    };
  } catch (error) {
    // Rethrow: { valid: false } must mean the code genuinely doesn't
    // apply — a DB outage misreported as "invalid" silently overcharges a
    // buyer holding a valid code. Callers that want to degrade on error
    // catch explicitly.
    console.error("Failed to validate discount code:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

export async function markDiscountCodeUsed(
  code: string,
  pubkey: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    // Use the same invisibles-stripping normalization that validation uses
    // so a copy/pasted code that validated successfully also consumes a use.
    // Otherwise a single-use code with NBSP/zero-width chars would validate
    // but never decrement `times_used`, letting the same code be reused.
    await client.query(
      `UPDATE discount_codes SET times_used = times_used + 1
       WHERE UPPER(BTRIM(code)) = UPPER(BTRIM($1)) AND pubkey = $2
         AND (max_uses IS NULL OR times_used < max_uses)`,
      [normalizeDiscountCode(code), pubkey]
    );
  } catch (error) {
    console.error("Failed to mark discount code used:", error);
  } finally {
    if (client) client.release();
  }
}

// Delete discount code
export async function deleteDiscountCode(
  code: string,
  pubkey: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM discount_codes WHERE code = $1 AND pubkey = $2`,
      [code, pubkey]
    );
  } catch (error) {
    console.error("Failed to delete discount code:", error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

export async function savePopupEmailCapture(
  sellerPubkey: string,
  email: string,
  phone: string | null,
  discountCode: string,
  discountPercentage: number
): Promise<{ isNew: boolean }> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const params: any[] = [
      sellerPubkey,
      email.toLowerCase(),
      phone || null,
      discountCode,
      discountPercentage,
    ];
    const result = await client.query(
      `INSERT INTO popup_email_captures (seller_pubkey, email, phone, discount_code, discount_percentage, source)
       VALUES ($1, $2, $3, $4, $5, 'popup')
       ON CONFLICT (seller_pubkey, email) DO UPDATE SET
         phone = COALESCE(EXCLUDED.phone, popup_email_captures.phone),
         discount_code = EXCLUDED.discount_code,
         discount_percentage = EXCLUDED.discount_percentage,
         source = 'popup'
       RETURNING (xmax = 0) AS is_new`,
      params
    );
    return { isNew: result.rows[0]?.is_new ?? true };
  } catch (error) {
    console.error("Failed to save popup email capture:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

/**
 * Save an email-subscription signup (from a contact-form section in
 * "subscription" mode) into the same popup_email_captures list the seller
 * already views for captured contacts. Unlike the welcome-offer capture, no
 * discount code is generated: new rows store an empty code / 0%. On conflict we
 * only refresh the phone and DO NOT touch discount_code/discount_percentage, so
 * a visitor who previously claimed a welcome offer keeps their existing code.
 */
export async function saveSubscriberEmailCapture(
  sellerPubkey: string,
  email: string,
  phone: string | null
): Promise<{ isNew: boolean }> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO popup_email_captures (seller_pubkey, email, phone, discount_code, discount_percentage, source)
       VALUES ($1, $2, $3, '', 0, 'subscription')
       ON CONFLICT (seller_pubkey, email) DO UPDATE SET
         phone = COALESCE(EXCLUDED.phone, popup_email_captures.phone)
       RETURNING (xmax = 0) AS is_new`,
      [sellerPubkey, email.toLowerCase(), phone || null]
    );
    return { isNew: result.rows[0]?.is_new ?? true };
  } catch (error) {
    console.error("Failed to save subscriber email capture:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export interface PopupEmailCaptureRow {
  email: string;
  phone: string | null;
  discount_code: string;
  discount_percentage: number;
  source: string;
  created_at: string;
  times_used: number;
}

export async function getPopupEmailCapturesBySeller(
  sellerPubkey: string
): Promise<PopupEmailCaptureRow[]> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT p.email,
              p.phone,
              p.discount_code,
              p.discount_percentage,
              p.source,
              p.created_at,
              COALESCE(d.times_used, 0) AS times_used
         FROM popup_email_captures p
         LEFT JOIN discount_codes d
           ON d.code = p.discount_code AND d.pubkey = p.seller_pubkey
        WHERE p.seller_pubkey = $1
        ORDER BY p.created_at DESC`,
      [sellerPubkey]
    );
    return result.rows as PopupEmailCaptureRow[];
  } catch (error) {
    logSwallowedDbOutage("Failed to list popup email captures:", error);
    return [];
  } finally {
    if (client) client.release();
  }
}

/** A captured-contact origin the audience can be narrowed to. */
export type SellerAudienceSource = "popup" | "subscription";

/**
 * Resolve the seller's email broadcast audience: distinct lowercased emails of
 * buyers who placed an order with this seller (server-trusted via
 * notification_emails joined to the seller's own message_events) UNION the
 * seller's popup email captures, with anyone on the seller's unsubscribe list
 * removed. Email shape is validated by the caller. Scoped to the seller pubkey
 * so one seller can never reach another seller's audience.
 *
 * Pass `source` to narrow to a single captured-contact origin (popup or
 * subscription); doing so excludes buyers, who have no capture origin.
 */
export async function getSellerAudienceEmails(
  sellerPubkey: string,
  source?: SellerAudienceSource
): Promise<string[]> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    // When a specific captured-contact source is requested (popup vs
    // subscription), scope strictly to popup_email_captures of that source and
    // DROP the buyers union: buyers come from orders, not a capture form, so
    // they carry no popup/subscription origin and must not leak into a
    // source-targeted send. With no source the audience is the full set
    // (buyers UNION every captured contact), preserving the original behavior.
    const result = source
      ? await client.query(
          `SELECT email FROM (
             SELECT DISTINCT lower(p.email) AS email
               FROM popup_email_captures p
              WHERE p.seller_pubkey = $1
                AND p.source = $2
                AND p.email IS NOT NULL
           ) sub
           WHERE sub.email NOT IN (
             SELECT lower(email) FROM email_unsubscribes
              WHERE seller_pubkey = $1
           )
           -- Account-global provider suppressions (hard bounces / spam
           -- reports): a dead address stays excluded even for sellers who
           -- captured it after the suppression sync recorded it.
           AND sub.email NOT IN (SELECT email FROM sendgrid_suppressed_emails)`,
          [sellerPubkey, source]
        )
      : await client.query(
          `SELECT email FROM (
             SELECT DISTINCT lower(ne.email) AS email
               FROM notification_emails ne
               INNER JOIN message_events me ON ne.order_id = me.order_id
              WHERE ne.role = 'buyer'
                AND me.pubkey = $1
                AND ne.email IS NOT NULL
             UNION
             SELECT DISTINCT lower(p.email) AS email
               FROM popup_email_captures p
              WHERE p.seller_pubkey = $1
                AND p.email IS NOT NULL
           ) sub
           WHERE sub.email NOT IN (
             SELECT lower(email) FROM email_unsubscribes
              WHERE seller_pubkey = $1
           )
           AND sub.email NOT IN (SELECT email FROM sendgrid_suppressed_emails)`,
          [sellerPubkey]
        );
    return result.rows
      .map((row) => (typeof row.email === "string" ? row.email.trim() : ""))
      .filter((email) => email.length > 0);
  } catch (error) {
    logSwallowedDbOutage("Failed to resolve seller audience emails:", error);
    return [];
  } finally {
    if (client) client.release();
  }
}

/** Why an email_unsubscribes row exists. */
export type EmailUnsubscribeReason =
  | "user" // the contact clicked unsubscribe
  | "suppressed"; // the provider rejected the address as undeliverable

/**
 * Record a per-seller marketing unsubscribe. Idempotent (PK conflict no-ops).
 * `reason` distinguishes a deliberate opt-out from an automatic dead-address
 * suppression so the seller can tell them apart later. On conflict the
 * ORIGINAL reason is kept: a 'user' opt-out must never be silently rewritten
 * to 'suppressed' (or vice versa) by whichever write lands second.
 */
export async function unsubscribeSellerEmail(
  sellerPubkey: string,
  email: string,
  reason: EmailUnsubscribeReason = "user"
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `INSERT INTO email_unsubscribes (seller_pubkey, email, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (seller_pubkey, email) DO NOTHING`,
      [sellerPubkey, normalized, reason]
    );
    return true;
  } catch (error) {
    logSwallowedDbOutage("Failed to record email unsubscribe:", error);
    return false;
  } finally {
    if (client) client.release();
  }
}

/**
 * Cache addresses SendGrid has placed on its suppression lists (account-
 * global). Idempotent (PK conflict no-ops). This cache is what lets audience
 * queries exclude a dead address even for sellers who capture it AFTER the
 * sync ran. Returns rows newly written, or null on DB error.
 */
export async function recordSendGridSuppressedEmails(
  entries: { email: string; list: string }[]
): Promise<number | null> {
  const seen = new Map<string, string>();
  for (const e of entries) {
    const email =
      typeof e?.email === "string" ? e.email.trim().toLowerCase() : "";
    if (email && !seen.has(email)) seen.set(email, e.list || "unknown");
  }
  if (seen.size === 0) return 0;
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    let inserted = 0;
    for (const [email, list] of seen) {
      const result = await client.query(
        `INSERT INTO sendgrid_suppressed_emails (email, list)
         VALUES ($1, $2)
         ON CONFLICT (email) DO NOTHING`,
        [email, list]
      );
      inserted += result.rowCount ?? 0;
    }
    return inserted;
  } catch (error) {
    logSwallowedDbOutage("Failed to cache SendGrid suppressed emails:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Bulk-suppress provider-reported dead addresses (SendGrid hard bounces /
 * spam reports) for EVERY seller whose audience contains them. SendGrid's
 * suppression lists are account-global, not per-seller, so a bounced address
 * is mapped to sellers via the SAME sources getSellerAudienceEmails reads
 * (buyer notification_emails joined to the seller's message_events UNION the
 * seller's popup captures) — addresses nobody would email are ignored.
 *
 * Idempotent: ON CONFLICT keeps the ORIGINAL reason, so a 'user' opt-out is
 * never rewritten to 'suppressed'. Per-email statements (no array binding)
 * keep this portable across pg-mem and let one bad row not fail the batch.
 * Returns the number of (seller, email) rows newly written, or null on DB
 * error (fail loud to the caller — a sync must not advance its watermark).
 */
export async function suppressDeadAudienceEmails(
  emails: string[]
): Promise<number | null> {
  const normalized = Array.from(
    new Set(
      emails
        .map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
        .filter((e) => e.length > 0)
    )
  );
  if (normalized.length === 0) return 0;
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    let inserted = 0;
    for (const email of normalized) {
      const result = await client.query(
        `INSERT INTO email_unsubscribes (seller_pubkey, email, reason)
         SELECT DISTINCT sub.seller_pubkey, sub.email, 'suppressed'
           FROM (
             SELECT me.pubkey AS seller_pubkey, lower(ne.email) AS email
               FROM notification_emails ne
               INNER JOIN message_events me ON ne.order_id = me.order_id
              WHERE ne.role = 'buyer'
                AND ne.email IS NOT NULL
             UNION
             SELECT p.seller_pubkey, lower(p.email)
               FROM popup_email_captures p
              WHERE p.email IS NOT NULL
           ) sub
          WHERE sub.email = $1
         ON CONFLICT (seller_pubkey, email) DO NOTHING`,
        [email]
      );
      inserted += result.rowCount ?? 0;
    }
    return inserted;
  } catch (error) {
    logSwallowedDbOutage("Failed to suppress dead audience emails:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Per-seller breakdown of WHY contacts left the email audience: how many
 * deliberately unsubscribed vs how many were auto-suppressed as dead
 * addresses. Returns null on DB error (fail loud to the caller — an
 * audience-stats view must not render zeros during an outage).
 */
export async function getSellerEmailUnsubscribeCounts(
  sellerPubkey: string
): Promise<{ unsubscribed: number; suppressed: number } | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT reason, COUNT(*)::int AS count
         FROM email_unsubscribes
        WHERE seller_pubkey = $1
        GROUP BY reason`,
      [sellerPubkey]
    );
    let unsubscribed = 0;
    let suppressed = 0;
    for (const row of result.rows) {
      if (row.reason === "suppressed") suppressed = row.count;
      else unsubscribed += row.count; // 'user' + any legacy value
    }
    return { unsubscribed, suppressed };
  } catch (error) {
    logSwallowedDbOutage("Failed to load email unsubscribe counts:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/** True if `email` has unsubscribed from `sellerPubkey`'s broadcasts. */
export async function isSellerEmailUnsubscribed(
  sellerPubkey: string,
  email: string
): Promise<boolean> {
  // Fail-open callers (unsubscribe pages, preference UIs) treat "unknown" as
  // "not suppressed". Fail-CLOSED callers (broadcast claim paths) must use
  // the strict variant so a DB outage can never be read as "safe to send".
  return (await isSellerEmailUnsubscribedStrict(sellerPubkey, email)) ?? false;
}

/**
 * Strict variant of isSellerEmailUnsubscribed for fail-CLOSED callers:
 * returns null on a DB error so "suppression state unknown" is never
 * indistinguishable from "not suppressed".
 */
export async function isSellerEmailUnsubscribedStrict(
  sellerPubkey: string,
  email: string
): Promise<boolean | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT 1 FROM email_unsubscribes
        WHERE seller_pubkey = $1 AND email = $2 LIMIT 1`,
      [sellerPubkey, normalized]
    );
    return result.rows.length > 0;
  } catch (error) {
    logSwallowedDbOutage("Failed to check email unsubscribe:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Atomically claim the right to broadcast a specific published blog-post
 * version. Returns true only if THIS call created the ledger row, so the
 * caller can gate the actual send on a single winner even under double-click /
 * retry. Returns false if already claimed, or null if the claim could not be
 * recorded (DB error) — the caller must fail closed and NOT send on null.
 */
export async function claimBlogBroadcast(
  pubkey: string,
  dTag: string,
  eventId: string,
  audienceSource?: SellerAudienceSource
): Promise<boolean | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    // One claim per (published version, audience segment): a post can be
    // emailed once to popup contacts, once to subscription contacts, and once
    // to the full audience ('all' — the default on pre-segment rows).
    const result = await client.query(
      `INSERT INTO blog_email_broadcasts (pubkey, d_tag, event_id, audience_source)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (pubkey, d_tag, event_id, audience_source) DO NOTHING
       RETURNING id`,
      [pubkey, dTag, eventId, audienceSource ?? "all"]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    logSwallowedDbOutage("Failed to claim blog broadcast:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Release a previously-claimed blog broadcast so it can be retried. Only safe
 * to call when ZERO emails were actually sent (e.g. a transient SendGrid
 * outage), otherwise a retry would re-deliver to recipients who already got it.
 */
export async function releaseBlogBroadcast(
  pubkey: string,
  dTag: string,
  eventId: string,
  audienceSource?: SellerAudienceSource
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM blog_email_broadcasts
        WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3
          AND audience_source = $4`,
      [pubkey, dTag, eventId, audienceSource ?? "all"]
    );
  } catch (error) {
    console.error("Failed to release blog broadcast claim:", error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Which audience segments already hold a broadcast claim for this published
 * version ('all' and/or 'popup'/'subscription'). Drives cross-segment dedup:
 * a full-audience send subtracts already-emailed segments, and a segment send
 * after a full send has nobody new to reach. null on DB error (fail closed,
 * same as a failed claim).
 */
export async function getBlogBroadcastSegments(
  pubkey: string,
  dTag: string,
  eventId: string
): Promise<string[] | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT audience_source FROM blog_email_broadcasts
        WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3`,
      [pubkey, dTag, eventId]
    );
    return result.rows.map((row) => row.audience_source as string);
  } catch (error) {
    logSwallowedDbOutage("Failed to read blog broadcast segments:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Emails already claimed for delivery of this published version, across ALL
 * segment sends. A full-audience send subtracts exactly this set — current
 * segment membership is NOT a safe substitute because a capture's source is
 * mutable (subscription -> popup on a later welcome-offer claim), which would
 * let a membership-based exclusion re-email the contact after the flip.
 * null on DB error (fail closed, same as a failed claim).
 */
export async function getBlogBroadcastRecipients(
  pubkey: string,
  dTag: string,
  eventId: string
): Promise<string[] | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT email FROM blog_email_broadcast_recipients
        WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3`,
      [pubkey, dTag, eventId]
    );
    return result.rows.map((row) => row.email as string);
  } catch (error) {
    logSwallowedDbOutage("Failed to read blog broadcast recipients:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Atomically claim delivery of one published version to one recipient. true =
 * this send owns the delivery and must email them; false = another send
 * (any segment, or a concurrent one) already claimed/delivered — skip. This
 * per-recipient claim is what makes concurrent full + segment sends safe.
 * null on DB error (treated as a send failure, never a silent skip).
 */
export async function claimBlogBroadcastRecipient(
  pubkey: string,
  dTag: string,
  eventId: string,
  email: string
): Promise<boolean | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO blog_email_broadcast_recipients (pubkey, d_tag, event_id, email)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (pubkey, d_tag, event_id, email) DO NOTHING
       RETURNING email`,
      [pubkey, dTag, eventId, email]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    logSwallowedDbOutage("Failed to claim blog broadcast recipient:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Release a recipient claim after that recipient's send FAILED, so a retry
 * can re-attempt delivery. Only safe for a recipient that was not emailed.
 */
export async function releaseBlogBroadcastRecipient(
  pubkey: string,
  dTag: string,
  eventId: string,
  email: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM blog_email_broadcast_recipients
        WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3 AND email = $4`,
      [pubkey, dTag, eventId, email]
    );
  } catch (error) {
    console.error("Failed to release blog broadcast recipient:", error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Release a one-time broadcast claim so it can be retried. Only safe when
 * ZERO emails were actually sent (e.g. a provider outage); the content-keyed
 * recipient ledger is what blocks any duplicate delivery on the retry.
 */
export async function releaseOneTimeBroadcast(
  pubkey: string,
  claimKey: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM one_time_broadcast_claims
        WHERE pubkey = $1 AND claim_key = $2`,
      [pubkey, claimKey]
    );
  } catch (error) {
    console.error("Failed to release one-time broadcast:", error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Immutable per-claim delivery ledger for one-time broadcasts. Returns the
 * emailed addresses, or null on DB error so callers fail closed.
 */
export async function getOneTimeBroadcastRecipients(
  pubkey: string,
  claimKey: string
): Promise<string[] | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT email FROM one_time_broadcast_recipients
        WHERE pubkey = $1 AND claim_key = $2`,
      [pubkey, claimKey]
    );
    return result.rows.map((row) => row.email as string);
  } catch (error) {
    logSwallowedDbOutage("Failed to get one-time broadcast recipients:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Atomically claim delivery of a one-time broadcast to one recipient. Returns
 * true when this caller owns the delivery, false when another send already
 * claimed it, and null on DB error (state unknown — caller must NOT retry
 * this recipient, preserving at-most-once delivery).
 */
export async function claimOneTimeBroadcastRecipient(
  pubkey: string,
  claimKey: string,
  email: string
): Promise<boolean | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO one_time_broadcast_recipients (pubkey, claim_key, email)
       VALUES ($1, $2, $3)
       ON CONFLICT (pubkey, claim_key, email) DO NOTHING
       RETURNING email`,
      [pubkey, claimKey, email.toLowerCase()]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to claim one-time broadcast recipient:",
      error
    );
    return null;
  } finally {
    if (client) client.release();
  }
}

/**
 * Free a recipient claim after a FAILED delivery so a retry can re-attempt.
 */
export async function releaseOneTimeBroadcastRecipient(
  pubkey: string,
  claimKey: string,
  email: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM one_time_broadcast_recipients
        WHERE pubkey = $1 AND claim_key = $2 AND email = $3`,
      [pubkey, claimKey, email.toLowerCase()]
    );
  } catch (error) {
    console.error("Failed to release one-time broadcast recipient:", error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Retention sweep for one-time broadcast claim + recipient rows. A claim row
 * only influences the daily cap for 24h and a legitimate retry/resume lands
 * within days, so rows past `maxAgeMs` (default 30 days) are dead weight that
 * slows the cap COUNT in claimOneTimeBroadcastWithCap. Recipient rows are
 * keyed by content and outlive their claim on the all-failed release path
 * (orphaned by design), so they are swept by age on the same window. Throws
 * on DB error; callers decide whether that is loud (cron) or logged (inline
 * throttled sweep).
 */
export async function pruneOneTimeBroadcastClaims(
  maxAgeMs: number = 30 * 24 * 60 * 60 * 1000
): Promise<{ prunedClaims: number; prunedRecipients: number }> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const cutoff = new Date(Date.now() - maxAgeMs);
    const claims = await client.query(
      `DELETE FROM one_time_broadcast_claims WHERE created_at < $1`,
      [cutoff]
    );
    const recipients = await client.query(
      `DELETE FROM one_time_broadcast_recipients WHERE created_at < $1`,
      [cutoff]
    );
    return {
      prunedClaims: claims.rowCount ?? 0,
      prunedRecipients: recipients.rowCount ?? 0,
    };
  } finally {
    if (client) client.release();
  }
}

// Throttled, fire-and-forget sweep so the tables stay bounded even when the
// external cleanup cron is not configured. Runs at most once per interval per
// instance; failures are logged and retried on a later claim.
const ONE_TIME_BROADCAST_PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastOneTimeBroadcastPruneAt = 0;

function pruneOneTimeBroadcastClaimsThrottled(): void {
  const now = Date.now();
  if (now - lastOneTimeBroadcastPruneAt < ONE_TIME_BROADCAST_PRUNE_INTERVAL_MS)
    return;
  lastOneTimeBroadcastPruneAt = now;
  pruneOneTimeBroadcastClaims().catch((err) => {
    console.warn("pruneOneTimeBroadcastClaims failed:", err);
  });
}

/**
 * Atomically claim a one-time broadcast/test email while enforcing the daily
 * cap in the SAME statement (count and insert can't drift apart across
 * concurrent callers). Returns:
 *  - "claimed": this call created the claim
 *  - "exists":  the claim already existed (a retry — resume semantics)
 *  - "limit":   the daily cap for claim keys under keyPrefix is reached
 *  - null:      DB error (callers fail closed)
 */
export async function claimOneTimeBroadcastWithCap(
  pubkey: string,
  claimKey: string,
  contentKey: string,
  dailyLimit: number,
  keyPrefix: string
): Promise<"claimed" | "exists" | "mismatch" | "limit" | null> {
  const dbPool = getDbPool();
  let client;
  try {
    // Best-effort retention sweep (own connection; never blocks the claim).
    pruneOneTimeBroadcastClaimsThrottled();
    client = await dbPool.connect();
    await client.query("BEGIN");
    // Serialize claim+cap per (seller, prefix): without this lock, concurrent
    // distinct-key claims under READ COMMITTED could all observe a below-cap
    // count and all insert, blowing the daily cap.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `one-time-broadcast:${pubkey}:${keyPrefix}`,
    ]);
    const existing = await client.query(
      `SELECT content_key FROM one_time_broadcast_claims
        WHERE pubkey = $1 AND claim_key = $2`,
      [pubkey, claimKey]
    );
    let outcome: "claimed" | "exists" | "mismatch" | "limit";
    if ((existing.rowCount ?? 0) > 0) {
      // A reused claim key must carry the SAME content; otherwise one old
      // key could send unlimited distinct broadcasts around the daily cap.
      const stored = existing.rows[0].content_key as string | null;
      outcome = stored && stored !== contentKey ? "mismatch" : "exists";
    } else {
      const count = await client.query(
        `SELECT COUNT(*)::int AS c FROM one_time_broadcast_claims
          WHERE pubkey = $1
            AND created_at > NOW() - INTERVAL '24 hours'
            AND claim_key LIKE $2 || '%'`,
        [pubkey, keyPrefix]
      );
      if (Number(count.rows[0]?.c ?? 0) >= dailyLimit) {
        outcome = "limit";
      } else {
        await client.query(
          `INSERT INTO one_time_broadcast_claims (pubkey, claim_key, content_key)
           VALUES ($1, $2, $3)`,
          [pubkey, claimKey, contentKey]
        );
        outcome = "claimed";
      }
    }
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    try {
      if (client) await client.query("ROLLBACK");
    } catch {
      // connection lost; nothing to roll back
    }
    logSwallowedDbOutage("Failed to claim one-time broadcast:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

export interface ScheduledBlogPostRow {
  pubkey: string;
  d_tag: string;
  status: "draft" | "scheduled";
  event_id: string;
  signed_event: NostrEvent;
  scheduled_at: number | null;
  send_as_email: boolean;
  updated_at: number;
  /** How many times the cron has failed to publish/email this post. */
  attempt_count: number;
  /** Last failure reason recorded by the cron (null if none). */
  last_error: string | null;
  /** Epoch seconds of the last failed attempt (null if none). */
  last_attempt_at: number | null;
}

/**
 * Create or replace a draft / scheduled blog post for a seller. Keyed by
 * (pubkey, d_tag) so re-saving the same addressable post overwrites the prior
 * draft/scheduled version. `signedEvent` is the pre-signed kind:30023 event that
 * has NOT been broadcast to relays. Resets `processing_at` so an edit clears any
 * stale cron lock. Returns false on failure.
 */
export async function upsertScheduledBlogPost(params: {
  pubkey: string;
  dTag: string;
  status: "draft" | "scheduled";
  eventId: string;
  signedEvent: unknown;
  scheduledAt: number | null;
  sendAsEmail: boolean;
  title: string;
  summary: string | null;
}): Promise<boolean> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `INSERT INTO scheduled_blog_posts
         (pubkey, d_tag, status, event_id, signed_event, scheduled_at,
          send_as_email, title, summary, processing_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, CURRENT_TIMESTAMP)
       ON CONFLICT (pubkey, d_tag) DO UPDATE SET
         status = EXCLUDED.status,
         event_id = EXCLUDED.event_id,
         signed_event = EXCLUDED.signed_event,
         scheduled_at = EXCLUDED.scheduled_at,
         send_as_email = EXCLUDED.send_as_email,
         title = EXCLUDED.title,
         summary = EXCLUDED.summary,
         processing_at = NULL,
         attempt_count = 0,
         last_error = NULL,
         last_attempt_at = NULL,
         updated_at = CURRENT_TIMESTAMP`,
      [
        params.pubkey,
        params.dTag,
        params.status,
        params.eventId,
        JSON.stringify(params.signedEvent),
        params.scheduledAt,
        params.sendAsEmail,
        params.title,
        params.summary,
      ]
    );
    return true;
  } catch (error) {
    logSwallowedDbOutage("Failed to upsert scheduled blog post:", error);
    return false;
  } finally {
    if (client) client.release();
  }
}

/** Shared row → ScheduledBlogPostRow mapper for list/claim queries. */
function mapScheduledBlogPostRow(row: any): ScheduledBlogPostRow {
  return {
    pubkey: row.pubkey,
    d_tag: row.d_tag,
    status: row.status,
    event_id: row.event_id,
    signed_event:
      typeof row.signed_event === "string"
        ? JSON.parse(row.signed_event)
        : row.signed_event,
    scheduled_at: row.scheduled_at === null ? null : Number(row.scheduled_at),
    send_as_email: !!row.send_as_email,
    updated_at: Number(row.updated_at),
    attempt_count: Number(row.attempt_count ?? 0),
    last_error: row.last_error ?? null,
    last_attempt_at:
      row.last_attempt_at === null || row.last_attempt_at === undefined
        ? null
        : Number(row.last_attempt_at),
  };
}

/** List a seller's drafts + scheduled posts, newest-saved first. */
export async function listScheduledBlogPosts(
  pubkey: string
): Promise<ScheduledBlogPostRow[]> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT pubkey, d_tag, status, event_id, signed_event, scheduled_at,
              send_as_email, EXTRACT(EPOCH FROM updated_at)::bigint AS updated_at,
              attempt_count, last_error, last_attempt_at
         FROM scheduled_blog_posts
        WHERE pubkey = $1
        ORDER BY updated_at DESC`,
      [pubkey]
    );
    return result.rows.map(mapScheduledBlogPostRow);
  } catch (error) {
    logSwallowedDbOutage("Failed to list scheduled blog posts:", error);
    return [];
  } finally {
    if (client) client.release();
  }
}

/** Delete a seller's draft / scheduled post by (pubkey, d_tag). */
export async function deleteScheduledBlogPost(
  pubkey: string,
  dTag: string
): Promise<boolean> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `DELETE FROM scheduled_blog_posts WHERE pubkey = $1 AND d_tag = $2`,
      [pubkey, dTag]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    logSwallowedDbOutage("Failed to delete scheduled blog post:", error);
    return false;
  } finally {
    if (client) client.release();
  }
}

/**
 * Atomically claim due scheduled posts for publishing. Picks rows that are
 * `scheduled`, past their `scheduled_at`, and not already being processed within
 * the staleness window — stamping `processing_at` so a second concurrent cron
 * tick skips them (FOR UPDATE SKIP LOCKED). A claimed row is published exactly
 * once by the winner; on failure the caller releases the claim for a later tick.
 */
export async function claimDueScheduledBlogPosts(
  nowEpoch: number,
  limit = 20,
  staleSeconds = 5 * 60
): Promise<ScheduledBlogPostRow[]> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `UPDATE scheduled_blog_posts SET processing_at = $1
        WHERE id IN (
          SELECT id FROM scheduled_blog_posts
           WHERE status = 'scheduled'
             AND scheduled_at IS NOT NULL
             AND scheduled_at <= $1
             AND (processing_at IS NULL OR processing_at < $2)
           ORDER BY scheduled_at ASC
           LIMIT $3
           FOR UPDATE SKIP LOCKED
        )
        RETURNING pubkey, d_tag, status, event_id, signed_event, scheduled_at,
                  send_as_email, EXTRACT(EPOCH FROM updated_at)::bigint AS updated_at,
                  attempt_count, last_error, last_attempt_at`,
      [nowEpoch, nowEpoch - staleSeconds, limit]
    );
    return result.rows.map(mapScheduledBlogPostRow);
  } catch (error) {
    logSwallowedDbOutage("Failed to claim due scheduled blog posts:", error);
    return [];
  } finally {
    if (client) client.release();
  }
}

/**
 * Delete a scheduled post after it has been successfully published, but only if
 * the stored version still matches the one we published (event_id). If the
 * seller re-saved a newer version meanwhile, leave it for the next tick.
 */
export async function deletePublishedScheduledBlogPost(
  pubkey: string,
  dTag: string,
  eventId: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM scheduled_blog_posts
        WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3`,
      [pubkey, dTag, eventId]
    );
  } catch (error) {
    console.error("Failed to delete published scheduled blog post:", error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Release a cron claim (clear processing_at) so the post is retried later.
 *
 * When `failure` is provided the attempt is recorded for seller visibility:
 * attempt_count is incremented, last_error is stored (truncated), and
 * last_attempt_at is stamped — matched on event_id so a seller re-save (which
 * resets these to 0/NULL with a new event_id) is never clobbered. Omitting
 * `failure` just clears the lock without touching the retry counters.
 */
export async function releaseScheduledBlogPostClaim(
  pubkey: string,
  dTag: string,
  eventId: string,
  failure?: { error: string; at: number }
): Promise<void> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    if (failure) {
      await client.query(
        `UPDATE scheduled_blog_posts
            SET processing_at = NULL,
                attempt_count = attempt_count + 1,
                last_error = $4,
                last_attempt_at = $5
          WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3`,
        [pubkey, dTag, eventId, failure.error.slice(0, 500), failure.at]
      );
    } else {
      await client.query(
        `UPDATE scheduled_blog_posts SET processing_at = NULL
          WHERE pubkey = $1 AND d_tag = $2 AND event_id = $3`,
        [pubkey, dTag, eventId]
      );
    }
  } catch (error) {
    console.error("Failed to release scheduled blog post claim:", error);
  } finally {
    if (client) client.release();
  }
}

export async function getPopupEmailCapture(
  sellerPubkey: string,
  email: string
): Promise<{ discount_code: string; discount_percentage: number } | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT discount_code, discount_percentage FROM popup_email_captures WHERE seller_pubkey = $1 AND email = $2`,
      [sellerPubkey, email.toLowerCase()]
    );
    return result.rows.length > 0 ? result.rows[0] : null;
  } catch (error) {
    logSwallowedDbOutage("Failed to get popup email capture:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

// Lookup an existing popup capture by phone number so the welcome-code
// endpoint can also block buyers who already redeemed using the same phone
// (even if they enter a different email address). Returns null on miss or
// query error so callers can fail open and still validate by email.
export async function getPopupEmailCaptureByPhone(
  sellerPubkey: string,
  phone: string
): Promise<{ discount_code: string; discount_percentage: number } | null> {
  const dbPool = getDbPool();
  let client;
  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT discount_code, discount_percentage FROM popup_email_captures WHERE seller_pubkey = $1 AND phone = $2 LIMIT 1`,
      [sellerPubkey, phone]
    );
    return result.rows.length > 0 ? result.rows[0] : null;
  } catch (error) {
    logSwallowedDbOutage("Failed to get popup email capture by phone:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

// Get Stripe Connect account by pubkey
export async function getStripeConnectAccount(pubkey: string): Promise<{
  stripe_account_id: string;
  onboarding_complete: boolean;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  tax_enabled: boolean;
  account_type: "express" | "standard";
} | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT stripe_account_id, onboarding_complete, charges_enabled, payouts_enabled, COALESCE(tax_enabled, TRUE) AS tax_enabled, COALESCE(account_type, 'express') AS account_type FROM stripe_connect_accounts WHERE pubkey = $1`,
      [pubkey]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    // Rethrow: payment/webhook callers must be able to tell a transient DB
    // outage (500 + retry, fail closed) apart from a genuinely missing
    // account (null). Callers that prefer null-on-error catch explicitly.
    console.error("Failed to get Stripe Connect account:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// The seller's shipping origin (Settings → Shipping), used as the fallback
// address when creating a Stripe Terminal location for Tap to Pay.
export async function getSellerShippingOrigin(pubkey: string): Promise<{
  from_name: string | null;
  from_company: string | null;
  from_street1: string | null;
  from_city: string | null;
  from_state: string | null;
  from_zip: string | null;
  from_country: string | null;
} | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT from_name, from_company, from_street1, from_city, from_state, from_zip, from_country FROM shipping_defaults WHERE pubkey = $1`,
      [pubkey]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    // Rethrow, same contract as getStripeConnectAccount: the payment path
    // must tell a DB outage apart from a genuinely missing row.
    console.error("Failed to get seller shipping origin:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

/**
 * List every Stripe Connect account row. Operator-tooling only (the Apple Pay
 * payment-method-domain sweep) — a platform-wide listing has no request-time
 * caller. Rethrows so a sweep fails loudly on a DB outage instead of
 * reporting a false "all clear" off zero rows.
 */
export async function listStripeConnectAccounts(): Promise<
  Array<{ pubkey: string; stripe_account_id: string }>
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT pubkey, stripe_account_id FROM stripe_connect_accounts`
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to list Stripe Connect accounts:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Toggle whether a seller collects sales tax (Stripe Tax) at checkout.
export async function setStripeTaxEnabled(
  pubkey: string,
  taxEnabled: boolean
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `UPDATE stripe_connect_accounts SET tax_enabled = $2, updated_at = CURRENT_TIMESTAMP WHERE pubkey = $1`,
      [pubkey, taxEnabled]
    );
  } catch (error) {
    console.error("Failed to set Stripe tax_enabled:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Remove a seller's Stripe Connect link from Self-sown. This only unlinks the
// account in our database (so the seller can connect a different one); it does
// NOT delete or close the account at Stripe, which may still hold a balance or
// pending payouts. Returns whether a row was actually removed.
export async function disconnectStripeConnectAccount(
  pubkey: string
): Promise<boolean> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `DELETE FROM stripe_connect_accounts WHERE pubkey = $1`,
      [pubkey]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    console.error("Failed to disconnect Stripe Connect account:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Create or update Stripe Connect account
export async function upsertStripeConnectAccount(
  pubkey: string,
  stripeAccountId: string,
  onboardingComplete: boolean = false,
  chargesEnabled: boolean = false,
  payoutsEnabled: boolean = false,
  // Only pass when CREATING/replacing the linkage (express creation, standard
  // OAuth callback). Status refresh callers omit it so the existing type is
  // preserved (COALESCE below).
  accountType?: "express" | "standard"
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `INSERT INTO stripe_connect_accounts (pubkey, stripe_account_id, onboarding_complete, charges_enabled, payouts_enabled, account_type, updated_at)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'express'), CURRENT_TIMESTAMP)
       ON CONFLICT (pubkey) DO UPDATE SET
         stripe_account_id = EXCLUDED.stripe_account_id,
         onboarding_complete = EXCLUDED.onboarding_complete,
         charges_enabled = EXCLUDED.charges_enabled,
         payouts_enabled = EXCLUDED.payouts_enabled,
         account_type = COALESCE($6, stripe_connect_accounts.account_type),
         updated_at = CURRENT_TIMESTAMP`,
      [
        pubkey,
        stripeAccountId,
        onboardingComplete,
        chargesEnabled,
        payoutsEnabled,
        accountType ?? null,
      ] as any[]
    );
  } catch (error) {
    console.error("Failed to upsert Stripe Connect account:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Mirror Stripe's account.updated flags into the cached seller row so stale
// charges_enabled/payouts_enabled can't green-light transfers Stripe would
// reject. Matches on stripe_account_id (not pubkey) because the webhook only
// knows the account id. Returns the matched seller pubkey, or null when the
// account isn't a marketplace seller (e.g. an affiliate or unknown account).
// Throws on DB error: webhook callers must 500 + release the claim so Stripe
// retries rather than silently leaving the cache stale.
export async function syncStripeConnectAccountStateByStripeId(params: {
  stripeAccountId: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}): Promise<string | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `UPDATE stripe_connect_accounts
          SET charges_enabled = $2,
              payouts_enabled = $3,
              onboarding_complete = $4,
              updated_at = CURRENT_TIMESTAMP
        WHERE stripe_account_id = $1
        RETURNING pubkey`,
      [
        params.stripeAccountId,
        params.chargesEnabled,
        params.payoutsEnabled,
        // onboarding_complete mirrors details_submitted alone, matching the
        // account-status.ts refresh path and initial Connect persistence —
        // capability flags are tracked independently for payment gating.
        params.detailsSubmitted,
      ]
    );
    return (result.rows[0]?.pubkey as string | undefined) ?? null;
  } catch (error) {
    console.error("Failed to sync Stripe Connect account state:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// account.application.deauthorized: the seller revoked our OAuth grant, so
// every cached capability flag is now false. The row (and stripe_account_id)
// is retained for audit, mirroring the affiliate deauthorization pattern.
// Returns the matched seller pubkey, or null when no seller row owns the
// account. Throws on DB error so the webhook 500s and Stripe retries.
export async function markStripeConnectDeauthorizedByStripeId(
  stripeAccountId: string
): Promise<string | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `UPDATE stripe_connect_accounts
          SET charges_enabled = FALSE,
              payouts_enabled = FALSE,
              onboarding_complete = FALSE,
              updated_at = CURRENT_TIMESTAMP
        WHERE stripe_account_id = $1
        RETURNING pubkey`,
      [stripeAccountId]
    );
    return (result.rows[0]?.pubkey as string | undefined) ?? null;
  } catch (error) {
    console.error("Failed to mark Stripe Connect account deauthorized:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Save notification email for a buyer (per order) or seller (per pubkey)
export async function saveNotificationEmail(
  email: string,
  role: "buyer" | "seller",
  pubkey?: string,
  orderId?: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();

    if (role === "seller" && pubkey) {
      const sellerQuery = `INSERT INTO notification_emails (pubkey, email, role, updated_at)
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
         ON CONFLICT (pubkey) WHERE role = 'seller'
         DO UPDATE SET email = EXCLUDED.email, updated_at = CURRENT_TIMESTAMP`;
      await client.query(sellerQuery, [pubkey, email, role]);
    } else if (role === "buyer" && orderId) {
      const buyerQuery = `INSERT INTO notification_emails (pubkey, email, role, order_id, updated_at)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
         ON CONFLICT (order_id) WHERE role = 'buyer'
         DO UPDATE SET email = EXCLUDED.email, pubkey = EXCLUDED.pubkey, updated_at = CURRENT_TIMESTAMP`;
      const pubkeyValue: string = pubkey || "";
      await client.query(buyerQuery, [pubkeyValue, email, role, orderId]);
    }
  } catch (error) {
    console.error("Failed to save notification email:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Get notification email for a seller by pubkey
export async function getSellerNotificationEmail(
  pubkey: string
): Promise<string | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT email FROM notification_emails WHERE pubkey = $1 AND role = 'seller' ORDER BY updated_at DESC LIMIT 1`,
      [pubkey]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0].email;
  } catch (error) {
    // Rethrow: null must mean "genuinely no email on file", never a DB
    // outage. Callers that want to degrade on error catch explicitly.
    console.error("Failed to get seller notification email:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Get buyer notification email for a specific order
export async function getBuyerNotificationEmail(
  orderId: string
): Promise<string | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT email FROM notification_emails WHERE order_id = $1 AND role = 'buyer' ORDER BY updated_at DESC LIMIT 1`,
      [orderId]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0].email;
  } catch (error) {
    // Rethrow: null must mean "genuinely no email on file", never a DB
    // outage. Callers that want to degrade on error catch explicitly.
    console.error("Failed to get buyer notification email:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getUserAuthEmail(pubkey: string): Promise<string | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();

    const tableCheck = await client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('email_auth', 'oauth_auth')`
    );
    const existingTables = new Set(
      tableCheck.rows.map((r: { table_name: string }) => r.table_name)
    );

    if (existingTables.has("email_auth")) {
      const result = await client.query(
        `SELECT email FROM email_auth WHERE pubkey = $1 LIMIT 1`,
        [pubkey]
      );
      if (result.rows.length > 0) return result.rows[0].email;
    }

    if (existingTables.has("oauth_auth")) {
      const result = await client.query(
        `SELECT email FROM oauth_auth WHERE pubkey = $1 LIMIT 1`,
        [pubkey]
      );
      if (result.rows.length > 0) return result.rows[0].email;
    }

    return null;
  } catch (error) {
    // Rethrow: null must mean "genuinely no email on file", never a DB
    // outage. Callers that want to degrade on error catch explicitly.
    console.error("Failed to get user auth email:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export interface SubscriptionRecord {
  id: number;
  stripe_subscription_id: string;
  stripe_customer_id: string;
  buyer_pubkey: string | null;
  buyer_email: string;
  seller_pubkey: string;
  product_event_id: string;
  product_title: string | null;
  connected_account_id: string | null;
  quantity: number;
  variant_info: any;
  frequency: string;
  discount_percent: number;
  base_price: number;
  subscription_price: number;
  currency: string;
  shipping_address: any;
  status: string;
  next_billing_date: string | null;
  next_shipping_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionNotificationRecord {
  id: number;
  subscription_id: number;
  type: string;
  sent_at: string;
  method: string;
}

export async function createSubscription(data: {
  stripe_subscription_id: string;
  stripe_customer_id: string;
  buyer_pubkey?: string | null;
  buyer_email: string;
  seller_pubkey: string;
  product_event_id: string;
  product_title?: string | null;
  connected_account_id?: string | null;
  quantity?: number;
  variant_info?: any;
  frequency: string;
  discount_percent: number;
  base_price: number;
  subscription_price: number;
  currency?: string;
  shipping_address?: any;
  status?: string;
  next_billing_date?: Date | null;
  next_shipping_date?: Date | null;
}): Promise<SubscriptionRecord> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO subscriptions (
        stripe_subscription_id, stripe_customer_id, buyer_pubkey, buyer_email,
        seller_pubkey, product_event_id, product_title, connected_account_id,
        quantity, variant_info, frequency,
        discount_percent, base_price, subscription_price, currency,
        shipping_address, status, next_billing_date, next_shipping_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      -- Multi-line subscriptions share one stripe_subscription_id across
      -- per-item rows; a buyer retry re-runs these inserts after the Stripe
      -- subscription already exists, so a duplicate per-item row must be a
      -- no-op (DO NOTHING), never a 500 that tempts another retry.
      ON CONFLICT (stripe_subscription_id, product_event_id) DO NOTHING
      RETURNING *`,
      [
        data.stripe_subscription_id,
        data.stripe_customer_id,
        data.buyer_pubkey || null,
        data.buyer_email,
        data.seller_pubkey,
        data.product_event_id,
        data.product_title || null,
        data.connected_account_id || null,
        data.quantity || 1,
        data.variant_info ? JSON.stringify(data.variant_info) : null,
        data.frequency,
        data.discount_percent,
        data.base_price,
        data.subscription_price,
        data.currency || "usd",
        data.shipping_address ? JSON.stringify(data.shipping_address) : null,
        data.status || "active",
        data.next_billing_date || null,
        data.next_shipping_date || null,
      ] as any[]
    );
    return result.rows[0];
  } catch (error) {
    console.error("Failed to create subscription:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// A multi-seller recurring cart persists ONE row per recurring item under a
// single Stripe subscription id, so readers must expect multiple rows.
export async function getSubscriptionsByStripeId(
  stripeSubscriptionId: string
): Promise<SubscriptionRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM subscriptions WHERE stripe_subscription_id = $1 ORDER BY id`,
      [stripeSubscriptionId]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get subscriptions:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getSubscriptionByStripeId(
  stripeSubscriptionId: string
): Promise<SubscriptionRecord | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    // ORDER BY id keeps the single-row view deterministic when several
    // per-item rows share the id (multi-line carts).
    const result = await client.query(
      `SELECT * FROM subscriptions WHERE stripe_subscription_id = $1 ORDER BY id`,
      [stripeSubscriptionId]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    // Rethrow so callers can distinguish "no such row" (null) from a
    // transient DB failure. Swallowing the error as null made webhook
    // handlers treat a DB hiccup as a missing subscription — silently
    // dropping a paid renewal with no Stripe retry.
    console.error("Failed to get subscription:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getSubscriptionById(
  id: number
): Promise<SubscriptionRecord | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM subscriptions WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    // Rethrow so callers can distinguish "no such row" (null) from a
    // transient DB failure instead of reporting an outage as "not found".
    console.error("Failed to get subscription by id:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

/**
 * One-time backfill support: legacy rows (created before connected_account_id
 * existed) have NULL there. Rethrows — an operator-run backfill must fail
 * loudly rather than silently skip rows.
 */
export async function listSubscriptionsMissingConnectedAccount(): Promise<
  Array<{ stripe_subscription_id: string; seller_pubkey: string }>
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT stripe_subscription_id, seller_pubkey FROM subscriptions WHERE connected_account_id IS NULL`
    );
    return result.rows;
  } catch (error) {
    console.error(
      "Failed to list subscriptions missing connected account:",
      error
    );
    throw error;
  } finally {
    if (client) client.release();
  }
}

/**
 * Stamp a verified Connect account onto a legacy subscription row. The
 * WHERE clause re-checks connected_account_id IS NULL so a concurrent
 * creator/backfill can never overwrite an already-stamped row. Returns
 * whether the row was actually stamped. Rethrows — see above.
 */
export async function stampSubscriptionConnectedAccount(
  stripeSubscriptionId: string,
  accountId: string
): Promise<boolean> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `UPDATE subscriptions SET connected_account_id = $2 WHERE stripe_subscription_id = $1 AND connected_account_id IS NULL`,
      [stripeSubscriptionId, accountId]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    console.error("Failed to stamp subscription connected account:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getSubscriptionsByBuyerPubkey(
  buyerPubkey: string
): Promise<SubscriptionRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM subscriptions WHERE buyer_pubkey = $1 ORDER BY created_at DESC`,
      [buyerPubkey]
    );
    return result.rows;
  } catch (error) {
    // Rethrow so callers can distinguish "no rows" ([]) from a transient DB
    // failure instead of showing an empty list during an outage.
    console.error("Failed to get subscriptions by buyer pubkey:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getSubscriptionsByBuyerEmail(
  buyerEmail: string
): Promise<SubscriptionRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM subscriptions WHERE buyer_email = $1 ORDER BY created_at DESC`,
      [buyerEmail]
    );
    return result.rows;
  } catch (error) {
    // Rethrow so callers can distinguish "no rows" ([]) from a transient DB
    // failure instead of showing an empty list during an outage.
    console.error("Failed to get subscriptions by buyer email:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getSubscriptionsBySellerPubkey(
  sellerPubkey: string
): Promise<SubscriptionRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM subscriptions WHERE seller_pubkey = $1 ORDER BY created_at DESC`,
      [sellerPubkey]
    );
    return result.rows;
  } catch (error) {
    // Rethrow so callers can distinguish "no rows" ([]) from a transient DB
    // failure instead of reporting an outage as an empty subscription list
    // (which callers like the MCP tools would surface as "not found").
    console.error("Failed to get subscriptions by seller pubkey:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function updateSubscriptionStatus(
  stripeSubscriptionId: string,
  status: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `UPDATE subscriptions SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE stripe_subscription_id = $2`,
      [status, stripeSubscriptionId]
    );
  } catch (error) {
    console.error("Failed to update subscription status:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function updateSubscriptionShippingAddress(
  stripeSubscriptionId: string,
  shippingAddress: any
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `UPDATE subscriptions SET shipping_address = $1, updated_at = CURRENT_TIMESTAMP WHERE stripe_subscription_id = $2`,
      [JSON.stringify(shippingAddress), stripeSubscriptionId]
    );
  } catch (error) {
    console.error("Failed to update subscription shipping address:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function updateSubscriptionBillingDate(
  stripeSubscriptionId: string,
  nextBillingDate: Date,
  nextShippingDate?: Date
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    if (nextShippingDate) {
      await client.query(
        `UPDATE subscriptions SET next_billing_date = $1, next_shipping_date = $2, updated_at = CURRENT_TIMESTAMP WHERE stripe_subscription_id = $3`,
        [nextBillingDate, nextShippingDate, stripeSubscriptionId] as any[]
      );
    } else {
      await client.query(
        `UPDATE subscriptions SET next_billing_date = $1, updated_at = CURRENT_TIMESTAMP WHERE stripe_subscription_id = $2`,
        [nextBillingDate, stripeSubscriptionId] as any[]
      );
    }
  } catch (error) {
    console.error("Failed to update subscription billing date:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function deleteSubscription(
  stripeSubscriptionId: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `DELETE FROM subscriptions WHERE stripe_subscription_id = $1`,
      [stripeSubscriptionId]
    );
  } catch (error) {
    console.error("Failed to delete subscription:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function createSubscriptionNotification(data: {
  subscription_id: number;
  type: string;
  method: string;
}): Promise<SubscriptionNotificationRecord> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO subscription_notifications (subscription_id, type, method)
       VALUES ($1, $2, $3) RETURNING *`,
      [data.subscription_id, data.type, data.method] as any[]
    );
    return result.rows[0] as SubscriptionNotificationRecord;
  } catch (error) {
    console.error("Failed to create subscription notification:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getSubscriptionNotifications(
  subscriptionId: number
): Promise<SubscriptionNotificationRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM subscription_notifications WHERE subscription_id = $1 ORDER BY sent_at DESC`,
      [subscriptionId]
    );
    return result.rows;
  } catch (error) {
    // Rethrow so callers can distinguish "no rows" ([]) from a transient DB
    // failure instead of showing an empty list during an outage.
    console.error("Failed to get subscription notifications:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export interface EmailFlowRecord {
  id: number;
  seller_pubkey: string;
  name: string;
  flow_type: string;
  status: string;
  from_name: string | null;
  reply_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailFlowStepRecord {
  id: number;
  flow_id: number;
  step_order: number;
  subject: string;
  body_html: string;
  delay_hours: number;
  created_at: string;
  updated_at: string;
}

export interface EmailFlowEnrollmentRecord {
  id: number;
  flow_id: number;
  recipient_email: string;
  recipient_pubkey: string | null;
  enrollment_data: any;
  status: string;
  enrolled_at: string;
  completed_at: string | null;
}

export interface EmailFlowExecutionRecord {
  id: number;
  enrollment_id: number;
  step_id: number;
  status: string;
  scheduled_for: string;
  sent_at: string | null;
  error_message: string | null;
}

export async function createEmailFlow(data: {
  seller_pubkey: string;
  name: string;
  flow_type: string;
}): Promise<EmailFlowRecord> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO email_flows (seller_pubkey, name, flow_type)
       VALUES ($1, $2, $3) RETURNING *`,
      [data.seller_pubkey, data.name, data.flow_type] as any[]
    );
    return result.rows[0];
  } catch (error) {
    console.error("Failed to create email flow:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getEmailFlows(
  sellerPubkey: string
): Promise<EmailFlowRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM email_flows WHERE seller_pubkey = $1 ORDER BY created_at DESC`,
      [sellerPubkey]
    );
    return result.rows;
  } catch (error) {
    logSwallowedDbOutage("Failed to get email flows:", error);
    return [];
  } finally {
    if (client) client.release();
  }
}

export async function getEmailFlow(
  id: number
): Promise<EmailFlowRecord | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM email_flows WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    logSwallowedDbOutage("Failed to get email flow:", error);
    return null;
  } finally {
    if (client) client.release();
  }
}

export async function updateEmailFlow(
  id: number,
  data: {
    name?: string;
    status?: string;
    from_name?: string | null;
    reply_to?: string | null;
  }
): Promise<EmailFlowRecord | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const setClauses: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (data.name !== undefined) {
      setClauses.push(`name = $${paramIndex++}`);
      values.push(data.name);
    }
    if (data.status !== undefined) {
      setClauses.push(`status = $${paramIndex++}`);
      values.push(data.status);
    }
    if (data.from_name !== undefined) {
      setClauses.push(`from_name = $${paramIndex++}`);
      values.push(data.from_name || null);
    }
    if (data.reply_to !== undefined) {
      setClauses.push(`reply_to = $${paramIndex++}`);
      values.push(data.reply_to || null);
    }

    if (setClauses.length === 0) {
      const existing = await client.query(
        `SELECT * FROM email_flows WHERE id = $1`,
        [id]
      );
      return existing.rows[0] ?? null;
    }

    setClauses.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const result = await client.query(
      `UPDATE email_flows SET ${setClauses.join(
        ", "
      )} WHERE id = $${paramIndex} RETURNING *`,
      values
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    console.error("Failed to update email flow:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function deleteEmailFlow(id: number): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query("BEGIN");

    await client.query(
      `DELETE FROM email_flow_executions WHERE enrollment_id IN (SELECT id FROM email_flow_enrollments WHERE flow_id = $1)`,
      [id]
    );
    await client.query(
      `DELETE FROM email_flow_enrollments WHERE flow_id = $1`,
      [id]
    );
    await client.query(`DELETE FROM email_flow_steps WHERE flow_id = $1`, [id]);
    await client.query(`DELETE FROM email_flows WHERE id = $1`, [id]);

    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to rollback flow deletion:", rollbackError);
      }
    }
    console.error("Failed to delete email flow:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function createFlowStep(data: {
  flow_id: number;
  step_order: number;
  subject: string;
  body_html: string;
  delay_hours: number;
}): Promise<EmailFlowStepRecord> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO email_flow_steps (flow_id, step_order, subject, body_html, delay_hours)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        data.flow_id,
        data.step_order,
        data.subject,
        data.body_html,
        data.delay_hours,
      ] as any[]
    );
    return result.rows[0];
  } catch (error) {
    console.error("Failed to create flow step:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getFlowSteps(
  flowId: number
): Promise<EmailFlowStepRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM email_flow_steps WHERE flow_id = $1 ORDER BY step_order ASC`,
      [flowId]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get flow steps:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function updateFlowStep(
  id: number,
  data: {
    subject?: string;
    body_html?: string;
    delay_hours?: number;
    step_order?: number;
  }
): Promise<EmailFlowStepRecord | null> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const setClauses: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (data.subject !== undefined) {
      setClauses.push(`subject = $${paramIndex++}`);
      values.push(data.subject);
    }
    if (data.body_html !== undefined) {
      setClauses.push(`body_html = $${paramIndex++}`);
      values.push(data.body_html);
    }
    if (data.delay_hours !== undefined) {
      setClauses.push(`delay_hours = $${paramIndex++}`);
      values.push(data.delay_hours);
    }
    if (data.step_order !== undefined) {
      setClauses.push(`step_order = $${paramIndex++}`);
      values.push(data.step_order);
    }

    if (setClauses.length === 0) return null;

    setClauses.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const result = await client.query(
      `UPDATE email_flow_steps SET ${setClauses.join(
        ", "
      )} WHERE id = $${paramIndex} RETURNING *`,
      values
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    console.error("Failed to update flow step:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function deleteFlowStep(id: number): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(`DELETE FROM email_flow_steps WHERE id = $1`, [id]);
  } catch (error) {
    console.error("Failed to delete flow step:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function reorderFlowSteps(
  flowId: number,
  stepIds: number[]
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query("BEGIN");

    for (let i = 0; i < stepIds.length; i++) {
      await client.query(
        `UPDATE email_flow_steps SET step_order = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND flow_id = $3`,
        [i + 1, stepIds[i], flowId] as any[]
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to rollback reorder:", rollbackError);
      }
    }
    console.error("Failed to reorder flow steps:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function enrollInFlow(data: {
  flow_id: number;
  recipient_email: string;
  recipient_pubkey?: string | null;
  enrollment_data?: any;
}): Promise<EmailFlowEnrollmentRecord> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `INSERT INTO email_flow_enrollments (flow_id, recipient_email, recipient_pubkey, enrollment_data)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [
        data.flow_id,
        data.recipient_email,
        data.recipient_pubkey || null,
        data.enrollment_data ? JSON.stringify(data.enrollment_data) : null,
      ] as any[]
    );
    return result.rows[0];
  } catch (error) {
    console.error("Failed to enroll in flow:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getFlowEnrollments(
  flowId: number
): Promise<EmailFlowEnrollmentRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT * FROM email_flow_enrollments WHERE flow_id = $1 ORDER BY enrolled_at DESC`,
      [flowId]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get flow enrollments:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function cancelEnrollment(id: number): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query("BEGIN");

    await client.query(
      `UPDATE email_flow_enrollments SET status = 'cancelled', completed_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id]
    );

    await client.query(
      `UPDATE email_flow_executions SET status = 'skipped' WHERE enrollment_id = $1 AND status = 'pending'`,
      [id]
    );

    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to rollback cancellation:", rollbackError);
      }
    }
    console.error("Failed to cancel enrollment:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function scheduleStepExecutions(
  enrollmentId: number,
  flowId: number
): Promise<EmailFlowExecutionRecord[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const steps = await client.query(
      `SELECT * FROM email_flow_steps WHERE flow_id = $1 ORDER BY step_order ASC`,
      [flowId]
    );

    if (steps.rows.length === 0) return [];

    const executions: EmailFlowExecutionRecord[] = [];

    for (const step of steps.rows) {
      const result = await client.query(
        `INSERT INTO email_flow_executions (enrollment_id, step_id, status, scheduled_for)
         VALUES ($1, $2, 'pending', NOW() + ($3 || ' hours')::INTERVAL) RETURNING *`,
        [enrollmentId, step.id, step.delay_hours] as any[]
      );
      executions.push(result.rows[0]);
    }

    return executions;
  } catch (error) {
    console.error("Failed to schedule step executions:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getPendingExecutions(limit: number = 50): Promise<
  (EmailFlowExecutionRecord & {
    recipient_email: string;
    recipient_pubkey: string | null;
    enrollment_data: any;
    subject: string;
    body_html: string;
    flow_id: number;
    seller_pubkey: string;
    flow_type: string;
    from_name: string | null;
    reply_to: string | null;
  })[]
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT
        exe.id, exe.enrollment_id, exe.step_id, exe.status, exe.scheduled_for, exe.sent_at, exe.error_message,
        enr.recipient_email, enr.recipient_pubkey, enr.enrollment_data,
        s.subject, s.body_html, s.flow_id,
        f.seller_pubkey, f.flow_type, f.from_name, f.reply_to
      FROM email_flow_executions exe
      JOIN email_flow_enrollments enr ON exe.enrollment_id = enr.id
      JOIN email_flow_steps s ON exe.step_id = s.id
      JOIN email_flows f ON s.flow_id = f.id
      WHERE exe.status = 'pending'
        AND exe.scheduled_for <= NOW()
        AND enr.status = 'active'
        AND f.status = 'active'
      ORDER BY exe.scheduled_for ASC
      LIMIT $1`,
      [limit]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get pending executions:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function markExecutionSent(id: number): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `UPDATE email_flow_executions SET status = 'sent', sent_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id]
    );

    const enrollmentResult = await client.query(
      `SELECT enrollment_id FROM email_flow_executions WHERE id = $1`,
      [id]
    );
    if (enrollmentResult.rows.length > 0) {
      const enrollmentId = enrollmentResult.rows[0].enrollment_id;
      const remaining = await client.query(
        `SELECT COUNT(*) as count FROM email_flow_executions
         WHERE enrollment_id = $1 AND status IN ('pending')`,
        [enrollmentId]
      );
      if (parseInt(remaining.rows[0].count, 10) === 0) {
        await client.query(
          `UPDATE email_flow_enrollments SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'active'`,
          [enrollmentId]
        );
      }
    }
  } catch (error) {
    console.error("Failed to mark execution sent:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function markExecutionFailed(
  id: number,
  errorMessage: string
): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `UPDATE email_flow_executions SET status = 'failed', error_message = $1 WHERE id = $2`,
      [errorMessage, id] as any[]
    );
  } catch (error) {
    console.error("Failed to mark execution failed:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function recordFlowClick(params: {
  flowId: number;
  stepId: number | null;
  enrollmentId: number | null;
  executionId: number | null;
  sellerPubkey: string;
  destinationUrl: string;
}): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `INSERT INTO email_flow_clicks
         (flow_id, step_id, enrollment_id, execution_id, seller_pubkey, destination_url)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        params.flowId,
        params.stepId,
        params.enrollmentId,
        params.executionId,
        params.sellerPubkey,
        params.destinationUrl.slice(0, 2048),
      ]
    );
  } catch (error) {
    console.error("Failed to record flow click:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getFlowClickStats(sellerPubkey: string): Promise<
  Array<{
    flow_id: number;
    step_id: number | null;
    clicks: number;
    last_clicked: string | null;
  }>
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT flow_id, step_id, COUNT(*)::int AS clicks, MAX(clicked_at) AS last_clicked
       FROM email_flow_clicks
       WHERE seller_pubkey = $1
       GROUP BY flow_id, step_id
       ORDER BY flow_id, step_id`,
      [sellerPubkey]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get flow click stats:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function recordFlowOpen(params: {
  flowId: number;
  stepId: number | null;
  enrollmentId: number | null;
  executionId: number | null;
  sellerPubkey: string;
}): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `INSERT INTO email_flow_opens
         (flow_id, step_id, enrollment_id, execution_id, seller_pubkey)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        params.flowId,
        params.stepId,
        params.enrollmentId,
        params.executionId,
        params.sellerPubkey,
      ]
    );
  } catch (error) {
    console.error("Failed to record flow open:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

/**
 * Attribute an order back to the flow email that most likely drove it
 * (last-touch). Prefers the buyer's most recent CLICK for this seller within 30
 * days; otherwise the most recent SENT email within 7 days. If the buyer had no
 * recent email activity with this seller, the order isn't attributed to any
 * email and nothing is recorded. Best-effort: never throws, so it can't break
 * the checkout/order path.
 */
export async function recordEmailFlowConversion(params: {
  sellerPubkey: string;
  buyerEmail: string;
  orderId: string;
  amount?: string | null;
  currency?: string | null;
}): Promise<void> {
  if (!params.sellerPubkey || !params.buyerEmail || !params.orderId) return;

  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();

    let attribution: {
      flowId: number;
      stepId: number | null;
      enrollmentId: number | null;
      executionId: number | null;
      attributedEvent: "click" | "sent";
    } | null = null;

    const clickRes = await client.query(
      `SELECT c.flow_id, c.step_id, c.enrollment_id, c.execution_id
         FROM email_flow_clicks c
         JOIN email_flow_enrollments en ON c.enrollment_id = en.id
        WHERE c.seller_pubkey = $1
          AND lower(en.recipient_email) = lower($2)
          AND c.clicked_at > NOW() - INTERVAL '30 days'
        ORDER BY c.clicked_at DESC
        LIMIT 1`,
      [params.sellerPubkey, params.buyerEmail]
    );

    if (clickRes.rows.length > 0) {
      const r = clickRes.rows[0];
      attribution = {
        flowId: r.flow_id,
        stepId: r.step_id,
        enrollmentId: r.enrollment_id,
        executionId: r.execution_id,
        attributedEvent: "click",
      };
    } else {
      const sentRes = await client.query(
        `SELECT en.flow_id, e.step_id, e.enrollment_id, e.id AS execution_id
           FROM email_flow_executions e
           JOIN email_flow_enrollments en ON e.enrollment_id = en.id
           JOIN email_flows f ON en.flow_id = f.id
          WHERE f.seller_pubkey = $1
            AND lower(en.recipient_email) = lower($2)
            AND e.status = 'sent'
            AND e.sent_at > NOW() - INTERVAL '7 days'
          ORDER BY e.sent_at DESC
          LIMIT 1`,
        [params.sellerPubkey, params.buyerEmail]
      );
      if (sentRes.rows.length > 0) {
        const r = sentRes.rows[0];
        attribution = {
          flowId: r.flow_id,
          stepId: r.step_id,
          enrollmentId: r.enrollment_id,
          executionId: r.execution_id,
          attributedEvent: "sent",
        };
      }
    }

    if (!attribution) return;

    await client.query(
      `INSERT INTO email_flow_conversions
         (seller_pubkey, flow_id, step_id, enrollment_id, execution_id, order_id, amount, currency, attributed_event)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (order_id, seller_pubkey) DO NOTHING`,
      [
        params.sellerPubkey,
        attribution.flowId,
        attribution.stepId,
        attribution.enrollmentId,
        attribution.executionId,
        params.orderId,
        params.amount ?? null,
        params.currency ?? null,
        attribution.attributedEvent,
      ]
    );
  } catch (error) {
    console.error("Failed to record email flow conversion:", error);
  } finally {
    if (client) client.release();
  }
}

export interface EmailFlowStepStats {
  step_id: number;
  step_order: number;
  subject: string;
  sent: number;
  opens: number;
  unique_opens: number;
  clicks: number;
  unique_clicks: number;
  conversions: number;
  open_rate: number;
  click_rate: number;
  conversion_rate: number;
  top_links: Array<{ url: string; clicks: number }>;
}

export interface EmailFlowStats {
  flow_id: number;
  name: string;
  flow_type: string;
  status: string;
  sent: number;
  opens: number;
  unique_opens: number;
  clicks: number;
  unique_clicks: number;
  conversions: number;
  open_rate: number;
  click_rate: number;
  conversion_rate: number;
  steps: EmailFlowStepStats[];
}

function rate(numerator: number, denominator: number): number {
  if (!denominator || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 10000;
}

/**
 * Per-flow and per-step email analytics for a seller: sent counts, opens
 * (total + unique by recipient send), clicks (total + unique), conversions, the
 * derived rates, and the most-clicked links per email. One-time emails are
 * included automatically because they are just flows of type `one_time`.
 */
export async function getEmailFlowStatsForSeller(
  sellerPubkey: string
): Promise<EmailFlowStats[]> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();

    const flowsRes = await client.query(
      `SELECT id, name, flow_type, status
         FROM email_flows
        WHERE seller_pubkey = $1
        ORDER BY created_at DESC, id DESC`,
      [sellerPubkey]
    );
    if (flowsRes.rows.length === 0) return [];

    const stepsRes = await client.query(
      `SELECT id, flow_id, step_order, subject
         FROM email_flow_steps
        WHERE flow_id IN (SELECT id FROM email_flows WHERE seller_pubkey = $1)
        ORDER BY flow_id, step_order`,
      [sellerPubkey]
    );

    const [
      sentFlow,
      opensFlow,
      clicksFlow,
      convFlow,
      sentStep,
      opensStep,
      clicksStep,
      convStep,
      topLinks,
    ] = await Promise.all([
      client.query(
        `SELECT en.flow_id, COUNT(*)::int AS sent
           FROM email_flow_executions e
           JOIN email_flow_enrollments en ON e.enrollment_id = en.id
          WHERE en.flow_id IN (SELECT id FROM email_flows WHERE seller_pubkey = $1)
            AND e.status = 'sent'
          GROUP BY en.flow_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT flow_id, COUNT(*)::int AS opens,
                COUNT(DISTINCT execution_id)::int AS unique_opens
           FROM email_flow_opens
          WHERE seller_pubkey = $1
          GROUP BY flow_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT flow_id, COUNT(*)::int AS clicks,
                COUNT(DISTINCT execution_id)::int AS unique_clicks
           FROM email_flow_clicks
          WHERE seller_pubkey = $1
          GROUP BY flow_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT flow_id, COUNT(*)::int AS conversions
           FROM email_flow_conversions
          WHERE seller_pubkey = $1
          GROUP BY flow_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT e.step_id, COUNT(*)::int AS sent
           FROM email_flow_executions e
           JOIN email_flow_enrollments en ON e.enrollment_id = en.id
          WHERE en.flow_id IN (SELECT id FROM email_flows WHERE seller_pubkey = $1)
            AND e.status = 'sent'
          GROUP BY e.step_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT step_id, COUNT(*)::int AS opens,
                COUNT(DISTINCT execution_id)::int AS unique_opens
           FROM email_flow_opens
          WHERE seller_pubkey = $1 AND step_id IS NOT NULL
          GROUP BY step_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT step_id, COUNT(*)::int AS clicks,
                COUNT(DISTINCT execution_id)::int AS unique_clicks
           FROM email_flow_clicks
          WHERE seller_pubkey = $1 AND step_id IS NOT NULL
          GROUP BY step_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT step_id, COUNT(*)::int AS conversions
           FROM email_flow_conversions
          WHERE seller_pubkey = $1 AND step_id IS NOT NULL
          GROUP BY step_id`,
        [sellerPubkey]
      ),
      client.query(
        `SELECT step_id, destination_url, COUNT(*)::int AS clicks
           FROM email_flow_clicks
          WHERE seller_pubkey = $1 AND step_id IS NOT NULL
          GROUP BY step_id, destination_url
          ORDER BY step_id, clicks DESC`,
        [sellerPubkey]
      ),
    ]);

    const num = (v: unknown): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };

    const sentByFlow = new Map<number, number>();
    for (const r of sentFlow.rows) sentByFlow.set(num(r.flow_id), num(r.sent));
    const opensByFlow = new Map<number, { opens: number; unique: number }>();
    for (const r of opensFlow.rows)
      opensByFlow.set(num(r.flow_id), {
        opens: num(r.opens),
        unique: num(r.unique_opens),
      });
    const clicksByFlow = new Map<number, { clicks: number; unique: number }>();
    for (const r of clicksFlow.rows)
      clicksByFlow.set(num(r.flow_id), {
        clicks: num(r.clicks),
        unique: num(r.unique_clicks),
      });
    const convByFlow = new Map<number, number>();
    for (const r of convFlow.rows)
      convByFlow.set(num(r.flow_id), num(r.conversions));

    const sentByStep = new Map<number, number>();
    for (const r of sentStep.rows) sentByStep.set(num(r.step_id), num(r.sent));
    const opensByStep = new Map<number, { opens: number; unique: number }>();
    for (const r of opensStep.rows)
      opensByStep.set(num(r.step_id), {
        opens: num(r.opens),
        unique: num(r.unique_opens),
      });
    const clicksByStep = new Map<number, { clicks: number; unique: number }>();
    for (const r of clicksStep.rows)
      clicksByStep.set(num(r.step_id), {
        clicks: num(r.clicks),
        unique: num(r.unique_clicks),
      });
    const convByStep = new Map<number, number>();
    for (const r of convStep.rows)
      convByStep.set(num(r.step_id), num(r.conversions));

    const topLinksByStep = new Map<
      number,
      Array<{ url: string; clicks: number }>
    >();
    for (const r of topLinks.rows) {
      const sid = num(r.step_id);
      const list = topLinksByStep.get(sid) || [];
      if (list.length < 5) {
        list.push({ url: String(r.destination_url), clicks: num(r.clicks) });
        topLinksByStep.set(sid, list);
      }
    }

    const stepsByFlow = new Map<number, EmailFlowStepStats[]>();
    for (const s of stepsRes.rows) {
      const flowId = num(s.flow_id);
      const stepId = num(s.id);
      const sent = sentByStep.get(stepId) || 0;
      const o = opensByStep.get(stepId) || { opens: 0, unique: 0 };
      const c = clicksByStep.get(stepId) || { clicks: 0, unique: 0 };
      const conversions = convByStep.get(stepId) || 0;
      const list = stepsByFlow.get(flowId) || [];
      list.push({
        step_id: stepId,
        step_order: num(s.step_order),
        subject: String(s.subject || ""),
        sent,
        opens: o.opens,
        unique_opens: o.unique,
        clicks: c.clicks,
        unique_clicks: c.unique,
        conversions,
        open_rate: rate(o.unique, sent),
        click_rate: rate(c.unique, sent),
        conversion_rate: rate(conversions, sent),
        top_links: topLinksByStep.get(stepId) || [],
      });
      stepsByFlow.set(flowId, list);
    }

    return flowsRes.rows.map((f: Record<string, unknown>) => {
      const flowId = num(f.id);
      const sent = sentByFlow.get(flowId) || 0;
      const o = opensByFlow.get(flowId) || { opens: 0, unique: 0 };
      const c = clicksByFlow.get(flowId) || { clicks: 0, unique: 0 };
      const conversions = convByFlow.get(flowId) || 0;
      return {
        flow_id: flowId,
        name: String(f.name || ""),
        flow_type: String(f.flow_type || ""),
        status: String(f.status || ""),
        sent,
        opens: o.opens,
        unique_opens: o.unique,
        clicks: c.clicks,
        unique_clicks: c.unique,
        conversions,
        open_rate: rate(o.unique, sent),
        click_rate: rate(c.unique, sent),
        conversion_rate: rate(conversions, sent),
        steps: stepsByFlow.get(flowId) || [],
      };
    });
  } catch (error) {
    console.error("Failed to get email flow stats:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getUnenrolledAbandonedCarts(
  staleMinutes: number = 60
): Promise<
  Array<{
    id: number;
    seller_pubkey: string;
    buyer_email: string;
    buyer_pubkey: string | null;
    cart_items: any;
  }>
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT id, seller_pubkey, buyer_email, buyer_pubkey, cart_items
       FROM cart_reports
       WHERE enrolled = FALSE
         AND reported_at < NOW() - ($1 || ' minutes')::INTERVAL
       ORDER BY reported_at ASC
       LIMIT 100`,
      [staleMinutes]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get unenrolled abandoned carts:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function markCartEnrolled(cartId: number): Promise<void> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    await client.query(
      `UPDATE cart_reports SET enrolled = TRUE WHERE id = $1`,
      [cartId]
    );
  } catch (error) {
    console.error("Failed to mark cart enrolled:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

export async function getWinbackCandidates(inactiveDays: number = 30): Promise<
  Array<{
    buyer_email: string;
    buyer_pubkey: string | null;
    seller_pubkey: string;
    last_order_at: string;
  }>
> {
  const dbPool = getDbPool();
  let client;

  try {
    client = await dbPool.connect();
    const result = await client.query(
      `SELECT
        ne.email AS buyer_email,
        ne.pubkey AS buyer_pubkey,
        me.pubkey AS seller_pubkey,
        MAX(me.created_at) AS last_order_at
      FROM notification_emails ne
      INNER JOIN message_events me ON ne.order_id = me.order_id
      WHERE ne.role = 'buyer'
        AND me.created_at < EXTRACT(EPOCH FROM (NOW() - ($1 || ' days')::INTERVAL))::bigint
      GROUP BY ne.email, ne.pubkey, me.pubkey
      HAVING MAX(me.created_at) < EXTRACT(EPOCH FROM (NOW() - ($1 || ' days')::INTERVAL))::bigint
      LIMIT 100`,
      [inactiveDays]
    );
    return result.rows;
  } catch (error) {
    console.error("Failed to get winback candidates:", error);
    throw error;
  } finally {
    if (client) client.release();
  }
}

// Close the database pool
export async function closeDbPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
  tablesInitialized = false;
  tablesInitializationPromise = null;
  schemaMigrateInProgress = false;
}

export function profileNameToSlug(name: string): string {
  if (!name) return "";
  return name
    .trim()
    .replace(/[#?&\/\\%=+<>{}|^~\[\]`@!$*()"';:,]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

async function fetchProductByListingSlugLegacy(
  slug: string
): Promise<NostrEvent | null> {
  const rows = await withDbClient(async (client) => {
    const result = await client.query(
      `SELECT pe.id, pe.pubkey, pe.created_at, pe.kind, pe.tags, pe.content, pe.sig
       FROM (
         SELECT DISTINCT ON (p.pubkey, d.d_tag)
           p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content, p.sig
         FROM product_events p,
         LATERAL (
           SELECT COALESCE(
             (SELECT elem->>1
              FROM jsonb_array_elements(p.tags) elem
              WHERE elem->>0 = 'd'
              LIMIT 1),
             p.id
           ) AS d_tag
         ) d
         WHERE EXISTS (
           SELECT 1 FROM jsonb_array_elements(p.tags) t WHERE t->>0 = 'title'
         )
         ORDER BY p.pubkey, d.d_tag, p.created_at DESC, p.id DESC
       ) pe
       ORDER BY pe.created_at DESC, pe.id DESC`
    );
    return result.rows;
  });
  const matchingRow = findListingBySlug(
    slug,
    rows
      .map((row) => {
        const tags: string[][] = row.tags;
        const titleTag = tags.find((t) => t[0] === "title");
        const title = titleTag?.[1];

        if (!title) {
          return null;
        }

        return {
          row,
          id: row.id,
          pubkey: row.pubkey,
          title,
        };
      })
      .filter(
        (
          candidate
        ): candidate is {
          row: (typeof rows)[number];
          id: string;
          pubkey: string;
          title: string;
        } => candidate !== null
      )
  );

  if (!matchingRow) return null;
  return moderateRow(matchingRow.row);
}

async function queryLatestListingByTitleSlug(
  titleSlug: string,
  pubkeyPrefix?: string
): Promise<Parameters<typeof eventFromRow>[0] | undefined> {
  return withDbClient(async (client) => {
    const result = pubkeyPrefix
      ? await client.query(
          `SELECT p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content, p.sig
           FROM product_events p
           WHERE p.title_slug = $1
             AND p.pubkey LIKE $2 || '%'
             AND ${LATEST_PRODUCT_VERSION_SQL}
           ORDER BY p.created_at DESC, p.id DESC
           LIMIT 1`,
          [titleSlug, pubkeyPrefix]
        )
      : await client.query(
          `SELECT p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content, p.sig
           FROM product_events p
           WHERE p.title_slug = $1
             AND ${LATEST_PRODUCT_VERSION_SQL}
           ORDER BY p.created_at DESC, p.id DESC
           LIMIT 1`,
          [titleSlug]
        );
    return result.rows[0];
  });
}

export async function fetchProductByListingSlug(
  slug: string
): Promise<NostrEvent | null> {
  try {
    // Indexed path: title_slug is trigger-maintained. Latest-version NOT EXISTS
    // keeps a renamed listing's stale title from winning a slug that now
    // belongs to another product. Newest-first LIMIT 1 matches
    // findListingBySlug's plain-match branch. Preview deploys share production
    // Neon and skip DDL, so a missing column falls back to the previous scan.
    await ensureTablesInitialized();
    try {
      const pubkeySuffixMatch = slug.match(/^(.+)-([a-f0-9]{8})$/);
      if (pubkeySuffixMatch) {
        const suffixRow = await queryLatestListingByTitleSlug(
          pubkeySuffixMatch[1]!,
          pubkeySuffixMatch[2]!
        );
        if (suffixRow) return await moderateRow(suffixRow);
      }
      const row = await queryLatestListingByTitleSlug(slug);
      return await moderateRow(row);
    } catch (error) {
      if (!isUndefinedColumnError(error)) throw error;
      return await fetchProductByListingSlugLegacy(slug);
    }
  } catch (error) {
    logSwallowedDbOutage("Failed to fetch product by listing slug:", error);
    return null;
  }
}

// Seller-scoped slug lookup for UCP/CLI catalog lookup. Collision suffixes
// are computed against that seller's latest listings only, matching
// getListingSlug on the storefront.
export async function fetchSellerProductByListingSlug(
  pubkey: string,
  slug: string
): Promise<NostrEvent | null> {
  try {
    await ensureTablesInitialized();
    const suffixMatch = slug.match(/^(.+)-([a-f0-9]{8})$/);
    const titleSlugs = suffixMatch ? [slug, suffixMatch[1]!] : [slug];
    const rows = await withDbClient(async (client) => {
      try {
        const result = await client.query(
          `SELECT p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content, p.sig
           FROM product_events p
           WHERE p.pubkey = $1
             AND p.title_slug = ANY($2::text[])
             AND ${LATEST_PRODUCT_VERSION_SQL}
           ORDER BY p.created_at DESC, p.id DESC`,
          [pubkey, titleSlugs]
        );
        return result.rows;
      } catch (error) {
        if (!isUndefinedColumnError(error)) throw error;
        return null;
      }
    });
    if (!rows) {
      const events = await fetchProductsByPubkeyFromDb(pubkey, 1000, 0);
      const candidates = events.map((ev) => ({
        id: ev.id,
        title: ev.tags?.find((t) => t[0] === "title")?.[1] || "",
        pubkey: ev.pubkey,
      }));
      const match = events.find((ev) => {
        const cand = candidates.find((c) => c.id === ev.id)!;
        return getListingSlug(cand, candidates) === slug;
      });
      if (match) return match;
      return (
        events.find(
          (ev) => (ev.tags?.find((t) => t[0] === "d")?.[1] || "") === slug
        ) ?? null
      );
    }

    const candidates = rows.map((row) => ({
      row,
      id: row.id,
      title: row.tags?.find((t: string[]) => t[0] === "title")?.[1] || "",
      pubkey: row.pubkey,
    }));
    const match = candidates.find(
      (cand) => getListingSlug(cand, candidates) === slug
    );
    if (match) return await moderateRow(match.row);
    const byDTag = await fetchProductByDTagAndPubkey(slug, pubkey);
    return byDTag;
  } catch (error) {
    logSwallowedDbOutage(
      "Failed to fetch seller product by listing slug:",
      error
    );
    return null;
  }
}

// Persist public-content decisions so every server instance reuses them.
// Lookup failures surface as errors; the moderation layer then falls back to
// assessing the content again (fail closed, never fail open).
setModerationDecisionStore({
  async loadDecisions(keys, policyVersion) {
    const decisions = new Map<
      string,
      { allowed: boolean; recheckAt: number }
    >();
    if (!keys.length) return decisions;
    await ensureTablesInitialized();
    const result = await getDbPool().query<{
      key: string;
      allowed: boolean;
      recheck_at: Date;
    }>(
      `SELECT key, allowed, recheck_at FROM content_moderation_decisions
       WHERE key = ANY($1) AND policy_version = $2`,
      [keys, policyVersion]
    );
    for (const row of result.rows) {
      decisions.set(row.key, {
        allowed: row.allowed,
        recheckAt: new Date(row.recheck_at).getTime(),
      });
    }
    return decisions;
  },
  async saveDecision(key, policyVersion, outcome, recheckAt) {
    await ensureTablesInitialized();
    const recheck = new Date(recheckAt);
    if (outcome === "failed") {
      // A failure never overwrites an answer made under this policy (it only
      // postpones its re-check). With no answer yet, it is stored as withheld
      // until a short re-check, so unreachable media isn't re-downloaded and
      // re-sent to the model on every page view.
      await getDbPool().query(
        `INSERT INTO content_moderation_decisions (key, policy_version, allowed, recheck_at)
         VALUES ($1, $2, false, $3)
         ON CONFLICT (key) DO UPDATE SET
           recheck_at = EXCLUDED.recheck_at,
           allowed = CASE
             WHEN content_moderation_decisions.policy_version = EXCLUDED.policy_version
               THEN content_moderation_decisions.allowed
             ELSE false END,
           policy_version = EXCLUDED.policy_version`,
        [key, policyVersion, recheck]
      );
      return;
    }
    await getDbPool().query(
      `INSERT INTO content_moderation_decisions (key, policy_version, allowed, recheck_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key) DO UPDATE SET
         policy_version = EXCLUDED.policy_version,
         allowed = EXCLUDED.allowed,
         recheck_at = EXCLUDED.recheck_at,
         decided_at = now()`,
      [key, policyVersion, outcome === "allowed", recheck]
    );
  },
});
