import type { NextApiRequest, NextApiResponse } from "next";
import { getSiteHost } from "@/utils/site-url";
import { isSelfHost } from "@/utils/self-host/config";

function normalizeHost(host: string | undefined): string {
  return (host || "").split(":")[0]?.toLowerCase().replace(/\.$/, "") ?? "";
}

/** Domain-verification proofs belong on the marketplace host only. */
export function isMarketplaceHost(host: string | undefined): boolean {
  if (isSelfHost()) return false;
  const got = normalizeHost(host);
  const site = normalizeHost(getSiteHost());
  return got === site || got === `www.${site}`;
}

export function envToken(name: string): string {
  return (process.env[name] || "").trim();
}

export function rejectUnlessGet(
  req: NextApiRequest,
  res: NextApiResponse
): boolean {
  if (req.method === "GET" || req.method === "HEAD") return false;
  res.setHeader("Allow", "GET, HEAD");
  res.status(405).end();
  return true;
}
