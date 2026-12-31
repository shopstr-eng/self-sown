import { safeFetch } from "@/utils/url-safety";
import {
  getOAuthClient,
  newClientId,
  upsertOAuthClient,
  type OAuthClientRecord,
} from "@/utils/oauth/store";
import { validateRedirectUriList } from "@/utils/oauth/redirect-uri";

const CIMD_CACHE = new Map<
  string,
  { client: OAuthClientRecord; expiresAt: number }
>();

export function isClientIdMetadataUrl(clientId: string): boolean {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash;
  } catch {
    return false;
  }
}

export async function resolveOAuthClient(
  clientId: string
): Promise<OAuthClientRecord | null> {
  if (isClientIdMetadataUrl(clientId)) {
    return resolveClientIdMetadataDocument(clientId);
  }
  return getOAuthClient(clientId);
}

async function resolveClientIdMetadataDocument(
  clientId: string
): Promise<OAuthClientRecord | null> {
  const cached = CIMD_CACHE.get(clientId);
  if (cached && cached.expiresAt > Date.now()) return cached.client;

  let response: Response;
  try {
    response = await safeFetch(clientId, {
      accept: "application/json",
      timeoutMs: 5000,
      followRedirects: false,
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: any;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  if (body.client_id !== clientId) return null;
  if (typeof body.client_name !== "string" || !body.client_name.trim()) {
    return null;
  }
  const redirectUris = validateRedirectUriList(body.redirect_uris);
  if (!redirectUris) return null;

  const client: OAuthClientRecord = {
    client_id: clientId,
    client_secret_hash: null,
    client_name: body.client_name.trim().slice(0, 120),
    redirect_uris: redirectUris,
    grant_types: Array.isArray(body.grant_types)
      ? body.grant_types
      : ["authorization_code", "refresh_token"],
    token_endpoint_auth_method:
      typeof body.token_endpoint_auth_method === "string"
        ? body.token_endpoint_auth_method
        : "none",
    client_id_issued_at: Math.floor(Date.now() / 1000),
    metadata_url: clientId,
  };
  await upsertOAuthClient(client);
  CIMD_CACHE.set(clientId, {
    client,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });
  return client;
}

export async function registerDynamicClient(input: {
  clientName: string;
  redirectUris: string[];
  grantTypes?: string[];
  tokenEndpointAuthMethod?: string;
}): Promise<OAuthClientRecord> {
  const client: OAuthClientRecord = {
    client_id: newClientId(),
    client_secret_hash: null,
    client_name: input.clientName.slice(0, 120),
    redirect_uris: input.redirectUris,
    grant_types: input.grantTypes?.length
      ? input.grantTypes
      : ["authorization_code", "refresh_token"],
    token_endpoint_auth_method: input.tokenEndpointAuthMethod || "none",
    client_id_issued_at: Math.floor(Date.now() / 1000),
    metadata_url: null,
  };
  await upsertOAuthClient(client);
  return client;
}
