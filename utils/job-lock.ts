import { getDbPool } from "@/utils/db/db-service";

const LEASE_MS = 4 * 60 * 1000;

/**
 * Cross-instance overlap guard. A lease row is claimed with a single UPDATE
 * so two Vercel isolates cannot run the same job at once. If the database is
 * unavailable the job still runs: Replit's in-process guard remains, and a
 * missed lock must not drop payouts or mail.
 */
export async function withJobLease<T>(
  name: string,
  fn: () => Promise<T>
): Promise<T | { skipped: true; reason: "overlap" }> {
  let claimed = false;
  if (process.env.DATABASE_URL) {
    try {
      const pool = getDbPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS job_leases (
          name TEXT PRIMARY KEY,
          locked_until TIMESTAMPTZ NOT NULL
        )
      `);
      const now = Date.now();
      const result = await pool.query(
        `INSERT INTO job_leases (name, locked_until)
         VALUES ($1, to_timestamp($2 / 1000.0))
         ON CONFLICT (name) DO UPDATE
           SET locked_until = EXCLUDED.locked_until
           WHERE job_leases.locked_until < NOW()
         RETURNING name`,
        [name, now + LEASE_MS]
      );
      if (result.rowCount === 0) return { skipped: true, reason: "overlap" };
      claimed = true;
    } catch (error) {
      console.error(
        // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
        `[job-lock] ${name}: lease unavailable, running anyway`,
        error
      );
    }
  }

  try {
    return await fn();
  } finally {
    if (claimed) {
      try {
        await getDbPool().query(
          `UPDATE job_leases SET locked_until = NOW() WHERE name = $1`,
          [name]
        );
      } catch {
        // Lease expiry is the fallback release.
      }
    }
  }
}
