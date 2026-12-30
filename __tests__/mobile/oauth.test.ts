/** @jest-environment node */
import { createHash } from "crypto";
import { signInWithOAuth } from "@/apps/mobile/lib/oauth";

const mockBrowser = jest.fn();
jest.mock(
  "expo-web-browser",
  () => ({
    openAuthSessionAsync: (...args: unknown[]) => mockBrowser(...args),
  }),
  { virtual: true }
);
jest.mock(
  "expo-crypto",
  () => ({
    CryptoDigestAlgorithm: { SHA256: "SHA256" },
    getRandomBytesAsync: async () => new Uint8Array(32).fill(17),
    digestStringAsync: async (_algorithm: unknown, value: string) =>
      jest
        .requireActual("crypto")
        .createHash("sha256")
        .update(value)
        .digest("hex"),
  }),
  { virtual: true }
);
jest.mock("../../apps/mobile/lib/api-base-url", () => ({
  getApiBaseUrl: () => "https://self-sown.com",
}));
jest.mock(
  "@self-sown/nostr",
  () => ({
    createSellerSessionFromNsec: (nsec: string, options: object) => ({
      nsec,
      pubkey: "seller-public-key",
      ...options,
    }),
  }),
  { virtual: true }
);
const code = "a".repeat(64);
const verifier = "11".repeat(32);
const challenge = createHash("sha256").update(verifier).digest("hex");
const mockFetch = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch;
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      nsec: "test-key",
      pubkey: "seller-public-key",
      provider: "google",
    }),
  });
  mockBrowser.mockResolvedValue({
    type: "success",
    url: `selfsown://oauth-return?code=${code}&state=${challenge}`,
  });
});

it("binds the browser callback to its verifier and reuses the returned seller identity", async () => {
  await expect(signInWithOAuth("google")).resolves.toMatchObject({
    authMethod: "google",
    pubkey: "seller-public-key",
  });
  const start = new URL(mockBrowser.mock.calls[0][0]);
  expect(start.searchParams.get("mobile_challenge")).toBe(challenge);
  expect(start.searchParams.get("provider")).toBe("google");
  expect(start.searchParams.get("redirect_uri")).toBe(
    "https://self-sown.com/api/auth/oauth-callback"
  );
  expect(start.toString()).not.toContain(verifier);
  expect(mockFetch).toHaveBeenCalledWith(
    "https://self-sown.com/api/auth/mobile-oauth-handoff",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ code, verifier }),
    })
  );
});

it.each(["cancel", "dismiss"])(
  "does not exchange credentials after %s",
  async (type) => {
    mockBrowser.mockResolvedValue({ type });
    await expect(signInWithOAuth("google")).resolves.toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  }
);

it("returns to the menu when the provider declines authorization", async () => {
  mockBrowser.mockResolvedValue({
    type: "success",
    url: `selfsown://oauth-return?error=cancelled&state=${challenge}`,
  });
  await expect(signInWithOAuth("google")).resolves.toBeNull();
  expect(mockFetch).not.toHaveBeenCalled();
});

it.each([
  `selfsown://oauth-return?code=${code}&state=wrong`,
  `https://attacker.example?code=${code}&state=${challenge}`,
  `selfsown://other?code=${code}&state=${challenge}`,
  `selfsown://oauth-return?state=${challenge}`,
])(
  "rejects substituted callbacks without sending the verifier: %s",
  async (url) => {
    mockBrowser.mockResolvedValue({ type: "success", url });
    await expect(signInWithOAuth("google")).rejects.toThrow(
      "Invalid sign-in response"
    );
    expect(mockFetch).not.toHaveBeenCalled();
  }
);

it("rejects a provider substitution", async () => {
  await expect(signInWithOAuth("apple")).rejects.toThrow(
    "Invalid sign-in account"
  );
});

it("reports an expired or already consumed handoff", async () => {
  mockFetch.mockResolvedValue({
    ok: false,
    json: async () => ({ error: "Sign-in expired." }),
  });
  await expect(signInWithOAuth("google")).rejects.toThrow("Sign-in expired");
});
