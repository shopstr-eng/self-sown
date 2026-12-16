import type { IncomingMessage, ServerResponse } from "http";
import { customDomainHostFromHeader } from "@/utils/site-url";
import { selfHostHeaderTrusted } from "@/utils/self-host/routing";

/**
 * Shared CDN/proxy cache header for public, anonymous catalog pages
 * (/marketplace, /stall/*, /listing/*). Browsers still revalidate each visit
 * (max-age=0) so a fresh deploy is picked up immediately, while shared caches
 * may hold the page for 60s and serve stale for up to 5 minutes while
 * revalidating in the background.
 */
export const PUBLIC_CATALOG_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

function headerVal(
  headers: IncomingMessage["headers"] | undefined,
  name: string
): string | null {
  const v = headers?.[name];
  if (Array.isArray(v)) return v[0] ?? null;
  return typeof v === "string" ? v : null;
}

/**
 * Set public cache headers on a platform-host 200 response whose SSR HTML is
 * identical for every visitor (no cookies, auth, or per-user data read).
 * Custom-domain and self-host renders keep Next.js's default no-store.
 */
export function setPublicCatalogCacheHeaders(
  req: Pick<IncomingMessage, "headers"> | undefined,
  res: Pick<ServerResponse, "headersSent" | "setHeader"> | undefined
): void {
  if (!res || res.headersSent) return;
  const isCustomDomain =
    headerVal(req?.headers, "x-ss-custom-domain") === "1" ||
    !!customDomainHostFromHeader(req?.headers?.["x-ss-custom-domain-host"]);
  const isSelfHost = selfHostHeaderTrusted(
    process.env.SS_SELF_HOST ?? process.env.MM_SELF_HOST,
    headerVal(req?.headers, "x-ss-self-host")
  );
  if (isCustomDomain || isSelfHost) return;
  res.setHeader("Cache-Control", PUBLIC_CATALOG_CACHE_CONTROL);
  res.setHeader("Vary", "Accept, User-Agent");
}
