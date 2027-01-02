/** @jest-environment node */

/**
 * Regression: deploy migrate must take SCHEMA_DDL_LOCK_KEY once, on the same
 * client that runs DDL. A session lock on one pooled client plus
 * initializeTables() waiting on a second client self-deadlocks at pool max 2.
 */

import { spawn } from "node:child_process";
import path from "node:path";
import { SCHEMA_VERSION } from "../db-service";

const maybeDescribe =
  process.env.RUN_TESTCONTAINERS === "1" ? describe : describe.skip;

const LOCK_KEY = 727423001;
const root = path.resolve(__dirname, "../../..");

maybeDescribe("deploy schema migrate lock", () => {
  jest.setTimeout(180000);

  it("runs the real migrate entrypoint with pool max 2 and takes the lock once", async () => {
    const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
    const container = await new PostgreSqlContainer("postgres:15-alpine")
      .withDatabase("shopstr")
      .withUsername("shopstr")
      .withPassword("shopstr")
      .start();

    const databaseUrl = `postgres://shopstr:shopstr@${container.getHost()}:${container.getMappedPort(5432)}/shopstr`;
    const { Pool } = await import("pg");
    const watch = new Pool({ connectionString: databaseUrl, max: 1 });

    try {
      let maxHolders = 0;
      const poll = setInterval(() => {
        void watch
          .query(
            `SELECT COUNT(*)::int AS n
               FROM pg_locks
              WHERE locktype = 'advisory'
                AND objid = $1
                AND granted`,
            [LOCK_KEY]
          )
          .then((result) => {
            maxHolders = Math.max(maxHolders, result.rows[0]?.n ?? 0);
          })
          .catch(() => {});
      }, 25);

      const started = Date.now();
      const result = await runMigrate(databaseUrl);
      const elapsedMs = Date.now() - started;
      clearInterval(poll);

      expect(result.status).toBe(0);
      expect(result.stdout + result.stderr).toMatch(/Schema migrate complete/);
      expect(elapsedMs).toBeLessThan(120000);

      const version = await watch.query(
        `SELECT version FROM schema_bootstrap WHERE id = 1`
      );
      expect(version.rows[0]?.version).toBe(SCHEMA_VERSION);

      const leftover = await watch.query(
        `SELECT COUNT(*)::int AS n
           FROM pg_locks
          WHERE locktype = 'advisory'
            AND objid = $1`,
        [LOCK_KEY]
      );
      expect(leftover.rows[0]?.n).toBe(0);
      expect(maxHolders).toBeLessThanOrEqual(1);

      console.log(
        `schema-migrate-lock elapsedMs=${elapsedMs} maxHolders=${maxHolders}`
      );
    } finally {
      await watch.end();
      await container.stop();
    }
  });

  it("a second migrate waits or fails cleanly while the lock is held", async () => {
    const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
    const container = await new PostgreSqlContainer("postgres:15-alpine")
      .withDatabase("shopstr")
      .withUsername("shopstr")
      .withPassword("shopstr")
      .start();

    const databaseUrl = `postgres://shopstr:shopstr@${container.getHost()}:${container.getMappedPort(5432)}/shopstr`;
    const { Pool } = await import("pg");
    const holder = new Pool({ connectionString: databaseUrl, max: 1 });
    const client = await holder.connect();

    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock($1)`, [LOCK_KEY]);

      const started = Date.now();
      const result = await runMigrate(databaseUrl, {
        // Keep the waiter from sitting on the default 30s lock_timeout if the
        // child inherits a long CI budget; the migrate path sets 30s itself.
      });
      const elapsedMs = Date.now() - started;

      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).toMatch(
        /lock timeout|canceling statement due to lock timeout/i
      );
      expect(elapsedMs).toBeLessThan(45000);
    } finally {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Holder may already be closed.
      }
      client.release();
      await holder.end();
      await container.stop();
    }
  });
});

function runMigrate(
  databaseUrl: string,
  _opts?: Record<string, never>
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("pnpm", ["exec", "tsx", "scripts/migrate-schema.ts"], {
      cwd: root,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        PG_POOL_MAX: "2",
        SS_RUNTIME_SCHEMA_INIT: "1",
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}
