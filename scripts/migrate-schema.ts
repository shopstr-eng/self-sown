/**
 * Apply initializeTables() once per production deploy. Vercel runs this from
 * the build command so cold isolates do not migrate on the first request.
 *
 * Preview and development builds skip DDL: those environments share the
 * production Neon database. The gate lives in this script, not vercel.json.
 */
import { decideSchemaMigrate } from "../utils/db/schema-migrate-gate";

async function main() {
  const decision = decideSchemaMigrate(process.env);
  if (decision.action === "skip") {
    console.log(`Skipping schema migrate: ${decision.reason}`);
    return;
  }
  if (decision.action === "fail") {
    console.error(decision.reason);
    process.exit(1);
  }

  process.env.DATABASE_URL = decision.databaseUrl;
  if (decision.unpooled) {
    // DDL and session advisory locks are fragile on the Neon pooler.
    process.env.SS_DB_DISABLE_POOLER_REWRITE = "1";
  }
  process.env.SS_RUNTIME_SCHEMA_INIT = "1";

  const { ensureTablesInitialized, closeDbPool, withSchemaMigrateLock } =
    await import("../utils/db/db-service");
  await withSchemaMigrateLock(async () => {
    await ensureTablesInitialized();
  });
  await closeDbPool();
  console.log("Schema migrate complete");
}

const invokedDirectly = process.argv[1]?.includes("migrate-schema");
if (invokedDirectly) {
  main().catch((error) => {
    console.error(
      error instanceof Error ? error.message : "schema migrate failed"
    );
    process.exit(1);
  });
}
