/** @jest-environment node */
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  nip44,
  verifyEvent,
} from "nostr-tools";
import type { SellerSession } from "@self-sown/domain";
import {
  closeSellerBunkerConnections,
  connectSellerBunker,
  signSellerEvent,
} from "../remote-signer";
import {
  createNip98AuthorizationHeaderAsync,
  createSellerMessagesListProofAsync,
  createSellerOrderStatusGiftWrapAsync,
  unwrapSellerOrderGiftWrap,
} from "../order-messages";

const mockSigner = {
  connect: jest.fn(),
  getPublicKey: jest.fn(),
  signEvent: jest.fn(),
  nip44Encrypt: jest.fn(),
  nip44Decrypt: jest.fn(),
  close: jest.fn(async () => {}),
};
jest.mock("nostr-tools/nip46", () => ({
  BunkerSigner: { fromBunker: () => mockSigner },
}));
const sellerKey = generateSecretKey();
const pubkey = getPublicKey(sellerKey);
const session: SellerSession = {
  authMethod: "bunker",
  pubkey,
  nsec: "",
  createdAt: 1,
  relays: ["wss://relay.example"],
  writeRelays: ["wss://relay.example"],
  bunker: {
    pubkey,
    relays: ["wss://relay.example"],
    clientNsec: nip19.nsecEncode(generateSecretKey()),
  },
};
beforeEach(() => {
  jest.clearAllMocks();
  mockSigner.connect.mockResolvedValue(undefined);
  mockSigner.getPublicKey.mockResolvedValue(pubkey);
  mockSigner.signEvent.mockImplementation(async (template) =>
    finalizeEvent(template, sellerKey)
  );
  mockSigner.nip44Encrypt.mockImplementation(async (peer, plaintext) =>
    nip44.encrypt(plaintext, nip44.getConversationKey(sellerKey, peer))
  );
  mockSigner.nip44Decrypt.mockImplementation(async (peer, ciphertext) =>
    nip44.decrypt(ciphertext, nip44.getConversationKey(sellerKey, peer))
  );
});
afterEach(closeSellerBunkerConnections);

it("connects without importing the seller private key", async () => {
  await expect(connectSellerBunker(session)).resolves.toBe(pubkey);
  expect(session.nsec).toBe("");
  expect(session.bunker?.clientNsec).not.toBe(nip19.nsecEncode(sellerKey));
});

it("verifies the signed event and binds its entire template", async () => {
  const template = {
    kind: 1,
    tags: [["t", "original"]],
    content: "original",
    created_at: 1,
  };
  expect(verifyEvent(await signSellerEvent(session, template))).toBe(true);
  mockSigner.signEvent.mockImplementationOnce(async () =>
    finalizeEvent({ ...template, content: "substituted" }, sellerKey)
  );
  await expect(signSellerEvent(session, template)).rejects.toThrow(
    "substituted event"
  );
  mockSigner.signEvent.mockImplementationOnce(async () =>
    finalizeEvent(template, generateSecretKey())
  );
  await expect(signSellerEvent(session, template)).rejects.toThrow(
    "invalid or substituted"
  );
});

it("signs order-list and HTTP authorization proofs remotely", async () => {
  expect(verifyEvent(await createSellerMessagesListProofAsync(session))).toBe(
    true
  );
  const header = await createNip98AuthorizationHeaderAsync({
    session,
    url: "https://self-sown.com/api/example",
    method: "POST",
    body: "{}",
  });
  const proof = JSON.parse(Buffer.from(header.slice(6), "base64").toString());
  expect(proof.pubkey).toBe(pubkey);
  expect(verifyEvent(proof)).toBe(true);
  expect(proof.tags).toContainEqual(["method", "POST"]);
  expect(proof.tags.find(([tag]: string[]) => tag === "payload")).toBeTruthy();
});

it("creates a remotely signed gift wrap that the recipient can decrypt", async () => {
  const buyerKey = generateSecretKey();
  const buyerPubkey = getPublicKey(buyerKey);
  const wrap = await createSellerOrderStatusGiftWrapAsync({
    session,
    buyerPubkey,
    orderId: "order-123",
    productAddress: `30402:${pubkey}:item-1`,
    status: "shipped",
    shipping: { carrier: "USPS", tracking: "12345" },
  });
  expect(verifyEvent(wrap)).toBe(true);
  const result = await unwrapSellerOrderGiftWrap({
    session: {
      ...session,
      authMethod: "nsec",
      bunker: undefined,
      pubkey: buyerPubkey,
      nsec: nip19.nsecEncode(buyerKey),
    },
    giftWrap: { ...wrap, kind: 1059, is_read: false },
  });
  expect(result.ok).toBe(true);
  const incoming = await createSellerOrderStatusGiftWrapAsync({
    session: {
      ...session,
      authMethod: "nsec",
      bunker: undefined,
      pubkey: buyerPubkey,
      nsec: nip19.nsecEncode(buyerKey),
    },
    buyerPubkey: pubkey,
    orderId: "order-456",
    productAddress: `30402:${buyerPubkey}:item-2`,
    status: "shipped",
  });
  const remotelyDecrypted = await unwrapSellerOrderGiftWrap({
    session,
    giftWrap: { ...incoming, kind: 1059, is_read: false },
  });
  expect(remotelyDecrypted.ok).toBe(true);
  expect(mockSigner.nip44Decrypt).toHaveBeenCalledTimes(2);
});

it("does not allow unencrypted remote-signer relays", async () => {
  await expect(
    connectSellerBunker({
      ...session,
      // nosemgrep: javascript.lang.security.detect-insecure-websocket.detect-insecure-websocket -- This occurrence is a test assertion, stored fixture, or comment about rejecting ws://.
      bunker: { ...session.bunker!, relays: ["ws://relay.example"] },
    })
  ).rejects.toThrow("Invalid remote signer session");
});
