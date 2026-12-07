import { waitFor } from "@testing-library/react";
import { BLASTR_RELAY } from "@self-sown/domain";
import { createNostrProfileEvent } from "../nostr-helper-functions";
import { requirePublicContent } from "@/utils/content-policy";
import {
  cacheEventToDatabase,
  trackFailedRelayPublish,
} from "@/utils/db/db-client";

jest.mock("@/utils/db/db-client", () => ({
  cacheEventToDatabase: jest.fn().mockResolvedValue(undefined),
  deleteEventsFromDatabase: jest.fn(),
  trackFailedRelayPublish: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/utils/timeout", () => ({
  newPromiseWithTimeout: (fn: any) =>
    new Promise((resolve, reject) => fn(resolve, reject)),
}));

jest.mock("@/utils/content-policy", () => ({
  requirePublicContent: jest.fn(),
}));

const mockRequirePublicContent = requirePublicContent as jest.Mock;
const mockCacheEventToDatabase = cacheEventToDatabase as jest.Mock;
const mockTrackFailedRelayPublish = trackFailedRelayPublish as jest.Mock;

describe("createNostrProfileEvent", () => {
  const signedEvent = {
    id: "profile-event-1",
    pubkey: "user-pubkey",
    created_at: 12345,
    kind: 0,
    tags: [],
    content: '{"name":"alice"}',
    sig: "sig",
  };

  const signer = {
    sign: jest.fn().mockResolvedValue(signedEvent),
    getPubKey: jest.fn().mockResolvedValue("user-pubkey"),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockRequirePublicContent.mockReset().mockResolvedValue(undefined);
    localStorage.clear();
    localStorage.setItem(
      "writeRelays",
      JSON.stringify(["wss://relay.example"])
    );
    localStorage.setItem("relays", JSON.stringify([]));
  });

  test("caches the signed profile event once and resolves before relay publish settles", async () => {
    let resolvePublish!: () => void;
    const nostr = {
      publish: jest.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          resolvePublish = resolve;
        })
      ),
    } as any;

    const profileSavePromise = createNostrProfileEvent(
      nostr,
      signer,
      signedEvent.content
    );
    const result = await profileSavePromise;

    expect(result).toEqual(signedEvent);
    expect(mockRequirePublicContent).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 0, content: signedEvent.content })
    );
    expect(mockCacheEventToDatabase).toHaveBeenCalledTimes(1);
    expect(mockCacheEventToDatabase).toHaveBeenCalledWith(signedEvent);
    expect(nostr.publish).toHaveBeenCalledTimes(1);

    resolvePublish();
  });

  test("does not sign, cache or publish a profile when content assessment fails", async () => {
    const error = new Error("Content assessment unavailable");
    mockRequirePublicContent.mockRejectedValueOnce(error);
    const nostr = { publish: jest.fn() } as any;

    await expect(
      createNostrProfileEvent(nostr, signer, signedEvent.content)
    ).rejects.toThrow(error);

    expect(signer.sign).not.toHaveBeenCalled();
    expect(mockCacheEventToDatabase).not.toHaveBeenCalled();
    expect(nostr.publish).not.toHaveBeenCalled();
    expect(mockTrackFailedRelayPublish).not.toHaveBeenCalled();
  });

  test("tracks failed relay publishes in the background without rejecting the caller", async () => {
    const publishError = new Error("relay failed");
    const nostr = {
      publish: jest.fn().mockRejectedValue(publishError),
    } as any;

    await expect(
      createNostrProfileEvent(nostr, signer, signedEvent.content)
    ).resolves.toEqual(signedEvent);

    await waitFor(() => {
      expect(mockTrackFailedRelayPublish).toHaveBeenCalledWith(
        signedEvent.id,
        signedEvent,
        expect.arrayContaining(["wss://relay.example", BLASTR_RELAY]),
        signer
      );
    });
  });
});
