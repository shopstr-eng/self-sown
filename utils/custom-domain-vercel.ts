import { getDbPool } from "@/utils/db/db-service";
import { vercelCustomDomainsEnabled } from "@/utils/custom-domain-config";
import {
  addVercelDomain,
  removeVercelDomain,
  vercelDomainApiConfigured,
  verifyVercelDomain,
  type VercelDomainState,
} from "@/utils/vercel/domains";

const ADD_LIMIT = 100;
const VERIFY_LIMIT = 50;

async function underLimit(
  kind: "add" | "verify",
  limit: number
): Promise<boolean> {
  const pool = getDbPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS vercel_domain_ops (
      id SERIAL PRIMARY KEY,
      kind TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const count = await pool.query(
    `SELECT COUNT(*)::int AS n FROM vercel_domain_ops
      WHERE kind = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
    [kind]
  );
  if ((count.rows[0]?.n ?? 0) >= limit) return false;
  await pool.query(`INSERT INTO vercel_domain_ops (kind) VALUES ($1)`, [kind]);
  return true;
}

export type ProviderStatus = "pending" | "verified" | "misconfigured" | "error";

export function statusFromVercel(state: VercelDomainState): ProviderStatus {
  if (state.error && !state.conflict && !state.verified) return "error";
  if (state.verified && !state.misconfigured) return "verified";
  if (state.misconfigured) return "misconfigured";
  return "pending";
}

async function saveProviderState(
  pubkey: string,
  state: VercelDomainState
): Promise<void> {
  const status = statusFromVercel(state);
  await getDbPool().query(
    `UPDATE custom_domains
        SET provider_status = $2,
            provider_error = $3,
            provider_records = $4::jsonb,
            verified = CASE WHEN $2 = 'verified' THEN true ELSE verified END,
            tls_status = CASE
              WHEN $2 = 'verified' THEN 'active'
              WHEN $2 = 'error' THEN 'failed'
              ELSE tls_status
            END,
            updated_at = NOW()
      WHERE pubkey = $1`,
    [pubkey, status, state.error || null, JSON.stringify(state.records)]
  );
}

export async function attachDomainOnVercel(
  pubkey: string,
  domain: string,
  wwwRedirect: boolean
): Promise<VercelDomainState | null> {
  if (!vercelCustomDomainsEnabled()) return null;
  if (!vercelDomainApiConfigured()) {
    const state: VercelDomainState = {
      name: domain,
      verified: false,
      verification: [],
      misconfigured: true,
      records: [],
      conflict: false,
      error: "Vercel domain API is not configured.",
    };
    await saveProviderState(pubkey, state);
    return state;
  }
  if (!(await underLimit("add", ADD_LIMIT))) {
    const state: VercelDomainState = {
      name: domain,
      verified: false,
      verification: [],
      misconfigured: true,
      records: [],
      conflict: false,
      error: "Domain adds are queued: Vercel allows 100 adds per hour.",
    };
    await saveProviderState(pubkey, state);
    return state;
  }
  const state = await addVercelDomain(domain);
  if (wwwRedirect && domain.split(".").length <= 2) {
    await addVercelDomain(`www.${domain}`, { redirect: domain });
  }
  await saveProviderState(pubkey, state);
  return state;
}

export async function checkDomainOnVercel(
  pubkey: string,
  domain: string
): Promise<VercelDomainState | null> {
  if (!vercelCustomDomainsEnabled()) return null;
  if (!(await underLimit("verify", VERIFY_LIMIT))) {
    return {
      name: domain,
      verified: false,
      verification: [],
      misconfigured: true,
      records: [],
      conflict: false,
      error: "Verification is queued: Vercel allows 50 verifies per hour.",
    };
  }
  const state = await verifyVercelDomain(domain);
  await saveProviderState(pubkey, state);
  return state;
}

export async function detachDomainOnVercel(domain: string): Promise<void> {
  if (!vercelCustomDomainsEnabled() || !vercelDomainApiConfigured()) return;
  await removeVercelDomain(domain);
  if (domain.split(".").length <= 2) {
    await removeVercelDomain(`www.${domain}`);
  }
}

export async function pollPendingVercelDomains(): Promise<number> {
  if (!vercelCustomDomainsEnabled()) return 0;
  const rows = await getDbPool().query(
    `SELECT pubkey, domain FROM custom_domains
      WHERE provider_status IS NULL
         OR provider_status IN ('pending', 'misconfigured', 'error')`
  );
  let checked = 0;
  for (const row of rows.rows) {
    if (!(await underLimit("verify", VERIFY_LIMIT))) break;
    const state = await verifyVercelDomain(row.domain);
    await saveProviderState(row.pubkey, state);
    checked++;
  }
  return checked;
}
