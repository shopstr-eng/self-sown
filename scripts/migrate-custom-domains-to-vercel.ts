/**
 * One-time cutover helper. Dry-run by default.
 *
 *   pnpm tsx scripts/migrate-custom-domains-to-vercel.ts
 *   pnpm tsx scripts/migrate-custom-domains-to-vercel.ts --apply
 *
 * Requires CUSTOM_DOMAIN_PROVIDER=vercel plus VERCEL_API_TOKEN,
 * VERCEL_PROJECT_ID, and optionally VERCEL_TEAM_ID. Never prints secrets.
 */
import { getDbPool } from "../utils/db/db-service";
import { attachDomainOnVercel } from "../utils/custom-domain-vercel";

async function main() {
  const apply = process.argv.includes("--apply");
  const pool = getDbPool();
  const rows = await pool.query(
    `SELECT pubkey, domain FROM custom_domains ORDER BY created_at ASC`
  );
  console.warn(
    `${apply ? "APPLY" : "DRY RUN"}: ${rows.rows.length} seller domain(s)`
  );
  for (const row of rows.rows) {
    if (!apply) {
      console.warn(`would register ${row.domain}`);
      continue;
    }
    const state = await attachDomainOnVercel(row.pubkey, row.domain, true);
    console.warn(
      `${row.domain}: ${state?.verified ? "verified" : "pending"}${
        state?.error ? ` (${state.error})` : ""
      }`
    );
  }
  await pool.end();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
