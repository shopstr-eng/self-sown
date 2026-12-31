/** @jest-environment node */

// The Muse challenge path must rewrite to the API handler on the apex and
// on www — never 301/308 — so Meta's verifier sees HTTP 200 with no hop.
// Other /.well-known routes stay untouched.

import { NextRequest } from "next/server";
import { MUSE_CHALLENGE_FALLBACK_TOKEN } from "@/pages/api/.well-known/muse-challenge";

jest.mock("@/utils/storefront/host-cache", () => ({
  lookupByHost: jest.fn(async () => ({ slug: null, pubkey: null })),
}));

function loadProxy(): typeof import("@/proxy").proxy {
  process.env.NEXT_PUBLIC_BASE_URL = "https://self-sown.com";
  let proxyFn: typeof import("@/proxy").proxy | undefined;
  jest.isolateModules(() => {
    proxyFn = require("@/proxy").proxy;
  });
  return proxyFn!;
}

const PATH = `/.well-known/muse-challenge/${MUSE_CHALLENGE_FALLBACK_TOKEN}`;

function buildRequest(host: string, path: string = PATH): NextRequest {
  return new NextRequest(`https://${host}${path}`, {
    headers: { host },
  });
}

describe("proxy() /.well-known/muse-challenge/<token>", () => {
  const ORIGINAL = process.env.NEXT_PUBLIC_BASE_URL;

  afterAll(() => {
    if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_BASE_URL;
    else process.env.NEXT_PUBLIC_BASE_URL = ORIGINAL;
  });

  it("rewrites the exact apex path to the challenge handler with no redirect", async () => {
    const proxy = loadProxy();
    const res = await proxy(buildRequest("self-sown.com"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toContain(
      "/api/.well-known/muse-challenge"
    );
    expect(res.headers.get("x-middleware-rewrite")).toContain(
      `token=${MUSE_CHALLENGE_FALLBACK_TOKEN}`
    );
  });

  it("rewrites the same path on www without a www→apex redirect", async () => {
    const proxy = loadProxy();
    const res = await proxy(buildRequest("www.self-sown.com"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toContain(
      "/api/.well-known/muse-challenge"
    );
  });

  it("does not intercept other /.well-known routes", async () => {
    const proxy = loadProxy();
    const res = await proxy(
      buildRequest("self-sown.com", "/.well-known/mcp.json")
    );
    expect(res.headers.get("x-middleware-rewrite") ?? "").not.toContain(
      "muse-challenge"
    );
  });
});
