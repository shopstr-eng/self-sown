import type { NextApiRequest, NextApiResponse } from "next";

const mockQuery = jest.fn();
const fetchAllProductsFromDb = jest.fn();
const filterAllowedPublicEvents = jest.fn();

jest.mock("@/utils/db/db-service", () => ({
  getDbPool: () => ({ query: (...args: unknown[]) => mockQuery(...args) }),
  fetchAllProductsFromDb: (...args: unknown[]) =>
    fetchAllProductsFromDb(...args),
}));
jest.mock("@/utils/server/content-moderation", () => ({
  MARKETPLACE_LIST_DEADLINE_MS: 1000,
  filterAllowedPublicEvents: (...args: unknown[]) =>
    filterAllowedPublicEvents(...args),
}));

import handler from "@/pages/api/rss.xml";

function listing(id: string, title: string, topics: string[]) {
  return {
    id,
    pubkey: "a".repeat(64),
    created_at: 1_765_000_000,
    kind: 30402,
    content: "",
    sig: "",
    tags: [
      ["d", id],
      ["title", title],
      ["price", "5", "USD"],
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
  fetchAllProductsFromDb.mockReset();
  filterAllowedPublicEvents.mockReset();
});

describe("/rss.xml", () => {
  it("leaves out off-topic and moderation-withheld listings", async () => {
    fetchAllProductsFromDb.mockResolvedValue([
      listing("eggs", "Pasture Eggs", ["eggs"]),
      listing("ornament", "Pet Photo Ornament", ["pet-gifts"]),
      listing("preflight", "Podcast Feed Preflight", ["services"]),
      listing("withheld", "Withheld Honey", ["honey"]),
    ]);
    filterAllowedPublicEvents.mockImplementation(
      async (events: Array<{ id: string }>) =>
        events.filter((event) => event.id !== "withheld")
    );

    const body = await render();

    expect(body).toContain("Pasture Eggs");
    expect(body).not.toContain("Pet Photo Ornament");
    expect(body).not.toContain("Podcast Feed Preflight");
    expect(body).not.toContain("Withheld Honey");
    expect(filterAllowedPublicEvents).toHaveBeenCalledWith(
      [
        expect.objectContaining({ id: "eggs" }),
        expect.objectContaining({ id: "withheld" }),
      ],
      { deadlineMs: 1000 }
    );
  });
});

test("uses direct verified TLS domains, preserves GUIDs and keeps hidden sellers on platform", async () => {
  const honey = listing("honey", "Honey Cajeta", ["honey"]);
  const other = {
    ...listing("other", "Baked Bread", ["bread"]),
    pubkey: "b".repeat(64),
  };
  fetchAllProductsFromDb.mockResolvedValue([honey, other]);
  filterAllowedPublicEvents.mockImplementation((events) => events);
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
  const gone = {
    ...listing("ghee", "Pasture Ghee", ["dairy"]),
    pubkey: "c".repeat(64),
  };
  fetchAllProductsFromDb.mockResolvedValue([live, gone]);
  filterAllowedPublicEvents.mockImplementation((events) => events);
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
  fetchAllProductsFromDb.mockResolvedValue([honey]);
  filterAllowedPublicEvents.mockImplementation((events) => events);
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
