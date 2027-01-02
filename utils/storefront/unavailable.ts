import type { ServerResponse } from "http";

/** Uncached 503 for a storefront lookup that failed because the DB is down. */
export function markStorefrontUnavailable(
  res: Pick<ServerResponse, "statusCode" | "setHeader">
): void {
  res.statusCode = 503;
  res.setHeader("Cache-Control", "no-store, max-age=0");
}
