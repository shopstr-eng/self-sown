import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { sendAgentError } from "@/utils/api/agent-error";
import { verifyIdentityAssertion } from "@/utils/agent-identity-token";
import { createApiKey, initializeApiKeysTable } from "@/utils/mcp/auth";
import { isPubkeyProEntitled } from "@/utils/pro/membership";
import { resolveOAuthClient } from "@/utils/oauth/clients";
import {
  isValidPkceVerifier,
  pkceS256Challenge,
  secretsEqual,
} from "@/utils/oauth/crypto";
import { redirectUriMatches } from "@/utils/oauth/redirect-uri";
import { resourceMatchesMcp } from "@/utils/oauth/resource";
import {
  parseScopeString,
  scopesToAudience,
  scopesToPermissions,
  serializeScopes,
} from "@/utils/oauth/scopes";
import {
  consumeAuthorizationCode,
  getAuthorizationCode,
  createGrant,
  initializeOAuthTables,
  issueTokenPair,
  rotateRefreshToken,
  writeOAuthAudit,
} from "@/utils/oauth/store";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };
const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";

let apiTablesReady = false;
let oauthTablesReady = false;
async function ensureApiTables() {
  if (!apiTablesReady) {
    await initializeApiKeysTable();
    apiTablesReady = true;
  }
}
async function ensureOauthTables() {
  await ensureApiTables();
  if (!oauthTablesReady) {
    await initializeOAuthTables();
    oauthTablesReady = true;
  }
}

function readParam(
  body: Record<string, unknown>,
  key: string
): string | undefined {
  const value = body[key];
  return typeof value === "string" ? value : undefined;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");

  if (!(await applyRateLimit(req, res, "oauth2-token:ip", RATE_LIMIT))) return;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendAgentError(res, {
      status: 405,
      error: "Method not allowed",
      code: "method_not_allowed",
      message:
        "Use POST with grant_type=authorization_code, refresh_token, or urn:ietf:params:oauth:grant-type:jwt-bearer.",
      method: req.method,
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const grantType = readParam(body, "grant_type");

  if (grantType === JWT_BEARER_GRANT) {
    await handleJwtBearer(body, res);
    return;
  }
  if (grantType === "authorization_code") {
    await handleAuthorizationCode(req, body, res);
    return;
  }
  if (grantType === "refresh_token") {
    await handleRefreshToken(req, body, res);
    return;
  }

  return res.status(400).json({
    error: "unsupported_grant_type",
    error_description:
      "Supported grant_type values: authorization_code, refresh_token, urn:ietf:params:oauth:grant-type:jwt-bearer",
  });
}

async function handleJwtBearer(
  body: Record<string, unknown>,
  res: NextApiResponse
) {
  const assertion = readParam(body, "assertion");
  if (!assertion) {
    return res.status(400).json({
      error: "invalid_request",
      error_description:
        "Missing assertion. Obtain one from POST /api/agent/identity.",
    });
  }

  const payload = verifyIdentityAssertion(assertion);
  if (!payload) {
    return res.status(400).json({
      error: "invalid_grant",
      error_description:
        "Assertion is invalid or expired. Mint a fresh one from POST /api/agent/identity (10-minute TTL).",
    });
  }

  try {
    await ensureApiTables();
    const { key, record } = await createApiKey(
      payload.name ?? "agent-auth token exchange",
      payload.sub,
      "read",
      undefined,
      "shopping"
    );
    return res.status(200).json({
      access_token: key,
      token_type: "Bearer",
      scope: "shopping",
      api_key_id: record.id,
      pubkey: payload.sub,
      usage:
        "Send as Authorization: Bearer <access_token> to /api/mcp and the UCP endpoints. Revoke via POST /api/oauth2/revoke.",
    });
  } catch (error) {
    console.error("oauth2/token key issuance failed:", error);
    return res.status(500).json({
      error: "server_error",
      error_description: "Failed to issue an access token.",
    });
  }
}

async function handleAuthorizationCode(
  req: NextApiRequest,
  body: Record<string, unknown>,
  res: NextApiResponse
) {
  const code = readParam(body, "code");
  const redirectUri = readParam(body, "redirect_uri");
  const clientId = readParam(body, "client_id");
  const verifier = readParam(body, "code_verifier");
  const resource = readParam(body, "resource");

  if (!code || !redirectUri || !clientId || !verifier) {
    return res.status(400).json({
      error: "invalid_request",
      error_description:
        "code, redirect_uri, client_id, and code_verifier are required.",
    });
  }
  if (!isValidPkceVerifier(verifier)) {
    return res.status(400).json({
      error: "invalid_request",
      error_description: "code_verifier is not a valid PKCE verifier.",
    });
  }
  if (resource && !resourceMatchesMcp(resource, req.headers.host)) {
    return res.status(400).json({
      error: "invalid_target",
      error_description: "resource does not match this MCP server.",
    });
  }

  try {
    await ensureOauthTables();
    const client = await resolveOAuthClient(clientId);
    if (!client || !redirectUriMatches(redirectUri, client.redirect_uris)) {
      return res.status(400).json({
        error: "invalid_client",
        error_description: "Unknown client or redirect_uri.",
      });
    }

    const stored = await getAuthorizationCode(code);
    if (!stored) {
      return res.status(400).json({
        error: "invalid_grant",
        error_description: "Authorization code is invalid or expired.",
      });
    }
    if (stored.client_id !== clientId || stored.redirect_uri !== redirectUri) {
      return res.status(400).json({
        error: "invalid_grant",
        error_description: "Authorization code does not match this client.",
      });
    }
    if (!secretsEqual(pkceS256Challenge(verifier), stored.code_challenge)) {
      return res.status(400).json({
        error: "invalid_grant",
        error_description: "PKCE verification failed.",
      });
    }
    const consumed = await consumeAuthorizationCode(code);
    if (!consumed) {
      return res.status(400).json({
        error: "invalid_grant",
        error_description: "Authorization code is invalid or expired.",
      });
    }
    if (
      resource &&
      stored.resource !== resource &&
      stored.resource !== resource.replace(/\/+$/, "")
    ) {
      const normalizedStored = stored.resource.replace(/\/+$/, "");
      const normalizedReq = resource.replace(/\/+$/, "");
      if (normalizedStored !== normalizedReq) {
        return res.status(400).json({
          error: "invalid_target",
          error_description:
            "resource does not match the authorization request.",
        });
      }
    }
    const scopes = parseScopeString(stored.scopes);
    const audience = scopesToAudience(scopes);
    if (audience === "seller" && !(await isPubkeyProEntitled(stored.pubkey))) {
      return res.status(400).json({
        error: "invalid_grant",
        error_description:
          "Seller scopes require an active Herd or Wrangler membership.",
      });
    }

    const { record } = await createApiKey(
      `OAuth: ${client.client_name}`,
      stored.pubkey,
      scopesToPermissions(scopes),
      undefined,
      audience
    );
    const grant = await createGrant({
      clientId,
      pubkey: stored.pubkey,
      scopes,
      resource: stored.resource,
      apiKeyId: record.id,
    });
    const tokens = await issueTokenPair(grant.id);
    await writeOAuthAudit({
      event: "token_issued",
      clientId,
      pubkey: stored.pubkey,
      grantId: grant.id,
      detail: { scopes },
    });
    return res.status(200).json({
      access_token: tokens.accessToken,
      token_type: "Bearer",
      expires_in: tokens.expiresIn,
      refresh_token: tokens.refreshToken,
      scope: serializeScopes(scopes),
    });
  } catch (error) {
    console.error("oauth2/token authorization_code failed:", error);
    return res.status(500).json({
      error: "server_error",
      error_description: "Failed to issue an access token.",
    });
  }
}

async function handleRefreshToken(
  req: NextApiRequest,
  body: Record<string, unknown>,
  res: NextApiResponse
) {
  const refreshToken = readParam(body, "refresh_token");
  const clientId = readParam(body, "client_id");
  const resource = readParam(body, "resource");
  if (!refreshToken || !clientId) {
    return res.status(400).json({
      error: "invalid_request",
      error_description: "refresh_token and client_id are required.",
    });
  }
  if (resource && !resourceMatchesMcp(resource, req.headers.host)) {
    return res.status(400).json({
      error: "invalid_target",
      error_description: "resource does not match this MCP server.",
    });
  }

  try {
    await ensureOauthTables();
    const rotated = await rotateRefreshToken(refreshToken);
    if (!rotated || rotated.grant.client_id !== clientId) {
      return res.status(400).json({
        error: "invalid_grant",
        error_description: "Refresh token is invalid or expired.",
      });
    }
    if (resource) {
      const normalizedStored = rotated.grant.resource.replace(/\/+$/, "");
      const normalizedReq = resource.replace(/\/+$/, "");
      if (normalizedStored !== normalizedReq) {
        return res.status(400).json({
          error: "invalid_target",
          error_description: "resource does not match the original grant.",
        });
      }
    }
    await writeOAuthAudit({
      event: "token_refreshed",
      clientId,
      pubkey: rotated.grant.pubkey,
      grantId: rotated.grant.id,
    });
    return res.status(200).json({
      access_token: rotated.accessToken,
      token_type: "Bearer",
      expires_in: rotated.expiresIn,
      refresh_token: rotated.refreshToken,
      scope: rotated.grant.scopes,
    });
  } catch (error) {
    console.error("oauth2/token refresh failed:", error);
    return res.status(500).json({
      error: "server_error",
      error_description: "Failed to refresh the access token.",
    });
  }
}
