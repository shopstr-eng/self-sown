import { serializeFarmMapPlaceEvent } from "../farm-map-place";

describe("farm map place events", () => {
  it("serializes a kind 31300 place without publishing", () => {
    const event = serializeFarmMapPlaceEvent(
      {
        id: "listing-1",
        name: "Willow Creek Dairy",
        lat: 38.5816,
        lng: -121.4944,
        city: "Sacramento",
        region: "CA",
        products: ["dairy"],
        rawMilk: true,
        selfSown: true,
        sellerPubkey: "a".repeat(64),
        stallDTag: "shop",
      },
      1700000000
    );
    expect(event.kind).toBe(31300);
    expect(event.tags).toEqual(
      expect.arrayContaining([
        ["d", "listing-1"],
        ["name", "Willow Creek Dairy"],
        ["self-sown", "seller"],
      ])
    );
  });
});
