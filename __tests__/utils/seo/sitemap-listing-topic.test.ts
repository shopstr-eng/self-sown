import { isOffTopicListingForSitemap } from "@/utils/seo/sitemap-listing-topic";

describe("isOffTopicListingForSitemap", () => {
  it("keeps local food and artisan goods", () => {
    expect(
      isOffTopicListingForSitemap([
        ["title", "Raw Goat Milk"],
        ["t", "Food & Drink"],
        ["t", "milk"],
      ])
    ).toBe(false);
  });

  it("drops printable/digital downloads and services", () => {
    expect(
      isOffTopicListingForSitemap([
        ["t", "microadventure"],
        ["t", "Printable"],
      ])
    ).toBe(true);
    expect(isOffTopicListingForSitemap([["t", "services"]])).toBe(true);
  });

  it("drops pet gift listings from the sitemap", () => {
    expect(
      isOffTopicListingForSitemap([
        ["title", "Personalized Pet Photo Christmas Ornament"],
        ["t", "pet-gifts"],
        ["t", "christmas"],
        ["t", "personalized"],
        ["t", "ornament"],
      ])
    ).toBe(true);
  });

  it("ignores malformed tags", () => {
    expect(isOffTopicListingForSitemap(null)).toBe(false);
    expect(isOffTopicListingForSitemap([["t", 3]])).toBe(false);
  });
});
