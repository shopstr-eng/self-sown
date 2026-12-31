/** @jest-environment node */

import type { NextApiRequest, NextApiResponse } from "next";

const mockQuery = jest.fn();
const fetchAllProductsPageFromDb = jest.fn();
const getAuthedSellerPubkeys = jest.fn();
const satsToUSD = jest.fn();

jest.mock("@/utils/db/db-service", () => ({
  getDbPool: () => ({ query: (...args: unknown[]) => mockQuery(...args) }),
  fetchAllProductsPageFromDb: (...args: unknown[]) =>
    fetchAllProductsPageFromDb(...args),
  getAuthedSellerPubkeys: (...args: unknown[]) =>
    getAuthedSellerPubkeys(...args),
}));

jest.mock("@/utils/stripe/currency", () => {
  const actual = jest.requireActual("@/utils/stripe/currency");
  return {
    ...actual,
    satsToUSD: (...args: unknown[]) => satsToUSD(...args),
  };
});

import xmlHandler from "@/pages/api/feeds/products.xml";
import csvHandler from "@/pages/api/feeds/products.csv";

const SELLER = "a".repeat(64);

function listing(
  id: string,
  title: string,
  extras: string[][] = [],
  pubkey = SELLER
) {
  return {
    id,
    pubkey,
    created_at: 1_765_000_000,
    kind: 30402,
    content: "Farm fresh.",
    sig: "",
    tags: [
      ["d", id],
      ["title", title],
      ["price", "5", "USD"],
      ["image", "https://cdn.example.com/item.jpg"],
      ["t", "eggs"],
      ...extras,
    ],
  };
}

async function render(
  handler: typeof xmlHandler,
  method = "GET"
): Promise<{
  body: string;
  headers: Record<string, string>;
  status: number;
}> {
  let body = "";
  let status = 0;
  const headers: Record<string, string> = {};
  const res = {
    setHeader: jest.fn((key: string, value: string) => {
      headers[key] = value;
    }),
    status: jest.fn((code: number) => {
      status = code;
      return res;
    }),
    send: jest.fn((value: string) => {
      body = value;
    }),
    end: jest.fn(),
  } as unknown as NextApiResponse;
  await handler({ method } as NextApiRequest, res);
  return { body, headers, status };
}

beforeEach(() => {
  mockQuery.mockReset().mockResolvedValue({ rows: [] });
  fetchAllProductsPageFromDb.mockReset();
  getAuthedSellerPubkeys.mockReset().mockResolvedValue([SELLER]);
  satsToUSD.mockReset();
});

describe("/feeds/products.xml", () => {
  it("includes marketplace listings and omits hidden or imageless ones", async () => {
    fetchAllProductsPageFromDb.mockResolvedValue({
      events: [
        listing("eggs", "Pasture Eggs"),
        listing("outsider", "Hidden Farm Eggs", [], "d".repeat(64)),
        {
          ...listing("no-image", "No Photo Milk"),
          tags: [
            ["d", "no-image"],
            ["title", "No Photo Milk"],
            ["price", "5", "USD"],
            ["t", "dairy"],
          ],
        },
      ],
      nextOffset: null,
    });

    const { body, headers, status } = await render(xmlHandler);
    expect(status).toBe(200);
    expect(headers["Content-Type"]).toContain("xml");
    expect(headers["Cache-Control"]).toContain("s-maxage=300");
    expect(body).toContain("Pasture Eggs");
    expect(body).toContain("<g:price>5.00 USD</g:price>");
    expect(body).not.toContain("Hidden Farm Eggs");
    expect(body).not.toContain("No Photo Milk");
  });

  it("leaves out listings whose seller profile is a deletion tombstone", async () => {
    const live = listing("eggs", "Pasture Eggs");
    const gone = listing("ghee", "Pasture Ghee", [], "c".repeat(64));
    fetchAllProductsPageFromDb.mockResolvedValue({
      events: [live, gone],
      nextOffset: null,
    });
    getAuthedSellerPubkeys.mockResolvedValue([SELLER, "c".repeat(64)]);
    mockQuery.mockImplementation(async (sql: string) => {
      if (
        String(sql).includes("profile_events") &&
        String(sql).includes("kind = 0")
      ) {
        return {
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
        };
      }
      return { rows: [] };
    });

    const { body } = await render(xmlHandler);
    expect(body).toContain("Pasture Eggs");
    expect(body).not.toContain("Pasture Ghee");
  });

  it("uses the stall name, then the profile display name, for brand", async () => {
    fetchAllProductsPageFromDb.mockResolvedValue({
      events: [listing("eggs", "Pasture Eggs")],
      nextOffset: null,
    });
    mockQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes("kind IN (0, 30019)")) {
        return {
          rows: [
            {
              pubkey: SELLER,
              kind: 30019,
              content: JSON.stringify({ name: "Green Pastures Stall" }),
            },
            {
              pubkey: SELLER,
              kind: 0,
              content: JSON.stringify({
                display_name: "Pasture Display",
                name: "pasture",
              }),
            },
          ],
        };
      }
      return { rows: [] };
    });

    const stall = await render(xmlHandler);
    expect(stall.body).toContain("<g:brand>Green Pastures Stall</g:brand>");

    mockQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes("kind IN (0, 30019)")) {
        return {
          rows: [
            {
              pubkey: SELLER,
              kind: 0,
              content: JSON.stringify({ display_name: "Pasture Display" }),
            },
          ],
        };
      }
      return { rows: [] };
    });
    const profile = await render(xmlHandler);
    expect(profile.body).toContain("<g:brand>Pasture Display</g:brand>");
  });
});

describe("/feeds/products.csv", () => {
  it("serves the same listings as CSV", async () => {
    fetchAllProductsPageFromDb.mockResolvedValue({
      events: [listing("eggs", "Pasture Eggs")],
      nextOffset: null,
    });
    const { body, headers } = await render(csvHandler);
    expect(headers["Content-Type"]).toContain("text/csv");
    expect(body).toContain("Pasture Eggs");
    expect(body).toContain("5.00 USD");
  });
});
