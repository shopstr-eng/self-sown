/**
 * Copy the Replit-managed Postgres database into the Neon database created
 * through the Vercel Marketplace.
 *
 * Dry-run by default. Prints the procedure and exits without connecting.
 * Live dump/restore runs only with --apply, and never when CI is set.
 *
 *   pnpm tsx scripts/migrate-replit-db-to-neon.ts
 *   SOURCE_DATABASE_URL=... TARGET_DATABASE_URL=... \
 *     pnpm tsx scripts/migrate-replit-db-to-neon.ts --apply
 *
 * Connection strings are read from the environment and never printed.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const apply = process.argv.includes("--apply");

function plan(): string {
  return [
    "Database cutover plan (dry run unless --apply):",
    "1. Set ENABLE_IN_PROCESS_SCHEDULERS=false on Replit and restart so jobs stop.",
    "2. Set MAINTENANCE_MODE=true or APP_READ_ONLY=true on Replit.",
    "3. pg_dump the Replit DATABASE_URL in custom format.",
    "4. pg_restore into the Vercel Marketplace Neon DATABASE_URL.",
    "5. Compare row counts per table and reset sequences to MAX(id).",
    "6. Run schema setup once against the new database (initializeTables).",
    "7. Keep AUTH_ENCRYPTION_KEY, PASSWORD_STORAGE_KEY, MOBILE_PUSH_TOKEN_ENCRYPTION_KEY, SESSION_SECRET, ENCRYPTION_NSEC, SELF_SOWN_NSEC, and MCP_ENCRYPTION_KEY identical.",
    "Rollback: point DNS back to Replit, clear maintenance flags, re-enable Replit jobs, leave the new Neon database unused.",
  ].join("\n");
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) {
    throw new Error(`${command} failed`);
  }
}

async function verify(targetUrl: string): Promise<void> {
  const { Client } = await import("pg");
  const client = new Client({ connectionString: targetUrl });
  await client.connect();
  try {
    const tables = await client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    for (const row of tables.rows) {
      const count = await client.query(
        `SELECT COUNT(*)::bigint AS n FROM "${row.tablename}"`
      );
      console.warn(`${row.tablename}: ${count.rows[0].n}`);
    }
    const sequences = await client.query<{
      sequence_name: string;
      table_name: string;
      column_name: string;
    }>(
      `SELECT seq.relname AS sequence_name,
              tbl.relname AS table_name,
              attr.attname AS column_name
         FROM pg_class seq
         JOIN pg_depend dep ON dep.objid = seq.oid
         JOIN pg_class tbl ON tbl.oid = dep.refobjid
         JOIN pg_attribute attr
           ON attr.attrelid = tbl.oid AND attr.attnum = dep.refobjsubid
        WHERE seq.relkind = 'S'`
    );
    for (const seq of sequences.rows) {
      await client.query(
        `SELECT setval($1, COALESCE((SELECT MAX("${seq.column_name}") FROM "${seq.table_name}"), 1), true)`,
        [seq.sequence_name]
      );
    }
  } finally {
    await client.end();
  }
}

async function main() {
  console.warn(plan());
  if (!apply) return;
  if (process.env.CI) {
    throw new Error("Refusing a live database copy while CI is set.");
  }
  const source = process.env.SOURCE_DATABASE_URL;
  const target = process.env.TARGET_DATABASE_URL;
  if (!source || !target) {
    throw new Error(
      "SOURCE_DATABASE_URL and TARGET_DATABASE_URL are required for --apply."
    );
  }
  const dumpPath = path.join(os.tmpdir(), "self-sown-cutover.dump");
  run(
    "pg_dump",
    ["--format=custom", "--no-owner", "--file", dumpPath, source],
    {
      ...process.env,
    }
  );
  run("pg_restore", ["--no-owner", "--dbname", target, dumpPath], process.env);
  fs.rmSync(dumpPath, { force: true });
  await verify(target);
  process.env.DATABASE_URL = target;
  const { ensureTablesInitialized, closeDbPool } =
    await import("../utils/db/db-service");
  await ensureTablesInitialized();
  await closeDbPool();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "migration failed");
  process.exit(1);
});
