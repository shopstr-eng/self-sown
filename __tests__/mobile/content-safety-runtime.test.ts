/** @jest-environment node */
import type { SellerSession } from "@self-sown/domain";
import type { Event, EventTemplate } from "nostr-tools";

const mockValues = new Map<string, string>();
const mockRead = jest.fn(async (key: string) => mockValues.get(key) ?? null);
const mockWrite = jest.fn(async (key: string, value: string) => {
  mockValues.set(key, value);
});
const mockPublish = jest.fn(async () => {});
const mockCache = jest.fn(async () => {});
const mockSign = jest.fn(
  async (_session: unknown, template: EventTemplate) => template
);
const mockEncrypt = jest.fn(
  async (_session: unknown, _pubkey: string, value: string) =>
    `encrypted:${value}`
);
const mockDecrypt = jest.fn(
  async (_session: unknown, _pubkey: string, value: string) =>
    value.slice("encrypted:".length)
);
const mockEvents: Event[] = [];
let mockOffline = false;

jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({
    __esModule: true,
    default: {
      getItem: (...args: [string]) => mockRead(...args),
      setItem: (...args: [string, string]) => mockWrite(...args),
    },
  }),
  { virtual: true }
);
jest.mock("@self-sown/nostr", () => ({
  publishSignedEvent: (...args: unknown[]) => mockPublish(...(args as [])),
  cacheSignedEvent: (...args: unknown[]) => mockCache(...(args as [])),
  signSellerEvent: (...args: [unknown, EventTemplate]) => mockSign(...args),
  sellerEncrypt: (...args: [unknown, string, string]) => mockEncrypt(...args),
  sellerDecrypt: (...args: [unknown, string, string]) => mockDecrypt(...args),
}));
jest.mock("../../apps/mobile/lib/api-base-url", () => ({
  getApiBaseUrl: () => "https://example.com",
}));
jest.mock("nostr-tools", () => ({
  ...jest.requireActual("nostr-tools"),
  verifyEvent: () => true,
  SimplePool: class {
    close() {}
    subscribeMany(
      _relays: string[],
      _filters: unknown,
      handlers: {
        onevent: (event: Event) => void;
        oneose: () => void;
        onclose: () => void;
      }
    ) {
      void Promise.resolve().then(() => {
        if (mockOffline) {
          handlers.onclose();
          return;
        }
        mockEvents.forEach(handlers.onevent);
        handlers.oneose();
      });
      return { close() {} };
    }
  },
}));

const {
  loadBlockedAccounts,
  setAccountBlocked,
  syncAccountBlock,
  safetyStorageKey,
  reportPublicContent,
  decodeSafetyPubkey,
  importBlockedAccounts,
} =
  require("../../apps/mobile/lib/content-safety-runtime") as typeof import("../../apps/mobile/lib/content-safety-runtime");

const owner = "a".repeat(64);
const target = "b".repeat(64);
const other = "c".repeat(64);
const session: SellerSession = {
  pubkey: owner,
  nsec: "",
  authMethod: "nsec",
  createdAt: 1,
  relays: ["wss://read.example"],
  writeRelays: ["wss://write.example"],
};

beforeEach(() => {
  mockValues.clear();
  mockEvents.length = 0;
  mockOffline = false;
  jest.clearAllMocks();
});
describe("mobile safety persistence and publishing", () => {
  it("isolates account block lists across sign-outs and preserves concurrent updates", async () => {
    await Promise.all([
      setAccountBlocked(owner, target, true),
      setAccountBlocked(owner, other, true),
    ]);
    expect(await loadBlockedAccounts(owner)).toEqual([target, other]);
    expect(await loadBlockedAccounts(other)).toEqual([]);
    await setAccountBlocked(owner, target, false);
    expect(await loadBlockedAccounts(owner)).toEqual([other]);
  });
  it("fails loudly on corrupt storage and failed writes", async () => {
    mockValues.set(safetyStorageKey(owner), "{");
    await expect(loadBlockedAccounts(owner)).rejects.toThrow();
    mockValues.clear();
    mockWrite.mockRejectedValueOnce(new Error("disk full"));
    await expect(setAccountBlocked(owner, target, true)).rejects.toThrow(
      "disk full"
    );
    expect(await loadBlockedAccounts(owner)).toEqual([]);
  });
  it("signs and publishes public reports, with relay errors exposed", async () => {
    await reportPublicContent(session, { pubkey: target }, "spam");
    expect(mockSign).toHaveBeenCalledWith(
      session,
      expect.objectContaining({
        kind: 1984,
        content: "",
        tags: [["p", target, "spam"]],
      })
    );
    mockPublish.mockRejectedValueOnce(new Error("relay rejected"));
    await expect(
      reportPublicContent(session, { pubkey: target }, "spam")
    ).rejects.toThrow("relay rejected");
  });
  it("distinguishes relay publication from a failed Self-sown cache receipt", async () => {
    mockCache.mockRejectedValueOnce(new Error("server unavailable"));
    expect(
      await reportPublicContent(session, { pubkey: target }, "spam")
    ).toEqual({
      event: expect.objectContaining({ kind: 1984 }),
      cached: false,
    });
  });
  it("rejects private keys rather than treating them as public identities", () => {
    expect(decodeSafetyPubkey(target.toUpperCase())).toBe(target);
    expect(() => decodeSafetyPubkey("nsec1invalid")).toThrow();
  });
  it("preserves public and encrypted mute entries when publishing an encrypted block", async () => {
    mockEvents.push({
      kind: 10000,
      pubkey: owner,
      created_at: 10,
      id: "d".repeat(64),
      tags: [
        ["t", "topic"],
        ["p", other],
      ],
      content: `encrypted:${JSON.stringify([["word", "secret-word"]])}`,
    } as Event);
    const accounts = await syncAccountBlock(session, target, true);
    expect(mockSign).toHaveBeenCalledWith(
      session,
      expect.objectContaining({
        kind: 10000,
        tags: [
          ["t", "topic"],
          ["p", other],
        ],
        content: `encrypted:${JSON.stringify([
          ["word", "secret-word"],
          ["p", target],
        ])}`,
      })
    );
    expect(accounts.sort()).toEqual([target, other].sort());
  });
  it("removes only the requested account when unblocking on relays", async () => {
    mockEvents.push({
      kind: 10000,
      pubkey: owner,
      created_at: 10,
      id: "d".repeat(64),
      tags: [
        ["p", target],
        ["p", other],
      ],
      content: `encrypted:${JSON.stringify([
        ["p", target],
        ["word", "private"],
      ])}`,
    } as Event);
    await setAccountBlocked(owner, target, true);
    expect(await syncAccountBlock(session, target, false)).toEqual([other]);
    expect(mockSign).toHaveBeenCalledWith(
      session,
      expect.objectContaining({
        tags: [["p", other]],
        content: `encrypted:${JSON.stringify([["word", "private"]])}`,
      })
    );
  });
  it("imports public and private account mutes without discarding local blocks or publishing", async () => {
    await setAccountBlocked(owner, target, true);
    mockEvents.push({
      kind: 10000,
      pubkey: owner,
      created_at: 10,
      id: "d".repeat(64),
      sig: "f".repeat(128),
      tags: [
        ["p", other],
        ["word", "topic"],
      ],
      content: `encrypted:${JSON.stringify([["p", "e".repeat(64)]])}`,
    });
    expect((await importBlockedAccounts(session)).sort()).toEqual(
      [target, other, "e".repeat(64)].sort()
    );
    expect(mockPublish).not.toHaveBeenCalled();
  });
  it("does not overwrite a list when relay reads fail", async () => {
    mockOffline = true;
    await expect(syncAccountBlock(session, target, true)).rejects.toThrow(
      "not overwritten"
    );
    expect(mockPublish).not.toHaveBeenCalled();
    expect(mockWrite).not.toHaveBeenCalled();
  });
  it("does not overwrite an unreadable encrypted list or claim publish success", async () => {
    mockEvents.push({
      kind: 10000,
      pubkey: owner,
      created_at: 10,
      id: "d".repeat(64),
      tags: [],
      content: "encrypted:corrupt",
    } as unknown as Event);
    await expect(syncAccountBlock(session, target, true)).rejects.toThrow();
    expect(mockPublish).not.toHaveBeenCalled();
    mockEvents[0]!.content = "";
    mockPublish.mockRejectedValueOnce(new Error("relay rejected"));
    await expect(syncAccountBlock(session, target, true)).rejects.toThrow(
      "relay rejected"
    );
    expect(mockWrite).not.toHaveBeenCalled();
  });
  it("refuses legacy encrypted lists rather than dropping unknown entries", async () => {
    mockEvents.push({
      kind: 10000,
      pubkey: owner,
      created_at: 10,
      id: "d".repeat(64),
      sig: "f".repeat(128),
      tags: [],
      content: "legacy?iv=abc",
    } as Event);
    await expect(syncAccountBlock(session, target, true)).rejects.toThrow(
      "legacy NIP-04"
    );
    expect(mockPublish).not.toHaveBeenCalled();
  });
  it("does not treat a future-dated list as an empty list", async () => {
    mockEvents.push({
      kind: 10000,
      pubkey: owner,
      created_at: Math.floor(Date.now() / 1000) + 600,
      id: "d".repeat(64),
      sig: "f".repeat(128),
      tags: [["p", other]],
      content: "",
    });
    await expect(syncAccountBlock(session, target, true)).rejects.toThrow(
      "future timestamp"
    );
    expect(mockPublish).not.toHaveBeenCalled();
  });
  it("reports when relays accepted a mute-list update but saving locally failed", async () => {
    mockWrite.mockRejectedValueOnce(new Error("disk full"));
    await expect(syncAccountBlock(session, target, true)).rejects.toThrow(
      "reached a relay"
    );
    expect(mockPublish).toHaveBeenCalled();
  });
  it("bounds relay confirmation waits without claiming that publication was cancelled", async () => {
    jest.useFakeTimers();
    try {
      mockPublish.mockImplementationOnce(() => new Promise<void>(() => {}));
      const pending = expect(
        reportPublicContent(session, { pubkey: target }, "spam")
      ).rejects.toThrow("may still reach relays");
      await jest.advanceTimersByTimeAsync(12000);
      await pending;
    } finally {
      jest.useRealTimers();
    }
  });
});
