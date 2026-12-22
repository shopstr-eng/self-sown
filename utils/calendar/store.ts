import { getDbPool, ensureTablesInitialized } from "../db/db-service";
import type { PoolClient } from "pg";
import type { Event } from "nostr-tools";
import {
  type Booking,
  type Design,
  type Series,
  designSchema,
  expand,
  remaining,
} from "./model";
import { channels, due, notify } from "./delivery";
export type State = {
  series: Series[];
  design: Design;
  version: number;
  bookings: Booking[];
  cache: Record<string, Event>;
};
function state(record?: Partial<State>): State {
  return {
    series: [],
    design: designSchema.parse({}),
    version: 0,
    bookings: [],
    cache: {},
    ...record,
  };
}
export function view(s: State, now: number) {
  const slots = s.series
    .flatMap((series) => expand(series, now))
    .sort((a, b) => a.from - b.from);
  for (const slot of slots)
    slot.available = slot.from > now ? remaining(slot, s.bookings) : 0;
  return { slots, design: s.design, ...channels() };
}
export async function publicView(seller: string) {
  await ensureTablesInitialized();
  const row = (
    await getDbPool().query(
      "SELECT state FROM seller_calendars WHERE seller=$1",
      [seller]
    )
  ).rows[0];
  return row?.state.design.enabled
    ? view(state(row.state), Date.now() / 1000)
    : null;
}
export async function locked<T>(
  seller: string,
  fn: (s: State, c: PoolClient, now: number) => Promise<T>,
  create = false
) {
  await ensureTablesInitialized();
  const c = await getDbPool().connect();
  try {
    await c.query("BEGIN");
    if (create)
      await c.query(
        "INSERT INTO seller_calendars(seller) VALUES($1) ON CONFLICT DO NOTHING",
        [seller]
      );
    const row = (
      await c.query(
        "SELECT state FROM seller_calendars WHERE seller=$1 FOR UPDATE",
        [seller]
      )
    ).rows[0];
    const s = state(row?.state),
      now = Math.floor(Date.now() / 1000);
    s.bookings = s.bookings.filter((b) => b.to > now - 86400 * 30);
    const result = await fn(s, c, now);
    const next = s.bookings.map(due).filter((n) => n !== null);
    if (row)
      await c.query(
        "UPDATE seller_calendars SET state=$2,due=$3 WHERE seller=$1",
        [seller, s, next.length ? Math.min(...next) : null]
      );
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function processReminders() {
  await ensureTablesInitialized();
  const rows = await getDbPool().query(
    "SELECT seller FROM seller_calendars WHERE due <= $1 ORDER BY due LIMIT 20",
    [Math.floor(Date.now() / 1000)]
  );
  let processed = 0;
  for (const row of rows.rows) {
    await locked(row.seller, async (s, _c, now) => {
      const ready = s.bookings
        .filter((b) => (due(b) ?? Infinity) <= now)
        .slice(0, 10);
      await Promise.all(ready.map((b) => notify(b, now)));
      processed += ready.length;
    });
  }
  return { processed };
}
