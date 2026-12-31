/** @jest-environment node */

import {
  listingPathWithQuery,
  listingSelectionFromQuery,
  merchantVariantListingUrl,
} from "@/utils/listing-variant-query";

const milk = {
  volumes: ["Half-gallon", "Pint"],
  weights: ["1lbs", "1oz"],
  sizes: ["Gallon"],
  variants: ["Mild"],
};

describe("listingSelectionFromQuery", () => {
  it("preselects a volume from ?variant=volume:Half-gallon", () => {
    expect(
      listingSelectionFromQuery({ variant: "volume:Half-gallon" }, milk)
    ).toEqual({ volume: "Half-gallon" });
  });

  it("preselects a weight from ?variant=weight:1lbs", () => {
    expect(listingSelectionFromQuery({ variant: "weight:1lbs" }, milk)).toEqual(
      {
        weight: "1lbs",
      }
    );
  });

  it("honors existing size, volume, and weight params", () => {
    expect(listingSelectionFromQuery({ volume: "Pint" }, milk)).toEqual({
      volume: "Pint",
    });
    expect(listingSelectionFromQuery({ weight: "1oz" }, milk)).toEqual({
      weight: "1oz",
    });
    expect(listingSelectionFromQuery({ size: "Gallon" }, milk)).toEqual({
      size: "Gallon",
    });
  });

  it("ignores unknown variant keys", () => {
    expect(
      listingSelectionFromQuery({ variant: "volume:Quart" }, milk)
    ).toBeNull();
  });
});

describe("merchantVariantListingUrl", () => {
  it("adds a unique variant query without changing the listing path", () => {
    expect(
      merchantVariantListingUrl(
        "https://self-sown.com/listing/Raw-Goat-Milk-St.-John-Creamery",
        "volume:Half-gallon"
      )
    ).toBe(
      "https://self-sown.com/listing/Raw-Goat-Milk-St.-John-Creamery?variant=volume%3AHalf-gallon"
    );
  });
});

describe("listingPathWithQuery", () => {
  it("keeps the variant query when the listing slug canonicalizes", () => {
    expect(
      listingPathWithQuery(
        "/listing/Raw-Goat-Milk-St.-John-Creamery",
        "/listing/c719144c0b1f2019d5d3904041807a3d8f94f24feee4a1755b553e84566fcf0d?variant=volume%3APint"
      )
    ).toBe("/listing/Raw-Goat-Milk-St.-John-Creamery?variant=volume%3APint");
  });
});
