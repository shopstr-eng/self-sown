import {
  parseGetRawMilk,
  parseRawmi,
  parseRealMilk,
} from "../../../scripts/farm-map/parse";

describe("farm map seed parsers", () => {
  it("keeps an active RAWMI listed dairy and drops a placeholder heading", () => {
    const html = `
      <h3>Atkins Raw Milk Dairy</h3>
      <p><strong>Listing Status:</strong> Active, LISTED in 2025</p>
      <p><strong>Location:</strong> Atkins, Iowa</p>
      <p><strong>Contact:</strong> Barb call (319)560-6786 or email Jnbarb@netins.net</p>
      <a href="https://atkinsrawmilkdairy.com/">Visit</a>
      <h3>British Columbia Dairy 2</h3>
      <p><strong>Listing Status:</strong> Active, LISTED in 2024</p>
      <p><strong>Location:</strong> British Columbia</p>
    `;
    const parsed = parseRawmi(html);
    expect(parsed.listings).toHaveLength(1);
    expect(parsed.listings[0]?.name).toBe("Atkins Raw Milk Dairy");
    expect(parsed.listings[0]?.email).toBe("Jnbarb@netins.net");
    expect(parsed.listings[0]?.region).toBe("IA");
    expect(
      parsed.dropped.some((item) => item.includes("British Columbia"))
    ).toBe(true);
  });

  it("keeps US getrawmilk farms and hides unmatched retail rows", () => {
    const parsed = parseGetRawMilk([
      {
        name: "North Country Creamery",
        slug: "north-country-creamery-keeseville",
        location: {
          coordinates: [-73.45, 44.51],
          city: "Keeseville",
          state: "NY",
          country: "US",
        },
        products: { cow: { milk: true } },
      },
      {
        name: "Happy Tails Farm - Pickup Location",
        slug: "happy-tails-farm-tampa",
        isRetail: true,
        location: {
          coordinates: [-82.54, 28.08],
          city: "Tampa",
          state: "FL",
          country: "US",
        },
      },
      {
        name: "Polish Dairy",
        slug: "polish-dairy",
        location: {
          coordinates: [19.1, 52.1],
          city: "Warsaw",
          state: "",
          country: "Poland",
        },
      },
    ]);
    expect(parsed.farms).toHaveLength(1);
    expect(parsed.retail).toHaveLength(1);
    expect(parsed.retail[0]?.hidden).toBe(true);
    expect(parsed.dropped).toHaveLength(1);
  });

  it("reads Real Milk finder rows from embedded JSON", () => {
    const html = `{"locations":[{"address":"42214 N Bruce Rd, Elk, Washington 99009 USA","geolocation":{"lat":48.1,"lng":-117.2,"field_hash":"x"},"title":"Whitepine-Flats Farms","url":"https://www.realmilk.com/farm-directory/whitepine-flats-farms/","content":"farm"}]}`;
    const parsed = parseRealMilk(html);
    expect(parsed.listings).toHaveLength(1);
    expect(parsed.listings[0]?.city).toBe("Elk");
    expect(parsed.listings[0]?.region).toBe("WA");
    expect(parsed.listings[0]?.lat).toBe(48.1);
  });
});
