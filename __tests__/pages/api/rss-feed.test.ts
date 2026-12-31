import type { NextApiRequest, NextApiResponse } from "next";

const mockQuery = jest.fn();
const fetchAllProductsPageFromDb = jest.fn();
const getAuthedSellerPubkeys = jest.fn();

jest.mock("@/utils/db/db-service", () => ({
  getDbPool: () => ({ query: (...args: unknown[]) => mockQuery(...args) }),
  fetchAllProductsPageFromDb: (...args: unknown[]) =>
    fetchAllProductsPageFromDb(...args),
  getAuthedSellerPubkeys: (...args: unknown[]) =>
    getAuthedSellerPubkeys(...args),
}));

import handler from "@/pages/api/rss.xml";

const SELLER = "a".repeat(64);

function listing(id: string, title: string, topics: string[], pubkey = SELLER) {
  return {
    id,
    pubkey,
    created_at: 1_765_000_000,
    kind: 30402,
    content: "",
    sig: "",
    tags: [
      ["d", id],
      ["title", title],
      ["price", "5", "USD"],
      ["image", "https://cdn.example.com/item.jpg"],
      ...topics.map((topic) => ["t", topic]),
    ],
  };
}

async function render() {
  let body = "";
  const res = {
    setHeader: jest.fn(),
    status: jest.fn().mockReturnThis(),
    send: jest.fn((value: string) => {
      body = value;
    }),
  } as unknown as NextApiResponse;
  await handler({} as NextApiRequest, res);
  return body;
}

beforeEach(() => {
  mockQuery.mockReset().mockResolvedValue({ rows: [] });
  fetchAllProductsPageFromDb.mockReset();
  getAuthedSellerPubkeys
    .mockReset()
    .mockResolvedValue([SELLER, "b".repeat(64)]);
});

describe("/rss.xml", () => {
  it("leaves out off-topic and non-marketplace listings", async () => {
    fetchAllProductsPageFromDb.mockResolvedValue({
      events: [
        listing("eggs", "Pasture Eggs", ["eggs"]),
        listing("ornament", "Pet Photo Ornament", ["pet-gifts"]),
        listing("preflight", "Podcast Feed Preflight", ["services"]),
        {
          ...listing("no-image", "No Photo Milk", ["dairy"]),
          tags: [
            ["d", "no-image"],
            ["title", "No Photo Milk"],
            ["price", "5", "USD"],
            ["t", "dairy"],
          ],
        },
        listing("outsider", "Hidden Farm Eggs", ["eggs"], "d".repeat(64)),
      ],
      nextOffset: null,
    });
    getAuthedSellerPubkeys.mockResolvedValue([SELLER]);

    const body = await render();

    expect(body).toContain("Pasture Eggs");
    expect(body).not.toContain("Pet Photo Ornament");
    expect(body).not.toContain("Podcast Feed Preflight");
    expect(body).not.toContain("No Photo Milk");
    expect(body).not.toContain("Hidden Farm Eggs");
  });

  it("includes every marketplace listing, not just the newest page", async () => {
    const first = listing("eggs", "Pasture Eggs", ["eggs"]);
    const later = listing("honey", "Wildflower Honey", ["honey"]);
    fetchAllProductsPageFromDb
      .mockResolvedValueOnce({ events: [first], nextOffset: 500 })
      .mockResolvedValueOnce({ events: [later], nextOffset: null });

    const body = await render();

    expect(body).toContain("Pasture Eggs");
    expect(body).toContain("Wildflower Honey");
    expect(fetchAllProductsPageFromDb).toHaveBeenNthCalledWith(1, 500, 0);
    expect(fetchAllProductsPageFromDb).toHaveBeenNthCalledWith(2, 500, 500);
  });
});

test("uses direct verified TLS domains, preserves GUIDs and keeps hidden sellers on platform", async () => {
  const honey = listing("honey", "Honey Cajeta", ["honey"]);
  const other = listing("other", "Baked Bread", ["bread"], "b".repeat(64));
  fetchAllProductsPageFromDb.mockResolvedValue({
    events: [honey, other],
    nextOffset: null,
  });
  mockQuery
    .mockResolvedValueOnce({
      rows: [
        {
          pubkey: honey.pubkey,
          domain: "naughtygoat.co",
          membership: { current_period_end: "2099-01-01" },
        },
        {
          pubkey: other.pubkey,
          domain: "hidden.example",
          membership: { current_period_end: "2020-01-01" },
        },
      ],
    })
    .mockResolvedValueOnce({
      rows: [
        { ...honey, title: "Honey Cajeta" },
        { ...other, title: "Baked Bread" },
      ],
    });
  const xml = await render();
  expect(mockQuery.mock.calls[0][0]).toMatch(
    /verified=true AND d.tls_status='active'/
  );
  expect(xml).toContain(
    "<link>https://naughtygoat.co/listing/Honey-Cajeta</link>"
  );
  expect(xml).toContain('<guid isPermaLink="false">honey</guid>');
  expect(xml).not.toContain("hidden.example");
  expect(xml).toContain("/listing/Baked-Bread</link>");
  expect(mockQuery).toHaveBeenCalledTimes(3);
});

test("leaves out listings whose seller profile is a deletion tombstone", async () => {
  const live = listing("eggs", "Pasture Eggs", ["eggs"]);
  const gone = listing("ghee", "Pasture Ghee", ["dairy"], "c".repeat(64));
  fetchAllProductsPageFromDb.mockResolvedValue({
    events: [live, gone],
    nextOffset: null,
  });
  getAuthedSellerPubkeys.mockResolvedValue([SELLER, "c".repeat(64)]);
  mockQuery
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({
      rows: [
        { ...live, title: "Pasture Eggs" },
        { ...gone, title: "Pasture Ghee" },
      ],
    })
    .mockResolvedValueOnce({
      rows: [
        {
          pubkey: gone.pubkey,
          content: JSON.stringify({
            name: "Deleted Account",
            about: "Deleted Account",
            deleted: true,
          }),
        },
      ],
    });

  const xml = await render();
  expect(xml).toContain("Pasture Eggs");
  expect(xml).not.toContain("Pasture Ghee");
});

test("does not link another seller’s slug when domain lookup fails", async () => {
  const honey = listing("honey", "Honey Cajeta", ["honey"]);
  fetchAllProductsPageFromDb.mockResolvedValue({
    events: [honey],
    nextOffset: null,
  });
  mockQuery.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({
    rows: [
      { id: "new", pubkey: "b".repeat(64), title: "Honey Cajeta" },
      { ...honey, title: "Honey Cajeta" },
    ],
  });
  const spy = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await render()).toContain("/listing/honey</link>");
  } finally {
    spy.mockRestore();
  }
});
