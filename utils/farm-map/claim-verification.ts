import { createHash, randomBytes, randomInt } from "crypto";
import { resolveTxt } from "dns/promises";
import { safeFetch } from "@/utils/url-safety";
import { websiteDomain } from "./normalize";

export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function createEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function createWebsiteToken(): string {
  return randomBytes(16).toString("hex");
}

export function homepageUrl(website: string): string | null {
  try {
    const parsed = new URL(
      website.includes("://") ? website : `https://${website}`
    );
    return `${parsed.protocol}//${parsed.host}/`;
  } catch {
    return null;
  }
}

export async function websiteHasMetaToken(
  website: string,
  token: string
): Promise<boolean> {
  const url = homepageUrl(website);
  if (!url) return false;
  const response = await safeFetch(url, {
    timeoutMs: 8000,
    followRedirects: true,
    accept: "text/html",
  });
  if (!response.ok) return false;
  const html = await response.text();
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- The dynamic pattern is escaped or built from a validated constant.
  const pattern = new RegExp(
    `<meta[^>]+name=["']self-sown-verify["'][^>]+content=["']${escaped}["']`,
    "i"
  );
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- The dynamic pattern is escaped or built from a validated constant.
  const reverse = new RegExp(
    `<meta[^>]+content=["']${escaped}["'][^>]+name=["']self-sown-verify["']`,
    "i"
  );
  return pattern.test(html) || reverse.test(html);
}

export async function websiteLinksToStall(
  website: string,
  stallSlug: string,
  customDomain?: string | null
): Promise<boolean> {
  const url = homepageUrl(website);
  if (!url) return false;
  const response = await safeFetch(url, {
    timeoutMs: 8000,
    followRedirects: true,
    accept: "text/html",
  });
  if (!response.ok) return false;
  const html = (await response.text()).toLowerCase();
  if (html.includes(`/stall/${stallSlug.toLowerCase()}`)) return true;
  if (customDomain && html.includes(customDomain.toLowerCase())) return true;
  return false;
}

export async function dnsHasVerifyToken(
  website: string,
  token: string
): Promise<boolean> {
  const domain = websiteDomain(website);
  if (!domain) return false;
  try {
    const records = await resolveTxt(domain);
    return records.some((parts) =>
      parts.join("").includes(`self-sown-verify=${token}`)
    );
  } catch {
    return false;
  }
}

export function domainsMatch(
  listingWebsite: string | null,
  candidate: string | null
): boolean {
  const left = websiteDomain(listingWebsite);
  const right = websiteDomain(candidate);
  return Boolean(left && right && left === right);
}
