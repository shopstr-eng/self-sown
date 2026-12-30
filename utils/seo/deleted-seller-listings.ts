import { isDeletedNostrProfile } from "@/utils/profile-display";

export const DELETED_SELLER_PROFILES_SQL = `
  SELECT DISTINCT ON (pubkey) pubkey, content
  FROM profile_events
  WHERE kind = 0 AND pubkey = ANY($1)
  ORDER BY pubkey, created_at DESC
`;

type QueryFn = (
  sql: string,
  params: unknown[]
) => Promise<{ rows: Array<{ pubkey?: unknown; content?: unknown }> }>;

/**
 * Pubkeys whose latest cached kind:0 profile is a deletion tombstone.
 * Lookup failures fail open so a profile-table blip cannot empty discovery.
 */
export async function loadDeletedSellerPubkeys(
  query: QueryFn,
  pubkeys: string[]
): Promise<Set<string>> {
  const unique = [...new Set(pubkeys.filter(Boolean))];
  if (unique.length === 0) return new Set();

  try {
    const { rows } = await query(DELETED_SELLER_PROFILES_SQL, [unique]);
    const deleted = new Set<string>();
    for (const row of rows) {
      if (
        typeof row.pubkey === "string" &&
        isDeletedNostrProfile(row.content)
      ) {
        deleted.add(row.pubkey);
      }
    }
    return deleted;
  } catch (error) {
    console.error("Deleted-seller profile lookup failed:", error);
    return new Set();
  }
}
