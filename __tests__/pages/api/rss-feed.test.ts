import type { NextApiRequest, NextApiResponse } from "next";

const fetchAllProductsFromDb = jest.fn();
const filterAllowedPublicEvents = jest.fn();

jest.mock("@/utils/db/db-service", () => ({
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

describe("/rss.xml", () => {
  beforeEach(() => {
    fetchAllProductsFromDb.mockReset();
    filterAllowedPublicEvents.mockReset();
  });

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
