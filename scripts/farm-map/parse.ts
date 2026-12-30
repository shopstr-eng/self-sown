import {
  mapProductTaxonomy,
  listingHasRawMilk,
} from "../../utils/farm-map/products";
import { normalizeFarmName } from "../../utils/farm-map/normalize";
import type { SeedListing, SeedLocation } from "./types";

const US_STATES = new Set([
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
  "DC",
]);

const STATE_NAMES: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "district of columbia": "DC",
};

export function decode(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#8211;/g, "-")
    .replace(/&#8217;/g, "'")
    .replace(/&ndash;/g, "-")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stateCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (US_STATES.has(trimmed.toUpperCase())) return trimmed.toUpperCase();
  return STATE_NAMES[trimmed.toLowerCase()] ?? null;
}

export function parseCityRegion(text: string | null): {
  city: string | null;
  region: string | null;
} {
  if (!text) return { city: null, region: null };
  const cleaned = text.replace(/\s+/g, " ").trim();
  const match = cleaned.match(/^(.*?),\s*([A-Za-z .]+)$/);
  if (!match) {
    const region = stateCode(cleaned);
    return { city: region ? null : cleaned, region };
  }
  return { city: match[1]!.trim() || null, region: stateCode(match[2]!) };
}

function emptyListing(
  partial: Partial<SeedListing> &
    Pick<SeedListing, "source" | "sourceRecordId" | "name">
): SeedListing {
  return {
    sourceUrl: null,
    kind: "farm",
    products: [],
    rawMilk: false,
    regenerative: false,
    rawmiListed: false,
    phone: null,
    email: null,
    website: null,
    address: null,
    city: null,
    region: null,
    postalCode: null,
    country: "US",
    lat: null,
    lng: null,
    locations: [],
    hidden: false,
    ...partial,
  };
}

export function parseRawmi(html: string): {
  listings: SeedListing[];
  dropped: string[];
} {
  const listings: SeedListing[] = [];
  const dropped: string[] = [];
  const parts = html.split(/<h3[^>]*>/i).slice(1);
  for (const part of parts) {
    const name = decode(part.split(/<\/h3>/i)[0] ?? "");
    if (
      !name ||
      (/dairy\s*\d+$/i.test(name) && /british columbia|ontario/i.test(name))
    ) {
      dropped.push(`${name || "unnamed"}: non-US or placeholder heading`);
      continue;
    }
    const text = decode(part.slice(0, 12000));
    if (
      !/Listing Status:\s*Active/i.test(text) ||
      /Listing Status:\s*Inactive/i.test(text)
    ) {
      dropped.push(`${name}: not an active listed dairy`);
      continue;
    }
    const location =
      text
        .match(/Location:\s*(.+?)(?:Contact:|How to Buy:|Profile:|$)/i)?.[1]
        ?.trim() ?? "";
    const contact =
      text.match(/Contact:\s*(.+?)(?:How to Buy:|Profile:|$)/i)?.[1] ?? "";
    const email =
      contact.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
    const phone =
      contact.match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0] ??
      null;
    const website =
      part.match(/href="(https?:\/\/(?!rawmilkinstitute\.org)[^"]+)"/i)?.[1] ??
      null;
    const parsed = parseCityRegion(location);
    const street = location.match(
      /^(\d+\s+.+?)\s+([A-Za-z .'-]+),\s*([A-Za-z .]+)$/
    );
    if (street) {
      parsed.city = street[2]!.trim();
    }
    const looksCanadian =
      /british columbia|ontario|quebec|alberta|canada/i.test(
        `${name} ${location}`
      );
    if (looksCanadian || (parsed.region == null && /canada/i.test(location))) {
      dropped.push(`${name}: outside the US`);
      continue;
    }
    listings.push(
      emptyListing({
        source: "rawmi",
        sourceRecordId: normalizeFarmName(name) || name,
        sourceUrl: "https://rawmilkinstitute.org/listed-farmers",
        name,
        kind: "dairy",
        products: ["dairy"],
        rawMilk: true,
        rawmiListed: true,
        phone,
        email,
        website,
        address: location || null,
        city: parsed.city,
        region: parsed.region,
      })
    );
  }
  return { listings, dropped };
}

type GetRawMilkRow = {
  name?: string;
  slug?: string;
  isRetail?: boolean;
  products?: Record<string, Record<string, boolean>>;
  location?: {
    coordinates?: [number, number];
    city?: string;
    state?: string;
    country?: string;
  };
};

function productsFromGetRawMilk(products: GetRawMilkRow["products"]): string[] {
  const values: string[] = ["dairy"];
  for (const [species, flags] of Object.entries(products ?? {})) {
    values.push(species);
    for (const [key, on] of Object.entries(flags ?? {})) {
      if (on) values.push(key);
    }
  }
  return values;
}

export function parseGetRawMilk(rows: GetRawMilkRow[]): {
  farms: SeedListing[];
  retail: SeedListing[];
  dropped: string[];
} {
  const farms: SeedListing[] = [];
  const retail: SeedListing[] = [];
  const dropped: string[] = [];
  for (const row of rows) {
    const country = row.location?.country ?? "";
    if (country !== "US") {
      dropped.push(`${row.name ?? "unnamed"}: outside the US`);
      continue;
    }
    const name = (row.name ?? "").trim();
    if (!name || !row.slug) {
      dropped.push("getrawmilk row missing name or slug");
      continue;
    }
    const coords = row.location?.coordinates;
    const isRetail =
      Boolean(row.isRetail) ||
      /\b(pickup|pick up|drop point|drop site)\b/i.test(name);
    const listing = emptyListing({
      source: "getrawmilk",
      sourceRecordId: row.slug,
      sourceUrl: `https://getrawmilk.com/map/${row.slug}`,
      name,
      kind: isRetail ? "retailer" : "farm",
      products: mapProductTaxonomy(productsFromGetRawMilk(row.products)),
      rawMilk: true,
      city: row.location?.city ?? null,
      region: stateCode(row.location?.state) ?? row.location?.state ?? null,
      lat: coords ? coords[1] : null,
      lng: coords ? coords[0] : null,
      hidden: isRetail,
    });
    if (isRetail) retail.push(listing);
    else farms.push(listing);
  }
  return { farms, retail, dropped };
}

export function parseGetRawMilkDetail(html: string): {
  address: string | null;
  phone: string | null;
  website: string | null;
} {
  const text = decode(html);
  const phone = html.match(/href="tel:([^"]+)"/i)?.[1] ?? null;
  const website =
    [...html.matchAll(/href="(https?:\/\/[^"]+)"/gi)]
      .map((match) => match[1]!)
      .find(
        (href) =>
          !/getrawmilk\.com|fonts\.googleapis|fonts\.gstatic|tabler\.io|jsdelivr|google\.com|facebook\.com|instagram\.com|connorontheweb\.com|openstreetmap\.org|osm\.org|waze\.com|paypal\.com|cash\.app|zellepay\.com|apple\.com/i.test(
            href
          )
      ) ?? null;
  const address =
    text.match(
      /\d{1,6}\s+[A-Za-z0-9 .'-]+(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Way|Highway|Hwy)[^,]{0,40}/i
    )?.[0] ?? null;
  return { address, phone, website };
}

export function parseRealMilk(html: string): {
  listings: SeedListing[];
  dropped: string[];
} {
  const listings: SeedListing[] = [];
  const dropped: string[] = [];
  const pattern =
    /\{"address":"((?:\\.|[^"\\])*)","geolocation":(false|\{[^}]*\}),"title":"((?:\\.|[^"\\])*)","url":"((?:\\.|[^"\\])*)","content":"((?:\\.|[^"\\])*)"\}/g;
  for (const match of html.matchAll(pattern)) {
    const address = JSON.parse(`"${match[1]}"`) as string;
    const title = JSON.parse(`"${match[3]}"`) as string;
    const url = JSON.parse(`"${match[4]}"`) as string;
    if (!title.trim()) {
      dropped.push("realmilk row missing title");
      continue;
    }
    let lat: number | null = null;
    let lng: number | null = null;
    if (match[2] !== "false") {
      try {
        const geo = JSON.parse(match[2]!) as { lat?: number; lng?: number };
        lat = typeof geo.lat === "number" ? geo.lat : null;
        lng = typeof geo.lng === "number" ? geo.lng : null;
      } catch {
        // Keep the listing and geocode later.
      }
    }
    const stateMatch = address.match(/,\s*([A-Za-z ]+)\s+\d{5}/);
    const cityMatch = address.match(/,\s*([^,]+),\s*[A-Za-z ]+\s+\d{5}/);
    const name = title.trim();
    const retail = /\b(pickup|pick up|drop point|drop site)\b/i.test(name);
    listings.push(
      emptyListing({
        source: "realmilk",
        sourceRecordId: url,
        sourceUrl: url,
        name,
        kind: retail ? "retailer" : "farm",
        products: ["dairy"],
        rawMilk: true,
        address: address || null,
        city: cityMatch?.[1]?.trim() ?? null,
        region: stateCode(stateMatch?.[1] ?? null),
        lat,
        lng,
        hidden: retail,
      })
    );
  }
  return { listings, dropped };
}

export function attachRetailLocations(
  farms: SeedListing[],
  retail: SeedListing[]
): {
  farms: SeedListing[];
  hiddenRetail: SeedListing[];
} {
  const byName = new Map<string, SeedListing>();
  for (const farm of farms) {
    byName.set(normalizeFarmName(farm.name), farm);
  }
  const hiddenRetail: SeedListing[] = [];
  for (const row of retail) {
    const key = normalizeFarmName(
      row.name.replace(/pickup location|drop point|retail|store/gi, " ")
    );
    const farm = key ? byName.get(key) : undefined;
    if (farm) {
      const location: SeedLocation = {
        name: row.name,
        locationType: "pickup",
        address: row.address,
        city: row.city,
        region: row.region,
        lat: row.lat,
        lng: row.lng,
        schedule: null,
        source: "getrawmilk",
      };
      farm.locations.push(location);
    } else {
      hiddenRetail.push(row);
    }
  }
  return { farms, hiddenRetail };
}

export { listingHasRawMilk };
