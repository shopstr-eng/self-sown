import type { NostrEvent } from "nostr-tools";
import { getDbPool } from "@/utils/db/db-service";
import { parseCommunityEvent } from "@/utils/parsers/community-parser-functions";
import {
  filterAllowedPublicEvents,
  MARKETPLACE_LIST_DEADLINE_MS,
} from "./content-moderation";

// Select the current definition before moderation. A withheld edit must
// not expose the previous version of the same community in discovery.
export async function publicCommunities() {
  try {
    const client = await getDbPool().connect();
    let rows: NostrEvent[];
    try {
      ({ rows } = await client.query<NostrEvent>(`SELECT * FROM (
          SELECT DISTINCT ON (pubkey, identifier) id, pubkey, kind, tags, content, created_at, sig
          FROM community_events
          CROSS JOIN LATERAL (
            SELECT elem->>1 AS identifier FROM jsonb_array_elements(tags) elem
            WHERE elem->>0='d' LIMIT 1
          ) d
          WHERE kind=34550 AND identifier <> ''
          ORDER BY pubkey, identifier, created_at DESC, id ASC
        ) latest ORDER BY created_at DESC LIMIT 500`));
    } finally {
      client.release();
    }
    if (!rows.length) return [];
    const allowed = await filterAllowedPublicEvents(rows, {
      deadlineMs: MARKETPLACE_LIST_DEADLINE_MS,
    });
    return allowed.flatMap((row) => {
      if (!/^[a-f0-9]{64}$/.test(row.pubkey)) return [];
      try {
        const c = parseCommunityEvent(row);
        if (
          !c ||
          typeof c.d !== "string" ||
          typeof c.name !== "string" ||
          typeof c.description !== "string" ||
          typeof c.image !== "string"
        )
          return [];
        // Next cannot serialize an explicitly undefined optional property.
        if (!c.relaysList) delete c.relaysList;
        return [c];
      } catch {
        return [];
      }
    });
  } catch (error) {
    console.error("Public community lookup failed:", error);
    return [];
  }
}
