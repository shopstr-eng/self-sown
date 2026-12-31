import type { McpRequestProof } from "@/utils/mcp/request-proof";

export function buildOAuthConsentProof(input: {
  pubkey: string;
  clientId: string;
  redirectUri: string;
  scopes: string;
  resource: string;
}): McpRequestProof {
  return {
    action: "oauth_consent",
    method: "POST",
    path: "/api/oauth2/authorize",
    pubkey: input.pubkey,
    fields: {
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      scope: input.scopes,
      resource: input.resource,
    },
  };
}

export function buildOAuthGrantsListProof(pubkey: string): McpRequestProof {
  return {
    action: "list_oauth_grants",
    method: "GET",
    path: "/api/oauth2/grants",
    pubkey,
  };
}

export function buildOAuthGrantRevokeProof(input: {
  pubkey: string;
  id: number | string;
}): McpRequestProof {
  return {
    action: "revoke_oauth_grant",
    method: "DELETE",
    path: "/api/oauth2/grants",
    pubkey: input.pubkey,
    fields: { id: input.id },
  };
}
