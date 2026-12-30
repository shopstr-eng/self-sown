/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import handler from "@/pages/api/db/fetch-products";
import {
  fetchAllProductsPageFromDb,
  fetchProductsByPubkeyPageFromDb,
} from "@/utils/db/db-service";
import { nextProductsOffset } from "@/utils/product-pagination";

jest.mock("@/utils/db/db-service", () => ({
  fetchAllProductsPageFromDb: jest.fn(),
  fetchProductsByPubkeyPageFromDb: jest.fn(),
}));
jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

test.each(["global", "seller"])(
  "exposes raw continuation separately from an empty moderated %s array",
  async (scope) => {
    (fetchAllProductsPageFromDb as jest.Mock).mockResolvedValue({
      events: [],
      nextOffset: 500,
    });
    (fetchProductsByPubkeyPageFromDb as jest.Mock).mockResolvedValue({
      events: [],
      nextOffset: 500,
    });
    const headers = new Map<string, string>();
    const res = {
      body: undefined as unknown,
      setHeader: (name: string, value: string) => headers.set(name, value),
      status: jest.fn().mockReturnThis(),
      json(body: unknown) {
        this.body = body;
      },
    };
    await handler(
      {
        method: "GET",
        query: scope === "seller" ? { pubkey: "seller" } : {},
      } as unknown as NextApiRequest,
      res as unknown as NextApiResponse
    );
    expect(res.body).toEqual([]);
    expect(headers.get("X-Next-Offset")).toBe("500");
    expect(
      nextProductsOffset(
        { headers: { get: (name) => headers.get(name) ?? null } },
        0,
        500,
        0
      )
    ).toBe(500);
  }
);

test.each(["none", "0", "499", "-1", "NaN", "999999999999999999999999"])(
  "does not follow an exhausted, malformed or non-advancing cursor: %s",
  (header) => {
    expect(
      nextProductsOffset({ headers: { get: () => header } }, 0, 500, 0)
    ).toBeNull();
  }
);
