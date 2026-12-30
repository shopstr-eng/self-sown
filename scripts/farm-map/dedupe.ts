import {
  listingsAreDuplicates,
  type MatchListing,
} from "../../utils/farm-map/matching";
import {
  normalizeFarmName,
  websiteDomain,
} from "../../utils/farm-map/normalize";
import type { SeedListing } from "./types";

function asMatch(listing: SeedListing, index: number): MatchListing {
  return {
    id: String(index),
    name: listing.name,
    city: listing.city,
    region: listing.region,
    lat: listing.lat,
    lng: listing.lng,
    website: listing.website,
    email: listing.email,
    source: listing.source,
  };
}

function completeness(listing: SeedListing): number {
  return [
    listing.phone,
    listing.email,
    listing.website,
    listing.address,
    listing.lat,
    listing.products.length ? "p" : null,
  ].filter(Boolean).length;
}

export function dedupeListings(listings: SeedListing[]): {
  listings: SeedListing[];
  merged: number;
} {
  const parent = listings.map((_, index) => index);
  const find = (index: number): number =>
    parent[index] === index ? index : (parent[index] = find(parent[index]!));
  const buckets = new Map<string, number[]>();
  const add = (key: string, index: number) => {
    const group = buckets.get(key) ?? [];
    group.push(index);
    buckets.set(key, group);
  };
  listings.forEach((listing, index) => {
    const domain = websiteDomain(listing.website);
    if (domain) add(`domain:${domain}`, index);
    const name = normalizeFarmName(listing.name);
    if (name) add(`name:${name}`, index);
  });
  const seen = new Set<string>();
  for (const indexes of buckets.values()) {
    for (let i = 0; i < indexes.length; i++) {
      for (let j = i + 1; j < indexes.length; j++) {
        const left = indexes[i]!;
        const right = indexes[j]!;
        const pair = left < right ? `${left}:${right}` : `${right}:${left}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        if (
          listingsAreDuplicates(
            asMatch(listings[left]!, left),
            asMatch(listings[right]!, right)
          )
        ) {
          const a = find(left);
          const b = find(right);
          if (a !== b) parent[b] = a;
        }
      }
    }
  }
  const groups = new Map<number, SeedListing[]>();
  listings.forEach((listing, index) => {
    const root = find(index);
    const group = groups.get(root) ?? [];
    group.push(listing);
    groups.set(root, group);
  });
  const mergedListings: SeedListing[] = [];
  let merged = 0;
  for (const group of groups.values()) {
    group.sort((a, b) => completeness(b) - completeness(a));
    const primary = { ...group[0]!, locations: [...group[0]!.locations] };
    const sources = group.map((item) => ({
      source: item.source,
      sourceRecordId: item.sourceRecordId,
      sourceUrl: item.sourceUrl,
    }));
    for (const extra of group.slice(1)) {
      merged += 1;
      primary.phone ||= extra.phone;
      primary.email ||= extra.email;
      primary.website ||= extra.website;
      primary.address ||= extra.address;
      primary.city ||= extra.city;
      primary.region ||= extra.region;
      primary.lat ??= extra.lat;
      primary.lng ??= extra.lng;
      primary.rawMilk ||= extra.rawMilk;
      primary.rawmiListed ||= extra.rawmiListed;
      primary.regenerative ||= extra.regenerative;
      primary.products = [...new Set([...primary.products, ...extra.products])];
      primary.locations.push(...extra.locations);
    }
    (primary as SeedListing & { sources?: typeof sources }).sources = sources;
    mergedListings.push(primary);
  }
  return { listings: mergedListings, merged };
}
