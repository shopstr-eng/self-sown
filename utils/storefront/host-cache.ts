import { SITE_URL } from "@/utils/site-url";

export type HostResolution = {
  slug: string | null;
  pubkey: string | null;
  /**
   * True only when the lookup API reports the domain's TLS certificate live
   * (tls_status "active"). Absent on older lookup deployments — consumers
   * that redirect to the domain (the proxy's www→bare 301) must treat a
   * missing flag as NOT active and fail open to serving locally.
   */
  tlsActive?: boolean;
  /** The seller has no paid plan: serve their stall on the platform instead. */
  paused?: boolean;
  /**
   * True when the lookup API or the network failed. Distinct from a real
   * miss (`slug: null` without this flag). Callers must 503, never show
   * "Domain Not Configured".
   */
  unavailable?: boolean;
};

type CacheEntry = {
  value: HostResolution;
  expiresAt: number;
};

const cache = new Map<string, CacheEntry>();
const TTL_MS = 60 * 1000;
const NEGATIVE_TTL_MS = 30 * 1000;

function getCached(host: string): HostResolution | undefined {
  const e = cache.get(host);
  if (!e) return undefined;
  if (e.expiresAt < Date.now()) {
    cache.delete(host);
    return undefined;
  }
  return e.value;
}

function setCached(host: string, value: HostResolution): void {
  cache.set(host, {
    value,
    expiresAt: Date.now() + (value.slug ? TTL_MS : NEGATIVE_TTL_MS),
  });
}

// Backwards-compatible shims — existing callers expect a slug-only API.
export function getCachedSlug(host: string): string | null | undefined {
  const v = getCached(host);
  return v ? v.slug : undefined;
}

export function setCachedSlug(host: string, slug: string | null): void {
  setCached(host, { slug, pubkey: null });
}

export async function lookupSlugByHost(
  origin: string,
  host: string
): Promise<string | null> {
  const v = await lookupByHost(origin, host);
  return v.slug;
}

/**
 * Canonical platform origin used for the edge-runtime lookup.
 *
 * The proxy runs at the edge on every request, including requests that
 * arrive at a seller's custom domain (e.g. https://naughtygoat.co). If we
 * naively used `request.nextUrl.origin` as the lookup origin, the edge
 * worker would call `https://naughtygoat.co/api/storefront/lookup?...`,
 * looping back out through DNS + TLS into the same edge. On Vercel / Replit
 * this either times out or fails the TLS handshake silently — `fetch`
 * rejects, the surrounding try/catch swallows the error, and `lookupByHost`
 * returns `{ slug: null }`. The proxy then rewrites to `/stall/_custom-domain`
 * and the visitor sees a "Domain Not Configured" placeholder even though
 * the row exists and is verified.
 *
 * Always talking to the platform host avoids the loop entirely. Override
 * with SS_LOOKUP_ORIGIN in non-prod (e.g. preview deployments) if needed
 * (legacy MM_LOOKUP_ORIGIN still honored).
 */
const PLATFORM_LOOKUP_ORIGIN =
  process.env.SS_LOOKUP_ORIGIN ?? process.env.MM_LOOKUP_ORIGIN ?? SITE_URL;

/**
 * Resolve a host to both its shop slug and the seller's pubkey in one
 * round-trip. The proxy uses this to inject `x-ss-shop-pubkey` so the
 * client can seed `storefrontLoadPubkey` from SSR and skip the
 * "mount-bare, fetch slug, then remount inside StorefrontThemeWrapper"
 * race that blanked Safari sessions.
 *
 * The first argument is ignored — we always hit the canonical platform
 * origin (see PLATFORM_LOOKUP_ORIGIN). The signature is preserved for
 * backwards compatibility with proxy.ts.
 */
export async function lookupByHost(
  _requestOrigin: string,
  host: string
): Promise<HostResolution> {
  const cached = getCached(host);
  if (cached !== undefined) return cached;
  const empty: HostResolution = { slug: null, pubkey: null };
  const unavailable: HostResolution = {
    slug: null,
    pubkey: null,
    unavailable: true,
  };
  try {
    const r = await fetch(
      `${PLATFORM_LOOKUP_ORIGIN}/api/storefront/lookup?domain=${encodeURIComponent(host)}`,
      { headers: { "x-internal-lookup": "1" }, cache: "no-store" }
    );
    if (!r.ok) {
      // Only a genuine 404 is a DEFINITIVE negative we may cache: the domain
      // isn't configured/verified, or it belongs to a lapsed (hidden) Pro
      // seller whose custom domain has stopped resolving. Every other failure
      // (500/502/503 from a DB blip, 408/429, or an edge fetch hiccup) is
      // TRANSIENT and must NOT be cached — otherwise a single blip pins every
      // visitor to the "_custom-domain" placeholder for the whole negative-TTL
      // window even though the stall is perfectly fine.
      if (r.status === 404) {
        setCached(host, empty);
        return empty;
      }
      return unavailable;
    }
    // The lookup API has shipped two response shapes across branches:
    // `{ shopSlug, pubkey }` and `{ slug, pubkey }`. Accept either so this
    // file works regardless of which lookup.ts is currently deployed.
    // `tlsActive` is newer still — absent on older deployments, which the
    // proxy's www→bare redirect must read as "not active" (fail open).
    const data = (await r.json()) as {
      shopSlug?: string;
      slug?: string;
      pubkey?: string;
      tlsActive?: boolean;
      paused?: boolean;
    };
    const resolution: HostResolution = {
      slug: data?.shopSlug ?? data?.slug ?? null,
      pubkey: data?.pubkey ?? null,
      tlsActive: data?.tlsActive === true,
      ...(data?.paused === true ? { paused: true } : {}),
    };
    setCached(host, resolution);
    return resolution;
  } catch {
    // Network/TLS error reaching the lookup API — transient. Do not cache,
    // and tell the proxy this is an outage rather than an unconfigured domain.
    return unavailable;
  }
}
