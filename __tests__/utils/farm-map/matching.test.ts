import {
  rankClaimSuggestions,
  listingsAreDuplicates,
} from "@/utils/farm-map/matching";
import { normalizeFarmName } from "@/utils/farm-map/normalize";

describe("farm map matching", () => {
  it("drops common farm words when normalizing", () => {
    expect(normalizeFarmName("The Willow Creek Dairy LLC")).toBe(
      "willow creek"
    );
  });

  it("suggests a listing with the same name and town", () => {
    const ranked = rankClaimSuggestions(
      [
        {
          id: "1",
          name: "Red Barn Eggs",
          city: "Sacramento",
          region: "CA",
          lat: 38.57,
          lng: -121.48,
          website: null,
          email: null,
          source: "usda-onfarm",
        },
      ],
      { stallName: "Red Barn Eggs", city: "Sacramento", region: "CA" }
    );
    expect(ranked[0]?.reasons).toEqual(
      expect.arrayContaining(["Same name", "Same town"])
    );
  });

  it("treats the same website domain as a duplicate", () => {
    expect(
      listingsAreDuplicates(
        {
          id: "1",
          name: "A",
          city: null,
          region: null,
          lat: null,
          lng: null,
          website: "https://www.example.com",
          email: null,
          source: null,
        },
        {
          id: "2",
          name: "B",
          city: null,
          region: null,
          lat: null,
          lng: null,
          website: "https://example.com/about",
          email: null,
          source: null,
        }
      )
    ).toBe(true);
  });
});
