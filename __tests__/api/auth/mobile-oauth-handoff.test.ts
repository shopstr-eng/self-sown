/** @jest-environment node */
import { createHash } from "crypto";
import handler from "@/pages/api/auth/mobile-oauth-handoff";
import { consumeOAuthHandoff } from "@/utils/auth/oauth-handoff";
import { applyRateLimit } from "@/utils/rate-limit";

jest.mock("@/utils/auth/oauth-handoff", () => ({
  consumeOAuthHandoff: jest.fn(),
}));
jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

const code = "a".repeat(64);
const verifier = "b".repeat(64);
const challenge = createHash("sha256").update(verifier).digest("hex");
const response = () => ({
  setHeader: jest.fn(),
  status: jest.fn().mockReturnThis(),
  json: jest.fn(),
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(applyRateLimit).mockResolvedValue(true);
  jest.mocked(consumeOAuthHandoff).mockResolvedValue(null);
});

it("exchanges a verifier-bound code without returning the challenge", async () => {
  jest.mocked(consumeOAuthHandoff).mockResolvedValue({
    nsec: "test-private-key",
    pubkey: "test-public-key",
    provider: "google",
    isNewUser: false,
    mobileChallenge: challenge,
  });
  const res = response();
  await handler(
    { method: "POST", body: { code, verifier } } as any,
    res as any
  );
  expect(consumeOAuthHandoff).toHaveBeenCalledWith(code, challenge);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith({
    nsec: "test-private-key",
    pubkey: "test-public-key",
    provider: "google",
    isNewUser: false,
  });
  expect(res.setHeader).toHaveBeenCalledWith(
    "Cache-Control",
    "no-store, private"
  );
});

it.each([
  { code },
  { code, verifier: "short" },
  { code: "../", verifier },
  null,
])(
  "rejects malformed credentials before consuming a handoff: %p",
  async (body) => {
    const res = response();
    await handler({ method: "POST", body } as any, res as any);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(consumeOAuthHandoff).not.toHaveBeenCalled();
  }
);

it("rejects expired, replayed and mismatched-verifier codes", async () => {
  const res = response();
  await handler(
    { method: "POST", body: { code, verifier } } as any,
    res as any
  );
  expect(res.status).toHaveBeenCalledWith(401);
});

it("does not consume a code when rate limited", async () => {
  jest.mocked(applyRateLimit).mockResolvedValue(false);
  const res = response();
  await handler(
    { method: "POST", body: { code, verifier } } as any,
    res as any
  );
  expect(consumeOAuthHandoff).not.toHaveBeenCalled();
});

it("requires POST", async () => {
  const res = response();
  await handler({ method: "GET" } as any, res as any);
  expect(res.status).toHaveBeenCalledWith(405);
});
