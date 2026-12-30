import {
  farmMapFiltersToSearchParams,
  parseFarmMapQuery,
} from "@/utils/farm-map/url-filters";

describe("farm map URL filters", () => {
  it("reads filters from the query string", () => {
    const filters = parseFarmMapQuery({
      q: "eggs",
      product: "dairy,eggs",
      raw: "1",
      selfsown: "1",
      dist: "25",
      view: "map",
      pin: "red-barn-eggs",
    });
    expect(filters.q).toBe("eggs");
    expect(filters.product).toEqual(["dairy", "eggs"]);
    expect(filters.raw).toBe(true);
    expect(filters.selfsown).toBe(true);
    expect(filters.dist).toBe(25);
    expect(filters.view).toBe("map");
    expect(filters.pin).toBe("red-barn-eggs");
  });

  it("omits empty filters from the URL", () => {
    const params = farmMapFiltersToSearchParams(
      parseFarmMapQuery({ view: "list" })
    );
    expect(params.q).toBeNull();
    expect(params.view).toBeNull();
  });
});
