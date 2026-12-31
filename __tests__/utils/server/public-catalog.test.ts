/** @jest-environment node */

import type { NostrEvent } from "@/utils/types/types";

const fetchAllProductsPageFromDb = jest.fn();
const fetchProductsByPubkeyPageFromDb = jest.fn();
const getAuthedSellerPubkeys = jest.fn();

jest.mock("@/utils/db/db-service", () => ({
  fetchAllProductsPageFromDb: (...args: unknown[]) =>
    fetchAllProductsPageFromDb(...args),
  fetchProductsByPubkeyPageFromDb: (...args: unknown[]) =>
    fetchProductsByPubkeyPageFromDb(...args),
  getAuthedSellerPubkeys: (...args: unknown[]) =>
    getAuthedSellerPubkeys(...args),
}));

import {
  fetchMarketplaceCatalogEvents,
  fetchSellerCatalogEvents,
} from "@/utils/server/public-catalog";

const SELLER = "a".repeat(64);

function listing(
  id: string,
  overrides: Partial<NostrEvent> & { tags?: string[][] } = {}
): NostrEvent {
  return {
    id,
    pubkey: SELLER,
    created_at: 1_765_000_000,
    kind: 30402,
    content: "",
    sig: "",
    tags: [
      ["d", id],
      ["title", id],
      ["price", "5", "USD"],
      ["image", "https://cdn.example.com/item.jpg"],
    ],
    ...overrides,
  } as NostrEvent;
}

beforeEach(() => {
  fetchAllProductsPageFromDb.mockReset();
  fetchProductsByPubkeyPageFromDb.mockReset();
  getAuthedSellerPubkeys.mockReset();
});

describe("fetchMarketplaceCatalogEvents", () => {
  it("pages through the full catalog and keeps only marketplace-visible listings", async () => {
    getAuthedSellerPubkeys.mockResolvedValue([SELLER]);
    fetchAllProductsPageFromDb
      .mockResolvedValueOnce({
        events: [listing("eggs")],
        nextOffset: 500,
      })
      .mockResolvedValueOnce({
        events: [
          listing("honey"),
          listing("outsider", { pubkey: "b".repeat(64) }),
        ],
        nextOffset: null,
      });

    const events = await fetchMarketplaceCatalogEvents();
    expect(events.map((event) => event.id)).toEqual(["eggs", "honey"]);
  });

  it("fails closed when the listing-password allowlist cannot be loaded", async () => {
    getAuthedSellerPubkeys.mockRejectedValue(new Error("db down"));
    await expect(fetchMarketplaceCatalogEvents()).rejects.toThrow("db down");
    expect(fetchAllProductsPageFromDb).not.toHaveBeenCalled();
  });
});

describe("fetchSellerCatalogEvents", () => {
  it("pages through one seller's listings", async () => {
    fetchProductsByPubkeyPageFromDb
      .mockResolvedValueOnce({
        events: [listing("eggs")],
        nextOffset: 500,
      })
      .mockResolvedValueOnce({
        events: [listing("honey")],
        nextOffset: null,
      });

    const events = await fetchSellerCatalogEvents(SELLER);
    expect(events.map((event) => event.id)).toEqual(["eggs", "honey"]);
    expect(fetchProductsByPubkeyPageFromDb).toHaveBeenNthCalledWith(
      1,
      SELLER,
      500,
      0
    );
  });
});
