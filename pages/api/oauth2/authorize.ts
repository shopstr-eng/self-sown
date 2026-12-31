import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { initializeApiKeysTable } from "@/utils/mcp/auth";
import {
  extractSignedEventFromRequest,
  verifyAndConsumeSignedRequestProof,
} from "@/utils/mcp/request-proof-server";
import { resolveOAuthClient } from "@/utils/oauth/clients";
import { isValidPkceChallenge } from "@/utils/oauth/crypto";
import { redirectUriMatches } from "@/utils/oauth/redirect-uri";
import { resourceMatchesMcp } from "@/utils/oauth/resource";
import {
  defaultScopesForRequest,
  parseScopeString,
  serializeScopes,
  unknownScopes,
} from "@/utils/oauth/scopes";
import {
  initializeOAuthTables,
  insertAuthorizationCode,
  newAuthorizationCode,
  writeOAuthAudit,
} from "@/utils/oauth/store";
import { buildOAuthConsentProof } from "@/utils/oauth/consent-proof";
import { originFromHostHeader } from "@/utils/site-url";

const RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

function queryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "no-store");
  if (!(await applyRateLimit(req, res, "oauth2-authorize:ip", RATE_LIMIT))) {
    return;
  }

  await initializeApiKeysTable();
  await initializeOAuthTables();

  if (req.method === "GET") {
    const clientId = queryValue(req.query.client_id);
    const redirectUri = queryValue(req.query.redirect_uri);
    if (!clientId || !redirectUri) {
      return res.status(400).json({
        error: "invalid_request",
        error_description: "client_id and redirect_uri are required.",
      });
    }
    const client = await resolveOAuthClient(clientId);
    if (!client) {
      return res.status(400).json({
        error: "invalid_client",
        error_description: "Unknown client_id.",
      });
    }
    if (!redirectUriMatches(redirectUri, client.redirect_uris)) {
      return res.status(400).json({
        error: "invalid_request",
        error_description: "redirect_uri is not registered for this client.",
      });
    }
    return res.status(200).json({
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uri: redirectUri,
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "invalid_request" });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const clientId = typeof body.client_id === "string" ? body.client_id : "";
  const redirectUri =
    typeof body.redirect_uri === "string" ? body.redirect_uri : "";
  const state = typeof body.state === "string" ? body.state : "";
  const codeChallenge =
    typeof body.code_challenge === "string" ? body.code_challenge : "";
  const method =
    typeof body.code_challenge_method === "string"
      ? body.code_challenge_method
      : "";
  const resource = typeof body.resource === "string" ? body.resource : "";
  const pubkey = typeof body.pubkey === "string" ? body.pubkey : "";
  const approved = body.approve === true;
  const requestedScopes = defaultScopesForRequest(
    parseScopeString(typeof body.scope === "string" ? body.scope : "")
  );

  const issuer = originFromHostHeader(req.headers.host);

  if (!approved) {
    if (!redirectUri) {
      return res.status(400).json({ error: "access_denied" });
    }
    const denied = new URL(redirectUri);
    denied.searchParams.set("error", "access_denied");
    if (state) denied.searchParams.set("state", state);
    denied.searchParams.set("iss", issuer);
    return res.status(200).json({ redirect: denied.toString() });
  }

  if (
    !clientId ||
    !redirectUri ||
    !codeChallenge ||
    method !== "S256" ||
    !isValidPkceChallenge(codeChallenge) ||
    !pubkey
  ) {
    return res.status(400).json({
      error: "invalid_request",
      error_description:
        "Authorization requires PKCE S256, client_id, redirect_uri, and a signed-in user.",
    });
  }

  if (unknownScopes(requestedScopes).length > 0) {
    return res.status(400).json({
      error: "invalid_scope",
      error_description: "One or more requested scopes are not supported.",
    });
  }

  if (!resourceMatchesMcp(resource, req.headers.host)) {
    return res.status(400).json({
      error: "invalid_target",
      error_description: "resource must be this host's MCP endpoint or origin.",
    });
  }

  const client = await resolveOAuthClient(clientId);
  if (!client || !redirectUriMatches(redirectUri, client.redirect_uris)) {
    return res.status(400).json({
      error: "invalid_client",
      error_description: "Unknown client or redirect_uri.",
    });
  }

  const scope = serializeScopes(requestedScopes);
  const proof = buildOAuthConsentProof({
    pubkey,
    clientId,
    redirectUri,
    scopes: scope,
    resource,
  });
  const signedEvent = extractSignedEventFromRequest(req);
  const proofResult = await verifyAndConsumeSignedRequestProof(
    signedEvent,
    proof
  );
  if (!proofResult.ok) {
    return res.status(proofResult.status).json({
      error: "access_denied",
      error_description: proofResult.error,
    });
  }

  const code = newAuthorizationCode();
  await insertAuthorizationCode({
    code,
    clientId,
    pubkey,
    redirectUri,
    scopes: requestedScopes,
    resource,
    codeChallenge,
  });
  await writeOAuthAudit({
    event: "consent_granted",
    clientId,
    pubkey,
    detail: { scopes: requestedScopes, resource },
  });

  const redirect = new URL(redirectUri);
  redirect.searchParams.set("code", code);
  if (state) redirect.searchParams.set("state", state);
  redirect.searchParams.set("iss", issuer);
  return res.status(200).json({ redirect: redirect.toString() });
}
