/** @jest-environment node */

/**
 * A gap the proxy's advisory `RateLimit-Policy: "agent";q=600;w=60` hid:
 * the account-recovery routes (pages/api/auth/*) limit via
 *    utils/auth/rate-limit.ts, which set no RateLimit headers at all — so a
 *    5-per-15-minute recovery budget advertised itself as 600/minute. This
 *    pins the policy on both allowed and 429 responses.
 */

jest.mock("@/utils/db/db-service", () => ({
  // db-service builds its pool at module scope; the mock must still expose it
  // or unrelated suites importing db-service die at import time.
  getDbPool: jest.fn(),
  // Force the in-memory fallback so the test needs no database.
  incrementRateLimitCounter: jest.fn(() =>
    Promise.reject(new Error("no shared store in unit test"))
  ),
  cleanupExpiredRateLimitCounters: jest.fn(() => Promise.resolve()),
}));

import type { NextApiRequest, NextApiResponse } from "next";
import { rateLimit } from "@/utils/auth/rate-limit";

function fakeReq(overrides: Record<string, unknown> = {}): NextApiRequest {
  return {
    socket: { remoteAddress: "203.0.113.10" },
    headers: {},
    ...overrides,
  } as unknown as NextApiRequest;
}

function fakeRes() {
  const headers: Record<string, string> = {};
  const res = {
    headers,
    setHeader: jest.fn((name: string, value: string | number) => {
      headers[name] = String(value);
    }),
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  return res as unknown as NextApiResponse & {
    headers: Record<string, string>;
    status: jest.Mock;
  };
}

describe("account-recovery rate limiter policy header", () => {
  // Unique bucket names per test: the limiter's stores are module-level.
  it("advertises the enforced limit/window on allowed requests", async () => {
    const limiter = rateLimit({
      name: "recovery-test-allowed",
      windowMs: 15 * 60 * 1000,
      maxRequests: 5,
    });
    const res = fakeRes();

    expect(await limiter(fakeReq(), res)).toBe(true);
    expect(res.headers["RateLimit-Policy"]).toBe(
      '"recovery-test-allowed";q=5;w=900'
    );
    expect(res.headers["RateLimit-Limit"]).toBe("5");
    expect(res.headers["RateLimit-Remaining"]).toBe("4");
  });

  it("still advertises the real policy on the 429 response", async () => {
    const limiter = rateLimit({
      name: "recovery-test-denied",
      windowMs: 15 * 60 * 1000,
      maxRequests: 2,
    });
    expect(await limiter(fakeReq(), fakeRes())).toBe(true);
    expect(await limiter(fakeReq(), fakeRes())).toBe(true);

    const res = fakeRes();
    expect(await limiter(fakeReq(), res)).toBe(false);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.headers["RateLimit-Policy"]).toBe(
      '"recovery-test-denied";q=2;w=900'
    );
    expect(res.headers["Retry-After"]).toBeDefined();
  });
});
