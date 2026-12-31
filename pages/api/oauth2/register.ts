import type { NextApiRequest, NextApiResponse } from "next";
import { applyRateLimit } from "@/utils/rate-limit";
import { initializeApiKeysTable } from "@/utils/mcp/auth";
import { initializeOAuthTables, writeOAuthAudit } from "@/utils/oauth/store";
import { registerDynamicClient } from "@/utils/oauth/clients";
import { validateRedirectUriList } from "@/utils/oauth/redirect-uri";

const RATE_LIMIT = { limit: 20, windowMs: 60 * 1000 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");

  if (!(await applyRateLimit(req, res, "oauth2-register:ip", RATE_LIMIT))) {
    return;
  }

  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      error: "invalid_request",
      error_description: "Use POST to register a client.",
    });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const redirectUris = validateRedirectUriList(body.redirect_uris);
  if (!redirectUris) {
    return res.status(400).json({
      error: "invalid_redirect_uri",
      error_description:
        "redirect_uris must be https URLs, loopback http URLs, or native app schemes.",
    });
  }

  const clientName =
    typeof body.client_name === "string" && body.client_name.trim()
      ? body.client_name.trim()
      : "MCP client";

  const grantTypes = Array.isArray(body.grant_types)
    ? body.grant_types.filter((g): g is string => typeof g === "string")
    : ["authorization_code", "refresh_token"];
  if (
    grantTypes.some((g) => g !== "authorization_code" && g !== "refresh_token")
  ) {
    return res.status(400).json({
      error: "invalid_client_metadata",
      error_description:
        "Supported grant_types: authorization_code, refresh_token.",
    });
  }

  const authMethod =
    typeof body.token_endpoint_auth_method === "string"
      ? body.token_endpoint_auth_method
      : "none";
  if (authMethod !== "none") {
    return res.status(400).json({
      error: "invalid_client_metadata",
      error_description:
        "Public clients must use token_endpoint_auth_method=none.",
    });
  }

  try {
    await initializeApiKeysTable();
    await initializeOAuthTables();
    const client = await registerDynamicClient({
      clientName,
      redirectUris,
      grantTypes,
      tokenEndpointAuthMethod: authMethod,
    });
    await writeOAuthAudit({
      event: "client_registered",
      clientId: client.client_id,
      detail: { client_name: client.client_name },
    });
    return res.status(201).json({
      client_id: client.client_id,
      client_id_issued_at: client.client_id_issued_at,
      client_name: client.client_name,
      redirect_uris: client.redirect_uris,
      grant_types: client.grant_types,
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
  } catch (error) {
    console.error("oauth2/register failed:", error);
    return res.status(500).json({
      error: "server_error",
      error_description: "Failed to register the client.",
    });
  }
}
