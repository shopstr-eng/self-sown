import { signSellerEvent } from "@self-sown/nostr";
import type { SellerSession } from "@self-sown/domain";

import { getApiBaseUrl } from "./api-base-url";

const SIGNED_EVENT_HEADER = "x-mcp-signed-event";
const GRANTS_PATH = "/api/oauth2/grants";

export interface ConnectedAppGrant {
  id: number;
  client_id: string;
  client_name: string;
  scopes: string;
  created_at: string;
  revoked_at: string | null;
}

async function signProof(
  session: SellerSession,
  action: string,
  method: "GET" | "DELETE",
  fields: Record<string, string> = {}
): Promise<string> {
  const sortedFields = Object.entries(fields)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => [key, value] as [string, string]);
  const signedEvent = await signSellerEvent(session, {
    kind: 27235,
    created_at: Math.floor(Date.now() / 1000),
    content: "",
    tags: [
      ["action", action],
      ["method", method],
      ["path", GRANTS_PATH],
      ["pubkey", session.pubkey],
      ...sortedFields,
    ],
  });
  return JSON.stringify(signedEvent);
}

export async function listConnectedApps(
  session: SellerSession
): Promise<ConnectedAppGrant[]> {
  const proof = await signProof(session, "list_oauth_grants", "GET");
  const response = await fetch(
    `${getApiBaseUrl()}${GRANTS_PATH}?pubkey=${encodeURIComponent(session.pubkey)}`,
    { headers: { [SIGNED_EVENT_HEADER]: proof } }
  );
  const body = (await response.json()) as {
    grants?: ConnectedAppGrant[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(body.error || "Failed to load connected apps.");
  }
  return (body.grants ?? []).filter((grant) => !grant.revoked_at);
}

export async function revokeConnectedApp(
  session: SellerSession,
  id: number
): Promise<void> {
  const proof = await signProof(session, "revoke_oauth_grant", "DELETE", {
    id: String(id),
  });
  const response = await fetch(
    `${getApiBaseUrl()}${GRANTS_PATH}?pubkey=${encodeURIComponent(session.pubkey)}&id=${id}`,
    {
      method: "DELETE",
      headers: { [SIGNED_EVENT_HEADER]: proof },
    }
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(body.error || "Failed to revoke the app.");
  }
}
