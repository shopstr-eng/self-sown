/**
 * The API's array may be shortened or emptied by content checks. Only the
 * separate continuation header can say whether SQL has another page.
 * Older servers/test fixtures without the header retain the legacy protocol.
 */
export function nextProductsOffset(
  response: { headers?: { get: (name: string) => string | null } },
  returnedCount: number,
  limit: number,
  offset: number
): number | null {
  const header = response.headers?.get("X-Next-Offset");
  if (header == null) return returnedCount === limit ? offset + limit : null;
  if (!/^\d+$/.test(header)) return null;
  const next = Number(header);
  return Number.isSafeInteger(next) && next === offset + limit ? next : null;
}
