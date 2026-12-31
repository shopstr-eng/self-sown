/** @jest-environment node */

jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

const clients = new Map<string, any>();
const codes = new Map<string, any>();
const grants: any[] = [];
const access = new Map<string, any>();
const refresh = new Map<string, any>();
let nextGrantId = 1;
let nextKeyId = 10;

jest.mock("@/utils/mcp/auth", () => ({
  initializeApiKeysTable: jest.fn(async () => undefined),
  createApiKey: jest.fn(
    async (
      name: string,
      pubkey: string,
      permissions: string,
      _nsec: unknown,
      audience: string
    ) => ({
      key: "ss_internal",
      record: {
        id: nextKeyId++,
        name,
        pubkey,
        permissions,
        audience,
      },
    })
  ),
  validateApiKey: jest.fn(),
  revokeApiKey: jest.fn(),
}));

jest.mock("@/utils/pro/membership", () => ({
  isPubkeyProEntitled: jest.fn(async () => true),
}));

jest.mock("@/utils/mcp/request-proof-server", () => ({
  extractSignedEventFromRequest: jest.fn(() => ({ id: "evt" })),
  verifyAndConsumeSignedRequestProof: jest.fn(async () => ({ ok: true })),
}));

jest.mock("@/utils/oauth/store", () => {
  const crypto = require("@/utils/oauth/crypto");
  return {
    initializeOAuthTables: jest.fn(async () => undefined),
    writeOAuthAudit: jest.fn(async () => undefined),
    upsertOAuthClient: jest.fn(async (client: any) => {
      clients.set(client.client_id, client);
    }),
    getOAuthClient: jest.fn(async (id: string) => clients.get(id) ?? null),
    newClientId: jest.fn(() => "ssc_client_test"),
    newAuthorizationCode: jest.fn(() => "ssc_code_test"),
    insertAuthorizationCode: jest.fn(async (input: any) => {
      codes.set(crypto.hashSecret(input.code), { ...input, consumed: false });
    }),
    getAuthorizationCode: jest.fn(async (code: string) => {
      const row = codes.get(crypto.hashSecret(code));
      if (!row || row.consumed) return null;
      return {
        client_id: row.clientId,
        pubkey: row.pubkey,
        redirect_uri: row.redirectUri,
        scopes: row.scopes.join(" "),
        resource: row.resource,
        code_challenge: row.codeChallenge,
      };
    }),
    consumeAuthorizationCode: jest.fn(async (code: string) => {
      const row = codes.get(crypto.hashSecret(code));
      if (!row || row.consumed) return null;
      row.consumed = true;
      return {
        client_id: row.clientId,
        pubkey: row.pubkey,
        redirect_uri: row.redirectUri,
        scopes: row.scopes.join(" "),
        resource: row.resource,
        code_challenge: row.codeChallenge,
      };
    }),
    createGrant: jest.fn(async (input: any) => {
      const grant = {
        id: nextGrantId++,
        client_id: input.clientId,
        pubkey: input.pubkey,
        scopes: input.scopes.join(" "),
        resource: input.resource,
        api_key_id: input.apiKeyId,
      };
      grants.push(grant);
      return grant;
    }),
    issueTokenPair: jest.fn(async (grantId: number) => {
      const accessToken = "sso_access_one";
      const refreshToken = "ssr_refresh_one";
      access.set(accessToken, { grantId, revoked: false });
      refresh.set(refreshToken, { grantId, revoked: false, rotated: false });
      return { accessToken, refreshToken, expiresIn: 900 };
    }),
    rotateRefreshToken: jest.fn(async (token: string) => {
      const row = refresh.get(token);
      if (!row || row.revoked) return null;
      if (row.rotated) {
        row.revoked = true;
        return null;
      }
      row.rotated = true;
      const grant = grants.find((g) => g.id === row.grantId);
      const accessToken = "sso_access_two";
      const refreshToken = "ssr_refresh_two";
      access.set(accessToken, { grantId: row.grantId, revoked: false });
      refresh.set(refreshToken, {
        grantId: row.grantId,
        revoked: false,
        rotated: false,
      });
      return {
        grant,
        accessToken,
        refreshToken,
        expiresIn: 900,
      };
    }),
    revokeByToken: jest.fn(async (token: string) => {
      if (access.has(token) || refresh.has(token)) {
        for (const row of access.values()) row.revoked = true;
        for (const row of refresh.values()) row.revoked = true;
        return true;
      }
      return false;
    }),
  };
});

import registerHandler from "@/pages/api/oauth2/register";
import authorizeHandler from "@/pages/api/oauth2/authorize";
import tokenHandler from "@/pages/api/oauth2/token";
import revokeHandler from "@/pages/api/oauth2/revoke";
import { pkceS256Challenge } from "@/utils/oauth/crypto";
import type { NextApiRequest, NextApiResponse } from "next";

function makeRes() {
  const out = {
    status: 0,
    body: null as any,
    headers: {} as Record<string, string>,
  };
  const res = {
    setHeader(name: string, value: string) {
      out.headers[name.toLowerCase()] = value;
    },
    status(code: number) {
      out.status = code;
      return this;
    },
    json(payload: any) {
      out.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return { res: res as unknown as NextApiResponse, out };
}

async function invoke(handler: any, req: Partial<NextApiRequest>) {
  const { res, out } = makeRes();
  await handler(
    {
      method: "POST",
      headers: { host: "self-sown.com" },
      query: {},
      body: {},
      ...req,
    },
    res
  );
  return out;
}

describe("OAuth MCP authorization-code flow", () => {
  const verifier = "v".repeat(43);
  const challenge = pkceS256Challenge(verifier);

  beforeEach(() => {
    clients.clear();
    codes.clear();
    grants.length = 0;
    access.clear();
    refresh.clear();
  });

  it("registers a client, issues a PKCE code, exchanges, refreshes, and revokes", async () => {
    const registered = await invoke(registerHandler, {
      body: {
        client_name: "Test MCP",
        redirect_uris: ["http://127.0.0.1:53682/callback"],
        token_endpoint_auth_method: "none",
      },
    });
    expect(registered.status).toBe(201);
    const clientId = registered.body.client_id;

    const authorized = await invoke(authorizeHandler, {
      body: {
        approve: true,
        client_id: clientId,
        redirect_uri: "http://127.0.0.1:53682/callback",
        code_challenge: challenge,
        code_challenge_method: "S256",
        scope: "buyer:read buyer:checkout",
        resource: "https://self-sown.com/api/mcp",
        pubkey: "ab".repeat(32),
        state: "xyz",
      },
    });
    expect(authorized.status).toBe(200);
    const redirect = new URL(authorized.body.redirect);
    expect(redirect.searchParams.get("code")).toBe("ssc_code_test");
    expect(redirect.searchParams.get("iss")).toBe("https://self-sown.com");

    const badPkce = await invoke(tokenHandler, {
      body: {
        grant_type: "authorization_code",
        code: "ssc_code_test",
        redirect_uri: "http://127.0.0.1:53682/callback",
        client_id: clientId,
        code_verifier: "w".repeat(43),
        resource: "https://self-sown.com/api/mcp",
      },
    });
    expect(badPkce.status).toBe(400);
    expect(badPkce.body.error).toBe("invalid_grant");

    const code = redirect.searchParams.get("code");

    const token = await invoke(tokenHandler, {
      body: {
        grant_type: "authorization_code",
        code,
        redirect_uri: "http://127.0.0.1:53682/callback",
        client_id: clientId,
        code_verifier: verifier,
        resource: "https://self-sown.com/api/mcp",
      },
    });
    expect(token.status).toBe(200);
    expect(token.body.access_token).toBe("sso_access_one");
    expect(token.body.refresh_token).toBe("ssr_refresh_one");

    const refreshed = await invoke(tokenHandler, {
      body: {
        grant_type: "refresh_token",
        refresh_token: "ssr_refresh_one",
        client_id: clientId,
        resource: "https://self-sown.com/api/mcp",
      },
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.access_token).toBe("sso_access_two");
    expect(refreshed.body.refresh_token).toBe("ssr_refresh_two");

    const reused = await invoke(tokenHandler, {
      body: {
        grant_type: "refresh_token",
        refresh_token: "ssr_refresh_one",
        client_id: clientId,
      },
    });
    expect(reused.status).toBe(400);

    const revoked = await invoke(revokeHandler, {
      body: { token: "sso_access_two" },
    });
    expect(revoked.status).toBe(200);
  });

  it("rejects DCR redirect URIs that are not loopback or https", async () => {
    const registered = await invoke(registerHandler, {
      body: {
        client_name: "Bad",
        redirect_uris: ["http://evil.example/callback"],
      },
    });
    expect(registered.status).toBe(400);
    expect(registered.body.error).toBe("invalid_redirect_uri");
  });
});
