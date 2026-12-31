/** @jest-environment node */

import { eventToUcpProduct } from "@/utils/ucp/catalog";
import { SITE_URL } from "@/utils/site-url";
import type { NostrEvent } from "@/utils/types/types";
import {
  buildMerchantFeedItems,
  formatMerchantPrice,
  isLiveAnimalListing,
  mapMerchantAvailability,
  mapUcpProductToMerchantItems,
  merchantProductType,
  renderMerchantFeedCsv,
  renderMerchantFeedXml,
  toMerchantPlainText,
  truncateField,
  MERCHANT_DESCRIPTION_MAX,
} from "@/utils/feeds/merchant-product-feed";

const SELLER =
  "0000000000000000000000000000000000000000000000000000000000000001";

function makeEvent(
  tags: string[][],
  overrides: Partial<NostrEvent> = {}
): NostrEvent {
  return {
    id: "evt-milk-1",
    pubkey: SELLER,
    created_at: 1_700_000_000,
    kind: 30402,
    content: "",
    sig: "sig",
    tags,
    ...overrides,
  } as NostrEvent;
}

function productFrom(tags: string[][], overrides: Partial<NostrEvent> = {}) {
  return eventToUcpProduct(makeEvent(tags, overrides), {
    platformUrl: SITE_URL,
    listingSlug: "raw-milk",
    sellerName: "Display Farm",
  });
}

describe("formatMerchantPrice", () => {
  it("formats fiat with two decimals and the listing currency", () => {
    expect(formatMerchantPrice(12, "USD")).toBe("12.00 USD");
    expect(formatMerchantPrice(12.5, "eur")).toBe("12.50 EUR");
  });

  it("formats zero-decimal currencies without a fractional part", () => {
    expect(formatMerchantPrice(1500, "JPY")).toBe("1500 JPY");
  });

  it("converts sats and BTC to USD when a rate is supplied", () => {
    expect(formatMerchantPrice(100_000, "sats", 0.001)).toBe("100.00 USD");
    expect(formatMerchantPrice(0.001, "btc", 0.001)).toBe("100.00 USD");
  });

  it("returns null for bitcoin prices when conversion is unavailable", () => {
    expect(formatMerchantPrice(1000, "sats")).toBeNull();
    expect(formatMerchantPrice(1000, "sats", null)).toBeNull();
  });
});

describe("mapMerchantAvailability", () => {
  it("defaults to in stock", () => {
    expect(mapMerchantAvailability({})).toBe("in stock");
    expect(mapMerchantAvailability({ availability: "in_stock" })).toBe(
      "in stock"
    );
  });

  it("maps sold status and zero quantity to out of stock", () => {
    expect(mapMerchantAvailability({ status: "sold" })).toBe("out of stock");
    expect(mapMerchantAvailability({ quantity: 0 })).toBe("out of stock");
    expect(mapMerchantAvailability({ availability: "out_of_stock" })).toBe(
      "out of stock"
    );
  });

  it("maps preorder, available for order, and discontinued statuses", () => {
    expect(mapMerchantAvailability({ status: "preorder" })).toBe("preorder");
    expect(mapMerchantAvailability({ availability: "preorder" })).toBe(
      "preorder"
    );
    expect(mapMerchantAvailability({ status: "available for order" })).toBe(
      "available for order"
    );
    expect(mapMerchantAvailability({ status: "discontinued" })).toBe(
      "discontinued"
    );
  });
});

describe("toMerchantPlainText", () => {
  it("strips markdown and HTML", () => {
    expect(
      toMerchantPlainText(
        "# Fresh\n\n**Raw** milk from <b>the farm</b> with a [label](https://example.com)."
      )
    ).toBe("Fresh Raw milk from the farm with a label.");
  });

  it("truncates descriptions at 5000 characters", () => {
    const long = "a".repeat(MERCHANT_DESCRIPTION_MAX + 25);
    const product = productFrom([
      ["d", "raw-milk"],
      ["title", "Raw Milk"],
      ["summary", long],
      ["price", "12", "USD"],
      ["image", "https://cdn.example.com/milk.jpg"],
    ]);
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items).toHaveLength(1);
    expect(items[0]!.description).toHaveLength(MERCHANT_DESCRIPTION_MAX);
    expect(truncateField(long, MERCHANT_DESCRIPTION_MAX)).toHaveLength(
      MERCHANT_DESCRIPTION_MAX
    );
  });
});

describe("mapUcpProductToMerchantItems", () => {
  it("maps required Merchant fields from a public catalog product", () => {
    const product = productFrom(
      [
        ["d", "raw-milk"],
        ["title", "Raw Milk"],
        ["summary", "Fresh from the farm"],
        ["price", "12", "USD"],
        ["t", "milk"],
        ["image", "https://cdn.example.com/milk.jpg"],
        ["image", "https://cdn.example.com/milk-2.jpg"],
        ["quantity", "4"],
      ],
      { content: "Fresh from the farm" }
    );
    const brands = new Map([[SELLER, "Green Pastures Stall"]]);
    const { items } = mapUcpProductToMerchantItems(product, { brands });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "evt-milk-1",
      title: "Raw Milk",
      description: "Fresh from the farm",
      availability: "in stock",
      condition: "new",
      price: "12.00 USD",
      link: `${SITE_URL}/listing/raw-milk`,
      image_link: "https://cdn.example.com/milk.jpg",
      brand: "Green Pastures Stall",
      additional_image_link: ["https://cdn.example.com/milk-2.jpg"],
      product_type: "milk",
      google_product_category:
        "Food, Beverages & Tobacco > Food Items > Dairy Products > Milk",
      inventory: 4,
    });
  });

  it("falls back to the seller display name when no stall name is supplied", () => {
    const product = productFrom([
      ["title", "Raw Milk"],
      ["price", "12", "USD"],
      ["image", "https://cdn.example.com/milk.jpg"],
    ]);
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items[0]!.brand).toBe("Display Farm");
  });

  it("uses Self-sown only when neither stall nor profile name is available", () => {
    const product = eventToUcpProduct(
      makeEvent([
        ["title", "Raw Milk"],
        ["price", "12", "USD"],
        ["image", "https://cdn.example.com/milk.jpg"],
      ]),
      { platformUrl: SITE_URL, listingSlug: "raw-milk" }
    );
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items[0]!.brand).toBe("Self-sown");
  });

  it("skips listings with no real image", () => {
    const product = productFrom([
      ["title", "Raw Milk"],
      ["price", "12", "USD"],
    ]);
    const mapped = mapUcpProductToMerchantItems(product);
    expect(mapped.items).toHaveLength(0);
    expect(mapped.skip).toBe("noImage");
  });

  it("emits item_group_id rows for size variants", () => {
    const product = productFrom([
      ["title", "Raw Milk"],
      ["price", "12", "USD"],
      ["image", "https://cdn.example.com/milk.jpg"],
      ["size", "Gallon", "2"],
      ["size", "Half gallon", "0"],
    ]);
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items).toHaveLength(2);
    expect(items[0]!.item_group_id).toBe("evt-milk-1");
    expect(items[0]!.id).toBe("evt-milk-1:size:Gallon");
    expect(items[0]!.title).toBe("Raw Milk - Gallon");
    expect(items[0]!.availability).toBe("in stock");
    expect(items[1]!.availability).toBe("out of stock");
    expect(items[0]!.link).toBe(
      `${SITE_URL}/listing/raw-milk?variant=size%3AGallon`
    );
    expect(items[1]!.link).toBe(
      `${SITE_URL}/listing/raw-milk?variant=size%3AHalf+gallon`
    );
    expect(items[0]!.link).not.toBe(items[1]!.link);
  });

  it("gives volume variants unique landing links and matching prices", () => {
    const product = productFrom([
      ["title", "Raw Goat Milk - St. John Creamery"],
      ["price", "6", "USD"],
      ["image", "https://cdn.example.com/milk.jpg"],
      ["volume", "Half-gallon", "15"],
      ["volume", "Pint", "6"],
    ]);
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items).toHaveLength(2);
    expect(items[0]!.link).toBe(
      `${SITE_URL}/listing/raw-milk?variant=volume%3AHalf-gallon`
    );
    expect(items[0]!.price).toBe("15.00 USD");
    expect(items[1]!.link).toBe(
      `${SITE_URL}/listing/raw-milk?variant=volume%3APint`
    );
    expect(items[1]!.price).toBe("6.00 USD");
  });

  it("strips platform tags from product_type and drops duplicates", () => {
    expect(
      merchantProductType([
        "Milk",
        "Goat",
        "shopstr",
        "MilkMarket",
        "FREEMILK",
        "Food",
        "shopstr",
        "MilkMarket",
        "FREEMILK",
      ])
    ).toBe("Milk > Goat > Food");
    expect(
      merchantProductType(["food & drink", "milkmarket", "freemilk"])
    ).toBe("food & drink");
  });

  it("leaves google_product_category empty for live-animal listings", () => {
    const product = productFrom([
      ["title", "Mixed Kinder Goat Does - Jumping Chicken Farm"],
      ["price", "250", "USD"],
      ["image", "https://cdn.example.com/goat.jpg"],
      ["t", "Pets"],
      ["t", "Goat"],
      ["t", "shopstr"],
      ["t", "MilkMarket"],
      ["t", "FREEMILK"],
    ]);
    expect(isLiveAnimalListing(product)).toBe(true);
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items[0]!.google_product_category).toBeUndefined();
    expect(items[0]!.product_type).toBe("Pets > Goat");
  });

  it("keeps Pet Food mapping for pet products that are not live animals", () => {
    const product = productFrom([
      ["title", "Goat Milk Pet Treats"],
      ["price", "8", "USD"],
      ["image", "https://cdn.example.com/treats.jpg"],
      ["t", "pets"],
    ]);
    expect(isLiveAnimalListing(product)).toBe(false);
    const { items } = mapUcpProductToMerchantItems(product);
    expect(items[0]!.google_product_category).toBe(
      "Animals & Pet Supplies > Pet Supplies > Pet Food"
    );
  });

  it("skips unconverted bitcoin listings and counts them", () => {
    const product = productFrom([
      ["title", "Sats Milk"],
      ["price", "2500", "sats"],
      ["image", "https://cdn.example.com/milk.jpg"],
    ]);
    const skipped = buildMerchantFeedItems([product]);
    expect(skipped.items).toHaveLength(0);
    expect(skipped.skipped.bitcoinUnconverted).toBe(1);

    const converted = buildMerchantFeedItems([product], { usdPerSat: 0.0005 });
    expect(converted.items[0]!.price).toBe("1.25 USD");
  });
});

describe("feed serializers", () => {
  it("renders Google Merchant RSS and CSV", () => {
    const product = productFrom([
      ["title", "Raw Milk"],
      ["price", "12", "USD"],
      ["image", "https://cdn.example.com/milk.jpg"],
    ]);
    const { items } = buildMerchantFeedItems([product], {
      brands: new Map([[SELLER, "Green Pastures Stall"]]),
    });
    const xml = renderMerchantFeedXml(items, { platformUrl: SITE_URL });
    expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"');
    expect(xml).toContain("<g:price>12.00 USD</g:price>");
    expect(xml).toContain("<g:availability>in stock</g:availability>");
    expect(xml).toContain("<g:condition>new</g:condition>");

    const csv = renderMerchantFeedCsv(items);
    expect(csv.split("\n")[0]).toContain("id,title,description,availability");
    expect(csv).toContain("12.00 USD");
  });
});
