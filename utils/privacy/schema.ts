import type { PoolClient } from "pg";

export const PRIVACY_EVENT_TABLES = [
  "product_events",
  "long_form_events",
  "review_events",
  "report_events",
  "comment_events",
  "message_events",
  "profile_events",
  "wallet_events",
  "community_events",
  "config_events",
] as const;

export async function ensurePrivacySchema(db: Pick<PoolClient, "query">) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS privacy_deletion_requests (
      id UUID PRIMARY KEY, owner_pubkey TEXT NOT NULL, scope JSONB NOT NULL,
      cutoff BIGINT NOT NULL, receipt JSONB NOT NULL, targets JSONB NOT NULL,
      signed_events JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS privacy_event_suppressions (
      owner_pubkey TEXT NOT NULL, kind INTEGER NOT NULL, through_time BIGINT NOT NULL,
      PRIMARY KEY(owner_pubkey,kind)
    );
    CREATE TABLE IF NOT EXISTS privacy_deleted_events (
      owner_pubkey TEXT NOT NULL, event_id TEXT NOT NULL,
      PRIMARY KEY(owner_pubkey,event_id)
    );
    CREATE OR REPLACE FUNCTION privacy_lock_cache_owners(owners TEXT[]) RETURNS void AS $$
    DECLARE owner TEXT;
    BEGIN
      FOR owner IN SELECT DISTINCT unnest(owners) ORDER BY 1 LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(owner,729001));
      END LOOP;
    END;
    $$ LANGUAGE plpgsql;
    CREATE OR REPLACE FUNCTION prevent_deleted_event_recaching() RETURNS trigger AS $$
    DECLARE owner TEXT;
    BEGIN
      FOR owner IN SELECT NEW.pubkey UNION
        SELECT tag->>1 FROM jsonb_array_elements(NEW.tags) tag
        WHERE NEW.kind=1059 AND tag->>0='p' AND tag->>1 ~ '^[a-f0-9]{64}$'
        ORDER BY 1
      LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(owner,729001));
        IF EXISTS(SELECT 1 FROM privacy_deleted_events d WHERE d.owner_pubkey=owner AND d.event_id=NEW.id)
        OR EXISTS(SELECT 1 FROM privacy_event_suppressions s
          WHERE s.owner_pubkey=owner AND s.kind=NEW.kind AND NEW.created_at<=s.through_time)
        THEN RETURN NULL; END IF;
      END LOOP;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  for (const table of PRIVACY_EVENT_TABLES) {
    // All identifiers are a fixed registry, never request-supplied.
    await db.query(`DROP TRIGGER IF EXISTS privacy_no_recache ON ${table};
      CREATE TRIGGER privacy_no_recache BEFORE INSERT OR UPDATE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION prevent_deleted_event_recaching()`);
  }
}

/** Must run inside the cache transaction, before replacement DELETEs or stock writes. */
export async function filterSuppressedCacheEvents<
  T extends {
    id: string;
    pubkey: string;
    kind: number;
    created_at: number;
    tags: string[][];
  },
>(db: Pick<PoolClient, "query">, events: T[]): Promise<T[]> {
  if (!events.length) return [];
  const minimal = events.map((event) => ({
    id: event.id,
    pubkey: event.pubkey,
    kind: event.kind,
    created_at: event.created_at,
    tags:
      event.kind === 1059
        ? event.tags
            .filter(
              (tag) => tag[0] === "p" && /^[a-f0-9]{64}$/.test(tag[1] ?? "")
            )
            .map((tag) => ["p", tag[1]])
        : [],
  }));
  const owners = [
    ...new Set(
      minimal.flatMap((event) => [
        event.pubkey,
        ...event.tags.map((tag) => tag[1]!),
      ])
    ),
  ];
  await db.query("SELECT privacy_lock_cache_owners($1::text[])", [owners]);
  const suppressed = await db.query(
    `
    WITH events AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb)
        AS e(id text,pubkey text,kind integer,created_at bigint,tags jsonb)
    ), owners AS (
      SELECT id,pubkey AS owner,kind,created_at FROM events
      UNION
      SELECT e.id,tag->>1,e.kind,e.created_at FROM events e,
        LATERAL jsonb_array_elements(e.tags) tag
    )
    SELECT DISTINCT o.id FROM owners o WHERE
      EXISTS(SELECT 1 FROM privacy_event_suppressions s
        WHERE s.owner_pubkey=o.owner AND s.kind=o.kind AND o.created_at<=s.through_time)
      OR EXISTS(SELECT 1 FROM privacy_deleted_events d
        WHERE d.owner_pubkey=o.owner AND d.event_id=o.id)`,
    [JSON.stringify(minimal)]
  );
  const ids = new Set(suppressed.rows.map((row: { id: string }) => row.id));
  return events.filter((event) => !ids.has(event.id));
}
