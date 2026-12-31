/** @jest-environment node */

import {
  isValidPkceChallenge,
  isValidPkceVerifier,
  pkceS256Challenge,
} from "@/utils/oauth/crypto";
import {
  isAllowedRedirectUriShape,
  redirectUriMatches,
  validateRedirectUriList,
} from "@/utils/oauth/redirect-uri";
import {
  expandScopes,
  hasBuyerCheckout,
  hasBuyerRead,
  hasSellerManage,
  scopesToAudience,
} from "@/utils/oauth/scopes";
import { resourceMatchesMcp } from "@/utils/oauth/resource";

describe("OAuth PKCE", () => {
  it("accepts S256 verifiers and rejects short ones", () => {
    const verifier = "a".repeat(43);
    expect(isValidPkceVerifier(verifier)).toBe(true);
    expect(isValidPkceVerifier("short")).toBe(false);
    const challenge = pkceS256Challenge(verifier);
    expect(isValidPkceChallenge(challenge)).toBe(true);
    expect(pkceS256Challenge(verifier)).toBe(challenge);
  });
});

describe("OAuth redirect URIs", () => {
  it("allows https, loopback http, and native schemes", () => {
    expect(
      isAllowedRedirectUriShape("https://claude.ai/api/mcp/auth_callback")
    ).toBe(true);
    expect(
      isAllowedRedirectUriShape(
        "https://chatgpt.com/connector_platform_oauth_redirect"
      )
    ).toBe(true);
    expect(isAllowedRedirectUriShape("http://127.0.0.1:53682/callback")).toBe(
      true
    );
    expect(
      isAllowedRedirectUriShape("cursor://anysphere.cursor-mcp/oauth")
    ).toBe(true);
  });

  it("rejects open redirects and dangerous schemes", () => {
    expect(isAllowedRedirectUriShape("http://evil.example/callback")).toBe(
      false
    );
    expect(isAllowedRedirectUriShape("javascript:alert(1)")).toBe(false);
    expect(
      redirectUriMatches("https://evil.example/cb", [
        "https://claude.ai/api/mcp/auth_callback",
      ])
    ).toBe(false);
  });

  it("allows RFC 8252 loopback port changes", () => {
    expect(
      redirectUriMatches("http://127.0.0.1:9999/callback", [
        "http://127.0.0.1:53682/callback",
      ])
    ).toBe(true);
  });

  it("validates DCR redirect URI lists", () => {
    expect(
      validateRedirectUriList(["https://claude.ai/api/mcp/auth_callback"])
    ).toEqual(["https://claude.ai/api/mcp/auth_callback"]);
    expect(validateRedirectUriList(["http://evil.example/cb"])).toBeNull();
  });
});

describe("OAuth scopes and audience", () => {
  it("expands aliases and implied scopes", () => {
    expect(hasBuyerRead(expandScopes(["buyer:checkout"]))).toBe(true);
    expect(hasBuyerCheckout(expandScopes(["buyer:read"]))).toBe(false);
    expect(hasSellerManage(expandScopes(["seller"]))).toBe(true);
    expect(scopesToAudience(["buyer:read"])).toBe("shopping");
    expect(scopesToAudience(["seller:manage"])).toBe("seller");
  });

  it("binds tokens to the MCP resource", () => {
    expect(
      resourceMatchesMcp("https://self-sown.com/api/mcp", "self-sown.com")
    ).toBe(true);
    expect(
      resourceMatchesMcp(
        "https://self-sown.com/api/mcp/openai",
        "self-sown.com"
      )
    ).toBe(true);
    expect(
      resourceMatchesMcp("https://evil.example/api/mcp", "self-sown.com")
    ).toBe(false);
  });
});
