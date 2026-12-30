/** @jest-environment node */

import { SimplePool } from "nostr-tools";
import type { SellerListingDraft } from "@self-sown/domain";

import {
  SellerNostrError,
  cacheSignedEvent,
  createSellerActionAuthEventTemplate,
  createSellerBlossomServersEventTemplate,
  createSellerListingDeleteEventTemplate,
  createSellerListingEventTemplate,
  createSellerProfileEventTemplate,
  createSellerRelayListEventTemplate,
  createSellerSessionFromNsec,
  createSignedSellerActionAuthEvent,
  createSignedStorefrontSlugAuthEvent,
  createSignedStripeConnectAuthEvent,
  deleteSellerListing,
  deserializeSellerSession,
  encodeSellerNpub,
  generateSellerNsecCredentials,
  publishSellerRelayList,
  publishSellerWalletMints,
  publishSignedEvent,
  publishSellerListing,
  signEventTemplate,
  serializeSellerSession,
  uploadSellerListingMedia,
  validateSellerNsec,
} from "../index";

describe("seller nostr helpers", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  test("generates and validates seller nsec credentials", () => {
    const credentials = generateSellerNsecCredentials();
    const validation = validateSellerNsec(credentials.nsec);

    expect(validation).toEqual({
      valid: true,
      normalized: credentials.nsec,
      pubkey: credentials.pubkey,
    });
  });

  test("serializes and restores seller sessions", () => {
    const { nsec, pubkey } = generateSellerNsecCredentials();
    const session = createSellerSessionFromNsec(nsec, {
      authMethod: "email",
      email: "seller@example.com",
      relays: ["wss://relay.damus.io"],
      writeRelays: ["wss://relay.primal.net"],
    });

    expect(session.pubkey).toBe(pubkey);
    expect(deserializeSellerSession(serializeSellerSession(session))).toEqual(
      session
    );
  });

  test("creates a signed stripe auth event for the seller session", () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );

    const event = createSignedStripeConnectAuthEvent(session);

    expect(event.kind).toBe(27235);
    expect(event.pubkey).toBe(session.pubkey);
    expect(event.tags).toEqual([["action", "stripe-connect"]]);
    expect(event.content).toBe("Authorize Stripe Connect account management");
  });

  test("creates generic signed auth events for seller-owned actions", () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );

    const event = createSignedSellerActionAuthEvent(
      session,
      "notification-email-write"
    );

    expect(event.kind).toBe(27235);
    expect(event.pubkey).toBe(session.pubkey);
    expect(event.tags).toEqual([["action", "notification-email-write"]]);
    expect(event.content).toBe("Authorize notification email updates");
  });

  test("binds storefront slug authorization to the exact API request", () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );

    const event = createSignedStorefrontSlugAuthEvent(
      session,
      "POST",
      "milk-market-farm"
    );

    expect(event.tags).toEqual([
      ["action", "storefront-slug-write"],
      ["method", "POST"],
      ["path", "/api/storefront/register-slug"],
      ["field", "slug", "milk-market-farm"],
    ]);

    expect(() =>
      createSignedStorefrontSlugAuthEvent(session, "POST", "")
    ).toThrow("A storefront slug is required");
  });

  test("builds auth templates for non-stripe actions", () => {
    const template = createSellerActionAuthEventTemplate(
      "seller-pubkey",
      "storefront-slug-write"
    );

    expect(template.pubkey).toBe("seller-pubkey");
    expect(template.tags).toEqual([["action", "storefront-slug-write"]]);
    expect(template.content).toBe("Authorize storefront slug updates");
  });

  test("throws when caching a signed event fails", async () => {
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: false,
    } as Response);
    global.fetch = fetchSpy as typeof fetch;

    await expect(
      cacheSignedEvent("http://127.0.0.1:5000", {
        id: "event-1",
        pubkey: "seller-pubkey",
        created_at: 1710000000,
        kind: 30019,
        tags: [["d", "seller-pubkey"]],
        content: "{}",
      })
    ).rejects.toThrow(
      new SellerNostrError(
        "Could not verify and save the content. Nothing was published; please try again."
      )
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:5000/api/db/cache-event",
      expect.objectContaining({
        method: "POST",
      })
    );
  });

  test("builds a seller listing event template with published_at metadata", () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );

    const template = createSellerListingEventTemplate(session, [
      ["d", "listing-d-tag"],
      ["summary", "Fresh milk."],
    ]);

    expect(template.kind).toBe(30402);
    expect(template.pubkey).toBe(session.pubkey);
    expect(template.content).toBe("Fresh milk.");
    expect(template.tags).toEqual(
      expect.arrayContaining([
        ["d", "listing-d-tag"],
        ["summary", "Fresh milk."],
        ["published_at", expect.any(String)],
      ])
    );
  });

  test("creates a seller listing delete event template", () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );

    const template = createSellerListingDeleteEventTemplate(session, [
      "listing-event",
    ]);

    expect(template.kind).toBe(5);
    expect(template.pubkey).toBe(session.pubkey);
    expect(template.tags).toEqual([["e", "listing-event"]]);
  });

  test("accepts a relay publish when at least one relay acknowledges it", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec,
      {
        writeRelays: ["wss://relay-one.example", "wss://relay-two.example"],
      }
    );
    const event = signEventTemplate(
      session,
      createSellerListingEventTemplate(session, [["d", "listing-d-tag"]])
    );
    jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([
        Promise.reject(new Error("relay one failed")),
        Promise.resolve("ok"),
      ] as never);

    await expect(publishSignedEvent(session, event)).resolves.toBeUndefined();
  });

  test("rejects a relay publish when no relay acknowledges it", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const event = signEventTemplate(
      session,
      createSellerListingEventTemplate(session, [["d", "listing-d-tag"]])
    );
    jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([
        Promise.reject(new Error("sensitive relay details")),
      ] as never);

    await expect(publishSignedEvent(session, event)).rejects.toThrow(
      new SellerNostrError(
        "The signed event could not be published to any relay."
      )
    );
  });

  test("rejects a relay publish when the pool returns no attempts", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const event = signEventTemplate(
      session,
      createSellerListingEventTemplate(session, [["d", "listing-d-tag"]])
    );
    jest.spyOn(SimplePool.prototype, "publish").mockReturnValue([] as never);

    await expect(publishSignedEvent(session, event)).rejects.toThrow(
      new SellerNostrError(
        "The signed event could not be published to any relay."
      )
    );
  });

  test("publishes seller listings with cached main, recommendation, and handler events", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => "",
      json: async () => ({ success: true }),
    } as Response);
    const publishSpy = jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.resolve("ok")] as never);
    global.fetch = fetchSpy as typeof fetch;

    const listingEvent = await publishSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      draft: {
        title: "Fresh milk",
        description: "Daily delivery.",
        images: ["https://example.com/milk.jpg"],
        price: "15",
        currency: "USD",
        categories: ["Milk"],
        location: "Jaipur",
        shippingType: "Free",
        shippingCost: "",
        pickupLocations: [],
        quantity: "2",
        status: "active",
      },
    });

    expect(listingEvent.kind).toBe(30402);
    expect(listingEvent.tags).toEqual(
      expect.arrayContaining([
        ["title", "Fresh milk"],
        ["status", "active"],
        ["published_at", expect.any(String)],
      ])
    );
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(publishSpy).toHaveBeenCalledTimes(3);
  });

  test("assesses and caches a listing before relay publication, even when relays reject it", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchSpy as typeof fetch;
    jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.reject(new Error("relay failed"))] as never);

    await expect(
      publishSellerListing({
        baseUrl: "http://127.0.0.1:5000",
        session,
        draft: {
          title: "Fresh milk",
          description: "Daily delivery.",
          images: ["https://example.com/milk.jpg"],
          price: "15",
          currency: "USD",
          categories: ["Milk"],
          location: "Jaipur",
          shippingType: "Free",
          shippingCost: "",
          pickupLocations: [],
          quantity: "2",
          status: "active",
        },
      })
    ).rejects.toThrow("could not be published");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  test("rejects a cache-failed listing and reuses the same signed event on retry", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest
      .fn()
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValue({ ok: true } as Response);
    const publishSpy = jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.resolve("ok")] as never);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation();
    global.fetch = fetchSpy as typeof fetch;
    const draft: SellerListingDraft = {
      title: "Fresh milk",
      description: "Daily delivery.",
      images: ["https://example.com/milk.jpg"],
      price: "15",
      currency: "USD",
      categories: ["Milk"],
      location: "Jaipur",
      shippingType: "Free" as const,
      shippingCost: "",
      pickupLocations: [],
      quantity: "2",
      status: "active" as const,
    };

    await expect(
      publishSellerListing({
        baseUrl: "http://127.0.0.1:5000",
        session,
        draft,
      })
    ).rejects.toThrow("Could not verify and save");

    const firstPublishedEvent = JSON.parse(fetchSpy.mock.calls[0]![1].body);
    expect(publishSpy).not.toHaveBeenCalled();
    expect(draft.dTag).toBe(
      firstPublishedEvent?.tags.find((tag: string[]) => tag[0] === "d")?.[1]
    );
    expect(warnSpy).not.toHaveBeenCalled();

    const retryEvent = await publishSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      draft,
    });

    expect(retryEvent.tags.find((tag) => tag[0] === "d")?.[1]).toBe(draft.dTag);
    expect(retryEvent.id).toBe(firstPublishedEvent?.id);
    expect(publishSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  test("makes same-second listing updates newer than the source event", async () => {
    const now = Math.floor(Date.now() / 1000);
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    global.fetch = jest.fn().mockResolvedValue({ ok: true } as Response);
    jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.resolve("ok")] as never);

    const listingEvent = await publishSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      existingEventId: "old-event",
      existingDTag: "stable-d-tag",
      draft: {
        eventId: "old-event",
        dTag: "stable-d-tag",
        sourceCreatedAt: now,
        title: "Updated milk",
        description: "Updated in the same second.",
        images: ["https://example.com/milk.jpg"],
        price: "15",
        currency: "USD",
        categories: ["Milk"],
        location: "Jaipur",
        shippingType: "Free",
        shippingCost: "",
        pickupLocations: [],
        quantity: "2",
        status: "inactive",
      },
    });

    expect(listingEvent.created_at).toBe(now + 1);
    expect(listingEvent.tags).toContainEqual(["published_at", String(now + 1)]);
  });

  test("continues after an auxiliary listing event fails to publish", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest.fn().mockResolvedValue({ ok: true } as Response);
    const publishSpy = jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValueOnce([Promise.resolve("ok")] as never)
      .mockReturnValueOnce([Promise.reject(new Error("aux failed"))] as never)
      .mockReturnValueOnce([Promise.resolve("ok")] as never);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation();
    global.fetch = fetchSpy as typeof fetch;

    await expect(
      publishSellerListing({
        baseUrl: "http://127.0.0.1:5000",
        session,
        draft: {
          title: "Fresh milk",
          description: "Daily delivery.",
          images: ["https://example.com/milk.jpg"],
          price: "15",
          currency: "USD",
          categories: ["Milk"],
          location: "Jaipur",
          shippingType: "Free",
          shippingCost: "",
          pickupLocations: [],
          quantity: "2",
          status: "active",
        },
      })
    ).resolves.toEqual(expect.objectContaining({ kind: 30402 }));

    expect(publishSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(warnSpy).toHaveBeenCalledWith(
      "Failed to publish auxiliary listing event.",
      expect.any(SellerNostrError)
    );
  });

  test("new listings with the same title still get different d tags", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => "",
      json: async () => ({ success: true }),
    } as Response);
    const publishSpy = jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.resolve("ok")] as never);
    global.fetch = fetchSpy as typeof fetch;

    const firstEvent = await publishSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      draft: {
        title: "Fresh milk",
        description: "Morning batch.",
        images: ["https://example.com/milk.jpg"],
        price: "15",
        currency: "USD",
        categories: ["Milk"],
        location: "Jaipur",
        shippingType: "Free",
        shippingCost: "",
        pickupLocations: [],
        quantity: "2",
        status: "active",
      },
    });

    const secondEvent = await publishSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      draft: {
        title: "Fresh milk",
        description: "Evening batch.",
        images: ["https://example.com/milk-2.jpg"],
        price: "16",
        currency: "USD",
        categories: ["Milk"],
        location: "Jaipur",
        shippingType: "Free",
        shippingCost: "",
        pickupLocations: [],
        quantity: "3",
        status: "active",
      },
    });

    expect(firstEvent.tags.find((tag) => tag[0] === "d")?.[1]).not.toEqual(
      secondEvent.tags.find((tag) => tag[0] === "d")?.[1]
    );
    expect(fetchSpy).toHaveBeenCalledTimes(6);
    expect(publishSpy).toHaveBeenCalledTimes(6);
  });

  test("publishing an updated listing preserves the d tag and deletes the old cached event", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => "",
      json: async () => ({ success: true }),
    } as Response);
    const publishSpy = jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.resolve("ok")] as never);
    global.fetch = fetchSpy as typeof fetch;

    const listingEvent = await publishSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      existingEventId: "old-listing-event",
      existingDTag: "stable-d-tag",
      draft: {
        eventId: "old-listing-event",
        dTag: "stable-d-tag",
        title: "Updated fresh milk",
        description: "Now with pickup.",
        images: ["https://example.com/milk.jpg"],
        price: "16",
        currency: "USD",
        categories: ["Milk"],
        location: "Jaipur",
        shippingType: "Pickup",
        shippingCost: "",
        pickupLocations: ["Farm gate"],
        quantity: "3",
        status: "inactive",
      },
    });

    expect(listingEvent.tags).toEqual(
      expect.arrayContaining([["d", "stable-d-tag"]])
    );
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(publishSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "http://127.0.0.1:5000/api/db/delete-events",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "x-signed-event": expect.any(String),
        }),
        body: JSON.stringify({ eventIds: ["old-listing-event"] }),
      })
    );
    const deleteRequest = fetchSpy.mock.calls.at(-1)?.[1] as
      | RequestInit
      | undefined;
    const deleteHeaders = deleteRequest?.headers as
      | Record<string, string>
      | undefined;
    const signedDeleteEvent = JSON.parse(
      deleteHeaders?.["x-signed-event"] ?? "{}"
    ) as { kind: number; pubkey: string; tags: string[][] };
    expect(signedDeleteEvent.kind).toBe(27235);
    expect(signedDeleteEvent.pubkey).toBe(session.pubkey);
    expect(signedDeleteEvent.tags).toEqual(
      expect.arrayContaining([
        ["action", "delete_cached_events"],
        ["method", "POST"],
        ["path", "/api/db/delete-events"],
        ["pubkey", session.pubkey],
        ["eventIds", "old-listing-event"],
      ])
    );
  });

  test("deletes seller listings by caching a delete event and deleting the cached event", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => "",
        json: async () => ({ success: true }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        text: async () => "",
        json: async () => ({ success: true }),
      } as Response);
    jest
      .spyOn(SimplePool.prototype, "publish")
      .mockReturnValue([Promise.resolve("ok")] as never);
    global.fetch = fetchSpy as typeof fetch;

    const deleteEvent = await deleteSellerListing({
      baseUrl: "http://127.0.0.1:5000",
      session,
      eventId: "listing-event",
    });

    expect(deleteEvent.kind).toBe(5);
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "http://127.0.0.1:5000/api/db/delete-events",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "x-signed-event": expect.any(String),
        }),
      })
    );
    const deleteRequest = fetchSpy.mock.calls.at(-1)?.[1] as
      | RequestInit
      | undefined;
    const deleteHeaders = deleteRequest?.headers as
      | Record<string, string>
      | undefined;
    const signedDeleteEvent = JSON.parse(
      deleteHeaders?.["x-signed-event"] ?? "{}"
    ) as { kind: number; pubkey: string; tags: string[][] };
    expect(signedDeleteEvent.kind).toBe(27235);
    expect(signedDeleteEvent.pubkey).toBe(session.pubkey);
    expect(signedDeleteEvent.tags).toEqual(
      expect.arrayContaining([
        ["action", "delete_cached_events"],
        ["method", "POST"],
        ["path", "/api/db/delete-events"],
        ["pubkey", session.pubkey],
        ["eventIds", "listing-event"],
      ])
    );
  });

  test("uploads seller listing media through the Blossom helper", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    const fetchSpy = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ allowed: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => "",
        json: async () => ({ success: true }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          url: "https://cdn.nostrcheck.me/image.jpg",
          sha256: "hash",
          size: 4,
          type: "image/jpeg",
        }),
      } as Response);
    global.fetch = fetchSpy as typeof fetch;
    const uploadBody = new Blob(["native-image"], { type: "image/jpeg" });

    const uploaded = await uploadSellerListingMedia({
      baseUrl: "http://127.0.0.1:5000",
      session,
      fileName: "image.jpg",
      mimeType: "image/jpeg",
      bytes: new Uint8Array([1, 2, 3, 4]),
      uploadBody,
    });

    expect(uploaded).toEqual({
      url: "https://cdn.nostrcheck.me/image.jpg",
      sha256: "hash",
      size: 4,
      mimeType: "image/jpeg",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(
      "http://127.0.0.1:5000/api/content/upload"
    );
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "https://cdn.nostrcheck.me/upload",
      expect.objectContaining({
        method: "PUT",
        body: uploadBody,
        headers: expect.objectContaining({
          "X-SHA-256":
            "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a",
        }),
      })
    );
  });

  test.each([false, undefined])(
    "never sends denied or unassessable upload bytes to Blossom: %s",
    async (allowed) => {
      const session = createSellerSessionFromNsec(
        generateSellerNsecCredentials().nsec
      );
      const fetchSpy = jest
        .fn()
        .mockResolvedValue({ ok: true, json: async () => ({ allowed }) });
      global.fetch = fetchSpy as typeof fetch;
      await expect(
        uploadSellerListingMedia({
          baseUrl: "https://self-sown.example",
          session,
          fileName: "image.jpg",
          mimeType: "image/jpeg",
          bytes: new Uint8Array([1, 2, 3]),
        })
      ).rejects.toThrow("withheld");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        "https://self-sown.example/api/content/upload"
      );
    }
  );

  test("does not broadcast a listing rejected by server content checks", async () => {
    const session = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec
    );
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 422 });
    const publishSpy = jest.spyOn(SimplePool.prototype, "publish");
    await expect(
      publishSellerListing({
        baseUrl: "https://self-sown.example",
        session,
        draft: {
          title: "Rejected product",
          description: "Rejected content",
          images: [],
          price: "6",
          currency: "USD",
          categories: ["Other"],
          location: "",
          shippingType: "Free",
          shippingCost: "",
          pickupLocations: [],
          quantity: "1",
          status: "active",
        },
      })
    ).rejects.toThrow("withheld");
    expect(publishSpy).not.toHaveBeenCalled();
  });
});

describe("account settings event builders", () => {
  const session = createSellerSessionFromNsec(
    generateSellerNsecCredentials().nsec,
    { relays: ["wss://relay.damus.io"] }
  );

  test("encodes the seller npub from the hex pubkey", () => {
    expect(encodeSellerNpub(session.pubkey)).toMatch(/^npub1/);
  });

  test("builds a kind:0 profile event template", () => {
    const template = createSellerProfileEventTemplate(
      session,
      JSON.stringify({ display_name: "Farm" })
    );
    expect(template.kind).toBe(0);
    expect(template.pubkey).toBe(session.pubkey);
    expect(template.tags).toEqual([]);
  });

  test("builds a NIP-65 relay list with read/write markers", () => {
    const template = createSellerRelayListEventTemplate(session, {
      all: ["wss://relay.damus.io"],
      read: ["wss://read.example.com"],
      write: ["wss://write.example.com"],
    });
    expect(template.kind).toBe(10002);
    expect(template.content).toBe("");
    expect(template.tags).toEqual([
      ["r", "wss://relay.damus.io"],
      ["r", "wss://read.example.com", "read"],
      ["r", "wss://write.example.com", "write"],
    ]);
  });

  test("publishes relay-list changes to old and new targets so a dead relay cannot block adding a working one", async () => {
    const staleSession = createSellerSessionFromNsec(
      generateSellerNsecCredentials().nsec,
      { writeRelays: ["wss://dead-relay.example.com"] }
    );
    const fetchSpy = jest.fn(async () => ({
      ok: true,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    global.fetch = fetchSpy;

    const publishedTo: string[][] = [];
    jest.spyOn(SimplePool.prototype, "publish").mockImplementation(((
      relays: string[]
    ) => {
      publishedTo.push([...relays]);
      return relays.map((relay) =>
        relay === "wss://dead-relay.example.com"
          ? Promise.reject(new Error("relay unreachable"))
          : Promise.resolve("")
      );
    }) as never);

    const signedEvent = await publishSellerRelayList({
      baseUrl: "http://127.0.0.1:5000",
      session: staleSession,
      relays: {
        all: ["wss://fresh-relay.example.com"],
        read: [],
        write: ["wss://write-only.example.com"],
      },
    });

    expect(signedEvent.kind).toBe(10002);
    const targets = publishedTo[0]!;
    // Old publish targets AND the new lists get the event; the dead relay
    // rejecting must not fail the publish while a fresh relay accepts it.
    expect(targets).toContain("wss://dead-relay.example.com");
    expect(targets).toContain("wss://fresh-relay.example.com");
    expect(targets).toContain("wss://write-only.example.com");
  });

  test("builds a kind:10063 Blossom server list", () => {
    const template = createSellerBlossomServersEventTemplate(session, [
      "https://cdn.nostrcheck.me",
    ]);
    expect(template.kind).toBe(10063);
    expect(template.tags).toEqual([["server", "https://cdn.nostrcheck.me"]]);
  });

  test("publishes a NIP-04 self-encrypted kind:17375 wallet event", async () => {
    const fetchSpy = jest.fn(async () => ({
      ok: true,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    global.fetch = fetchSpy;

    const publishSpy = jest
      .spyOn(SimplePool.prototype, "publish")
      .mockImplementation(() => [Promise.resolve("")] as never);

    const signedEvent = await publishSellerWalletMints({
      baseUrl: "http://127.0.0.1:5000",
      session,
      mints: ["https://mint.example.com", "https://mint.example.com"],
    });

    expect(signedEvent.kind).toBe(17375);
    expect(signedEvent.pubkey).toBe(session.pubkey);
    expect(signedEvent.content).not.toContain("mint.example.com");
    expect(signedEvent.content).toContain("?iv=");

    const { nip04, nip19 } = await import("nostr-tools");
    const decoded = nip19.decode(session.nsec);
    if (decoded.type !== "nsec") {
      throw new Error("Expected an nsec session key.");
    }
    const decrypted = await nip04.decrypt(
      decoded.data,
      session.pubkey,
      signedEvent.content
    );
    expect(JSON.parse(decrypted)).toEqual([
      ["mint", "https://mint.example.com"],
    ]);

    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:5000/api/db/cache-event",
      expect.objectContaining({ method: "POST" })
    );
    expect(publishSpy).toHaveBeenCalled();
  });
});
