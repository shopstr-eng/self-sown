import { encodeGeohash, publicCoordinates } from "@/utils/farm-map/privacy";

describe("farm map privacy", () => {
  it("keeps exact coordinates when precision is exact", () => {
    const result = publicCoordinates({
      lat: 38.5816,
      lng: -121.4944,
      precision: "exact",
    });
    expect(result.lat).toBe(38.5816);
    expect(result.lng).toBe(-121.4944);
  });

  it("rounds area pins to a geohash-5 center", () => {
    const result = publicCoordinates({
      lat: 38.5816,
      lng: -121.4944,
      precision: "area",
    });
    expect(result.geohash).toHaveLength(5);
    expect(result.lat).not.toBe(38.5816);
    expect(encodeGeohash(38.5816, -121.4944, 5)).toBe(result.geohash);
  });
});
