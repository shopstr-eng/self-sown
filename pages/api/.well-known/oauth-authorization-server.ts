import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { sendAgentError } from "@/utils/api/agent-error";
import { SITE_URL, originFromHostHeader } from "@/utils/site-url";

// RFC 8414 authorization-server metadata + the WorkOS auth.md `agent_auth`
// extension (https://github.com/workos/auth.md), served at
// /.well-known/oauth-authorization-server on EVERY host — same host-derived
// rule as the RFC 9728 protected-resource metadata: a client builds this URL
// from whatever origin it is calling, so `issuer` and every endpoint must be
// derived from the request Host, never hardcoded to the platform origin.
//
// Every advertised endpoint is real and functional:
//   /oauth/authorize     — OAuth 2.1 authorization-code + PKCE consent
//   /api/oauth2/token    — authorization_code, refresh_token, and RFC 7523
//                          jwt-bearer (agent identity -> shopping API key)
//   /api/oauth2/register — RFC 7591 dynamic client registration
//   /api/oauth2/revoke   — RFC 7009 revocation of OAuth tokens and API keys
//   /api/agent/identity  — mints the identity_assertion (anonymous or
//                          Nostr-proof service_auth)
// identity_types_supported lists ONLY the two types we verify; we do not
// consume third-party ID-JAG assertions, so no identity_assertion block is
// advertised.

const RATE_LIMIT = { limit: 600, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  // Public, cacheable metadata: this document is meant to be discovered.
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (
    !(await applyRateLimit(
      req,
      res,
      "well-known-authorization-server",
      RATE_LIMIT
    ))
  )
    return;

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return sendAgentError(res, {
      status: 405,
      error: "Method not allowed",
      code: "method_not_allowed",
      message: "Use GET to retrieve the authorization-server metadata.",
      method: req.method,
    });
  }

  const origin = originFromHostHeader(req.headers.host);
  return res.status(200).json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth2/token`,
    registration_endpoint: `${origin}/api/oauth2/register`,
    revocation_endpoint: `${origin}/api/oauth2/revoke`,
    grant_types_supported: [
      "authorization_code",
      "refresh_token",
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
    ],
    response_types_supported: ["code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [
      "buyer:read",
      "buyer:checkout",
      "seller:read",
      "seller:manage",
      "shopping",
      "seller",
      "offline_access",
    ],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${SITE_URL}/developers`,
    agent_auth: {
      skill: `${origin}/auth.md`,
      identity_endpoint: `${origin}/api/agent/identity`,
      identity_types_supported: ["anonymous", "service_auth"],
    },
  });
}
