import type { PoolClient } from "pg";
import { getDbPool, withSchemaDdlLock } from "@/utils/db/db-service";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_CODE_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  hashSecret,
  randomToken,
  ACCESS_TOKEN_PREFIX,
  AUTH_CODE_PREFIX,
  REFRESH_TOKEN_PREFIX,
} from "@/utils/oauth/crypto";
import { serializeScopes } from "@/utils/oauth/scopes";

export interface OAuthClientRecord {
  client_id: string;
  client_secret_hash: string | null;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  token_endpoint_auth_method: string;
  client_id_issued_at: number;
  metadata_url: string | null;
}

export interface OAuthGrantRecord {
  id: number;
  client_id: string;
  pubkey: string;
  scopes: string;
  resource: string;
  api_key_id: number;
  created_at: string;
  revoked_at: string | null;
}

let tablesReady = false;

export async function initializeOAuthTables(): Promise<void> {
  if (tablesReady) return;
  const pool = getDbPool();
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await withSchemaDdlLock(client, async (locked) => {
      await locked.query(`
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
      `);
    });
    tablesReady = true;
  } finally {
    client?.release();
  }
}

export async function writeOAuthAudit(entry: {
  event: string;
  clientId?: string | null;
  pubkey?: string | null;
  grantId?: number | null;
  detail?: Record<string, unknown>;
}): Promise<void> {
  const pool = getDbPool();
  await pool.query(
    `INSERT INTO oauth_audit_log (event, client_id, pubkey, grant_id, detail)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      entry.event,
      entry.clientId ?? null,
      entry.pubkey ?? null,
      entry.grantId ?? null,
      entry.detail ? JSON.stringify(entry.detail) : null,
    ]
  );
}

export async function upsertOAuthClient(
  client: OAuthClientRecord
): Promise<void> {
  const pool = getDbPool();
  await pool.query(
    `INSERT INTO oauth_clients (
        client_id, client_secret_hash, client_name, redirect_uris, grant_types,
        token_endpoint_auth_method, client_id_issued_at, metadata_url
      ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8)
      ON CONFLICT (client_id) DO UPDATE SET
        client_name = EXCLUDED.client_name,
        redirect_uris = EXCLUDED.redirect_uris,
        grant_types = EXCLUDED.grant_types,
        token_endpoint_auth_method = EXCLUDED.token_endpoint_auth_method,
        metadata_url = EXCLUDED.metadata_url`,
    [
      client.client_id,
      client.client_secret_hash,
      client.client_name,
      JSON.stringify(client.redirect_uris),
      JSON.stringify(client.grant_types),
      client.token_endpoint_auth_method,
      client.client_id_issued_at,
      client.metadata_url,
    ]
  );
}

export async function getOAuthClient(
  clientId: string
): Promise<OAuthClientRecord | null> {
  const pool = getDbPool();
  const result = await pool.query(
    `SELECT * FROM oauth_clients WHERE client_id = $1`,
    [clientId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    client_id: row.client_id,
    client_secret_hash: row.client_secret_hash,
    client_name: row.client_name,
    redirect_uris: row.redirect_uris,
    grant_types: row.grant_types,
    token_endpoint_auth_method: row.token_endpoint_auth_method,
    client_id_issued_at: Number(row.client_id_issued_at),
    metadata_url: row.metadata_url,
  };
}

export async function insertAuthorizationCode(input: {
  code: string;
  clientId: string;
  pubkey: string;
  redirectUri: string;
  scopes: string[];
  resource: string;
  codeChallenge: string;
}): Promise<void> {
  const pool = getDbPool();
  await pool.query(
    `INSERT INTO oauth_authorization_codes (
        code_hash, client_id, pubkey, redirect_uri, scopes, resource,
        code_challenge, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7, now() + ($8 || ' seconds')::interval)`,
    [
      hashSecret(input.code),
      input.clientId,
      input.pubkey,
      input.redirectUri,
      serializeScopes(input.scopes),
      input.resource,
      input.codeChallenge,
      String(AUTH_CODE_TTL_SECONDS),
    ]
  );
}

export async function getAuthorizationCode(code: string): Promise<{
  client_id: string;
  pubkey: string;
  redirect_uri: string;
  scopes: string;
  resource: string;
  code_challenge: string;
} | null> {
  const pool = getDbPool();
  const result = await pool.query(
    `SELECT client_id, pubkey, redirect_uri, scopes, resource, code_challenge
       FROM oauth_authorization_codes
      WHERE code_hash = $1
        AND consumed_at IS NULL
        AND expires_at > now()`,
    [hashSecret(code)]
  );
  return result.rows[0] ?? null;
}

export async function consumeAuthorizationCode(code: string): Promise<{
  client_id: string;
  pubkey: string;
  redirect_uri: string;
  scopes: string;
  resource: string;
  code_challenge: string;
} | null> {
  const pool = getDbPool();
  const result = await pool.query(
    `UPDATE oauth_authorization_codes
        SET consumed_at = now()
      WHERE code_hash = $1
        AND consumed_at IS NULL
        AND expires_at > now()
      RETURNING client_id, pubkey, redirect_uri, scopes, resource, code_challenge`,
    [hashSecret(code)]
  );
  return result.rows[0] ?? null;
}

export async function createGrant(input: {
  clientId: string;
  pubkey: string;
  scopes: string[];
  resource: string;
  apiKeyId: number;
}): Promise<OAuthGrantRecord> {
  const pool = getDbPool();
  const result = await pool.query(
    `INSERT INTO oauth_grants (client_id, pubkey, scopes, resource, api_key_id)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING *`,
    [
      input.clientId,
      input.pubkey,
      serializeScopes(input.scopes),
      input.resource,
      input.apiKeyId,
    ]
  );
  return result.rows[0];
}

export async function issueTokenPair(grantId: number): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}> {
  const accessToken = randomToken(ACCESS_TOKEN_PREFIX);
  const refreshToken = randomToken(REFRESH_TOKEN_PREFIX);
  const familyId = randomToken("fam_");
  const pool = getDbPool();
  await pool.query(
    `INSERT INTO oauth_access_tokens (token_hash, grant_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' seconds')::interval)`,
    [hashSecret(accessToken), grantId, String(ACCESS_TOKEN_TTL_SECONDS)]
  );
  await pool.query(
    `INSERT INTO oauth_refresh_tokens (token_hash, grant_id, family_id, expires_at)
     VALUES ($1, $2, $3, now() + ($4 || ' seconds')::interval)`,
    [
      hashSecret(refreshToken),
      grantId,
      familyId,
      String(REFRESH_TOKEN_TTL_SECONDS),
    ]
  );
  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

export async function lookupAccessToken(token: string): Promise<{
  grant: OAuthGrantRecord;
  api_key_id: number;
} | null> {
  const pool = getDbPool();
  const result = await pool.query(
    `SELECT g.*, t.expires_at AS token_expires_at, t.revoked_at AS token_revoked_at
       FROM oauth_access_tokens t
       JOIN oauth_grants g ON g.id = t.grant_id
      WHERE t.token_hash = $1`,
    [hashSecret(token)]
  );
  const row = result.rows[0];
  if (!row) return null;
  if (row.token_revoked_at || row.revoked_at) return null;
  if (new Date(row.token_expires_at).getTime() <= Date.now()) return null;
  return { grant: row, api_key_id: row.api_key_id };
}

export async function rotateRefreshToken(refreshToken: string): Promise<{
  grant: OAuthGrantRecord;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
} | null> {
  const pool = getDbPool();
  const hash = hashSecret(refreshToken);
  const existing = await pool.query(
    `SELECT r.*, g.client_id, g.pubkey, g.scopes, g.resource, g.api_key_id,
            g.revoked_at AS grant_revoked_at, g.created_at AS grant_created_at
       FROM oauth_refresh_tokens r
       JOIN oauth_grants g ON g.id = r.grant_id
      WHERE r.token_hash = $1`,
    [hash]
  );
  const row = existing.rows[0];
  if (!row) return null;

  // Reuse of a rotated refresh token revokes the whole family (OAuth 2.1).
  if (row.revoked_at || row.replaced_by_hash) {
    await pool.query(
      `UPDATE oauth_refresh_tokens SET revoked_at = COALESCE(revoked_at, now())
        WHERE family_id = $1`,
      [row.family_id]
    );
    await pool.query(
      `UPDATE oauth_access_tokens SET revoked_at = COALESCE(revoked_at, now())
        WHERE grant_id = $1`,
      [row.grant_id]
    );
    await writeOAuthAudit({
      event: "refresh_reuse",
      clientId: row.client_id,
      pubkey: row.pubkey,
      grantId: row.grant_id,
    });
    return null;
  }
  if (row.grant_revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;

  const accessToken = randomToken(ACCESS_TOKEN_PREFIX);
  const newRefresh = randomToken(REFRESH_TOKEN_PREFIX);
  const newRefreshHash = hashSecret(newRefresh);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE oauth_refresh_tokens
          SET revoked_at = now(), replaced_by_hash = $2
        WHERE token_hash = $1 AND revoked_at IS NULL`,
      [hash, newRefreshHash]
    );
    await client.query(
      `UPDATE oauth_access_tokens SET revoked_at = now()
        WHERE grant_id = $1 AND revoked_at IS NULL`,
      [row.grant_id]
    );
    await client.query(
      `INSERT INTO oauth_access_tokens (token_hash, grant_id, expires_at)
       VALUES ($1, $2, now() + ($3 || ' seconds')::interval)`,
      [hashSecret(accessToken), row.grant_id, String(ACCESS_TOKEN_TTL_SECONDS)]
    );
    await client.query(
      `INSERT INTO oauth_refresh_tokens (token_hash, grant_id, family_id, expires_at)
       VALUES ($1, $2, $3, now() + ($4 || ' seconds')::interval)`,
      [
        newRefreshHash,
        row.grant_id,
        row.family_id,
        String(REFRESH_TOKEN_TTL_SECONDS),
      ]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  return {
    grant: {
      id: row.grant_id,
      client_id: row.client_id,
      pubkey: row.pubkey,
      scopes: row.scopes,
      resource: row.resource,
      api_key_id: row.api_key_id,
      created_at: row.grant_created_at,
      revoked_at: row.grant_revoked_at,
    },
    accessToken,
    refreshToken: newRefresh,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

export async function revokeGrant(
  grantId: number,
  pubkey?: string
): Promise<boolean> {
  const pool = getDbPool();
  const result = await pool.query(
    pubkey
      ? `UPDATE oauth_grants SET revoked_at = now()
          WHERE id = $1 AND pubkey = $2 AND revoked_at IS NULL
          RETURNING api_key_id`
      : `UPDATE oauth_grants SET revoked_at = now()
          WHERE id = $1 AND revoked_at IS NULL
          RETURNING api_key_id`,
    pubkey ? [grantId, pubkey] : [grantId]
  );
  const row = result.rows[0];
  if (!row) return false;
  await pool.query(
    `UPDATE oauth_access_tokens SET revoked_at = COALESCE(revoked_at, now())
      WHERE grant_id = $1`,
    [grantId]
  );
  await pool.query(
    `UPDATE oauth_refresh_tokens SET revoked_at = COALESCE(revoked_at, now())
      WHERE grant_id = $1`,
    [grantId]
  );
  await pool.query(`UPDATE mcp_api_keys SET is_active = FALSE WHERE id = $1`, [
    row.api_key_id,
  ]);
  return true;
}

export async function revokeByToken(token: string): Promise<boolean> {
  const pool = getDbPool();
  const hash = hashSecret(token);
  const access = await pool.query(
    `SELECT grant_id FROM oauth_access_tokens WHERE token_hash = $1`,
    [hash]
  );
  if (access.rows[0]) {
    return revokeGrant(access.rows[0].grant_id);
  }
  const refresh = await pool.query(
    `SELECT grant_id FROM oauth_refresh_tokens WHERE token_hash = $1`,
    [hash]
  );
  if (refresh.rows[0]) {
    return revokeGrant(refresh.rows[0].grant_id);
  }
  return false;
}

export async function listGrantsForPubkey(pubkey: string): Promise<
  Array<
    OAuthGrantRecord & {
      client_name: string | null;
    }
  >
> {
  const pool = getDbPool();
  const result = await pool.query(
    `SELECT g.*, c.client_name
       FROM oauth_grants g
       LEFT JOIN oauth_clients c ON c.client_id = g.client_id
      WHERE g.pubkey = $1
      ORDER BY g.created_at DESC`,
    [pubkey]
  );
  return result.rows;
}

export function newAuthorizationCode(): string {
  return randomToken(AUTH_CODE_PREFIX);
}

export function newClientId(): string {
  return randomToken("ssc_client_");
}
