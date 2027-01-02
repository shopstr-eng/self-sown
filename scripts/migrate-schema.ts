/**
 * Apply initializeTables() once per deploy. Vercel runs this from the build
 * command so cold isolates do not migrate on the first request.
 *
 * Local `next build` without DATABASE_URL skips. A Vercel build without
 * DATABASE_URL fails: production and preview must migrate before traffic.
 */
async function main() {
  if (!process.env.DATABASE_URL) {
    if (process.env.VERCEL) {
      console.error("DATABASE_URL is required to migrate schema on Vercel");
      process.exit(1);
    }
    console.log("DATABASE_URL unset; skipping schema migrate");
    return;
  }

  process.env.SS_RUNTIME_SCHEMA_INIT = "1";
  const { ensureTablesInitialized, closeDbPool } =
    await import("../utils/db/db-service");
  await ensureTablesInitialized();
  await closeDbPool();
  console.log("Schema migrate complete");
}

main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "schema migrate failed"
  );
  process.exit(1);
});
