import { farmNameTokens, normalizeEmail, websiteDomain } from "./normalize";
import { milesBetween } from "./privacy";

export interface MatchListing {
  id: string;
  name: string;
  city: string | null;
  region: string | null;
  lat: number | null;
  lng: number | null;
  website: string | null;
  email: string | null;
  source: string | null;
}

export interface MatchSeller {
  stallName: string;
  shopSlug?: string | null;
  website?: string | null;
  email?: string | null;
  city?: string | null;
  region?: string | null;
  lat?: number | null;
  lng?: number | null;
  typedAddress?: string | null;
}

export interface MatchResult {
  listing: MatchListing;
  score: number;
  reasons: string[];
}

function trigrams(value: string): Set<string> {
  const padded = `  ${value} `;
  const grams = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) {
    grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

export function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const left = trigrams(a);
  const right = trigrams(b);
  let overlap = 0;
  for (const gram of left) {
    if (right.has(gram)) overlap += 1;
  }
  return overlap / Math.max(left.size, right.size);
}

export function tokenOverlap(a: string, b: string): number {
  const left = new Set(farmNameTokens(a));
  const right = new Set(farmNameTokens(b));
  if (left.size === 0 || right.size === 0) return 0;
  let overlap = 0;
  for (const token of left) {
    if (right.has(token)) overlap += 1;
  }
  return overlap / Math.max(left.size, right.size);
}

export function scoreListingMatch(
  listing: MatchListing,
  seller: MatchSeller
): MatchResult {
  const reasons: string[] = [];
  let score = 0;

  const nameScore = Math.max(
    tokenOverlap(listing.name, seller.stallName),
    trigramSimilarity(
      farmNameTokens(listing.name).join(" "),
      farmNameTokens(seller.stallName).join(" ")
    )
  );
  if (nameScore >= 0.5) {
    score += nameScore * 50;
    reasons.push("Same name");
  } else {
    score += nameScore * 20;
  }

  if (
    listing.region &&
    seller.region &&
    listing.region.toLowerCase() === seller.region.toLowerCase()
  ) {
    score += 10;
  }
  if (
    listing.city &&
    seller.city &&
    listing.city.toLowerCase() === seller.city.toLowerCase()
  ) {
    score += 20;
    reasons.push("Same town");
  }

  if (
    listing.lat != null &&
    listing.lng != null &&
    seller.lat != null &&
    seller.lng != null &&
    milesBetween(listing.lat, listing.lng, seller.lat, seller.lng) <= 25
  ) {
    score += 15;
    if (!reasons.includes("Same town")) reasons.push("Nearby location");
  }

  const listingDomain = websiteDomain(listing.website);
  const sellerDomain = websiteDomain(seller.website);
  if (listingDomain && sellerDomain && listingDomain === sellerDomain) {
    score += 40;
    reasons.push("Same website");
  }

  const listingEmail = normalizeEmail(listing.email);
  const sellerEmail = normalizeEmail(seller.email);
  if (listingEmail && sellerEmail && listingEmail === sellerEmail) {
    score += 40;
    reasons.push("Same email");
  }

  return { listing, score, reasons };
}

export function rankClaimSuggestions(
  listings: MatchListing[],
  seller: MatchSeller,
  limit = 5
): MatchResult[] {
  return listings
    .map((listing) => scoreListingMatch(listing, seller))
    .filter((result) => result.score >= 25 && result.reasons.length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function listingsAreDuplicates(
  a: MatchListing,
  b: MatchListing
): boolean {
  const domainA = websiteDomain(a.website);
  const domainB = websiteDomain(b.website);
  if (domainA && domainB && domainA === domainB) return true;

  const nameA = farmNameTokens(a.name).join(" ");
  const nameB = farmNameTokens(b.name).join(" ");
  if (!nameA || nameA !== nameB) return false;

  if (
    a.city &&
    b.city &&
    a.region &&
    b.region &&
    a.city.toLowerCase() === b.city.toLowerCase() &&
    a.region.toLowerCase() === b.region.toLowerCase()
  ) {
    return true;
  }

  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
    return milesBetween(a.lat, a.lng, b.lat, b.lng) <= 2;
  }
  return false;
}
