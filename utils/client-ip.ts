import type { NextApiRequest } from "next";

function normalizeIp(ip: string | undefined): string | undefined {
  const trimmed = ip?.trim();
  if (!trimmed) return undefined;
  return trimmed.startsWith("::ffff:")
    ? trimmed.slice("::ffff:".length)
    : trimmed;
}

function isTruthyEnv(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(value?.toLowerCase() ?? "");
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function firstForwardedIp(
  forwarded: string | string[] | undefined
): string | undefined {
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (!raw) return undefined;
  return normalizeIp(raw.split(",")[0]);
}

function rightmostForwardedIp(
  forwarded: string | string[] | undefined
): string | undefined {
  const values = Array.isArray(forwarded)
    ? forwarded
    : forwarded
      ? [forwarded]
      : [];
  for (let i = values.length - 1; i >= 0; i--) {
    const parts = (values[i] || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const normalized = normalizeIp(parts[parts.length - 1]);
    if (normalized) return normalized;
  }
  return undefined;
}

function trustedProxyIps(): Set<string> {
  return new Set(
    (process.env.TRUSTED_PROXY_IPS ?? "")
      .split(",")
      .map((ip) => normalizeIp(ip))
      .filter((ip): ip is string => !!ip)
  );
}

function shouldTrustForwarded(remoteAddress: string | undefined): boolean {
  if (process.env.VERCEL) return true;
  if (isTruthyEnv(process.env.TRUST_PROXY_HEADERS)) return true;
  const normalized = normalizeIp(remoteAddress);
  return Boolean(normalized && trustedProxyIps().has(normalized));
}

/**
 * Client IP for rate limits. On Vercel, x-vercel-forwarded-for and x-real-ip
 * are set by the edge and are not client-controlled. On Replit, the edge
 * appends the real client as the rightmost x-forwarded-for hop, which is
 * honored only when TRUST_PROXY_HEADERS or TRUSTED_PROXY_IPS says so.
 */
export function getClientIp(req: NextApiRequest): string {
  const remoteAddress = normalizeIp(req.socket?.remoteAddress);

  if (process.env.VERCEL) {
    const vercelForwarded = firstForwardedIp(
      req.headers["x-vercel-forwarded-for"]
    );
    if (vercelForwarded) return vercelForwarded;
    const realIp = normalizeIp(headerValue(req.headers["x-real-ip"]));
    if (realIp) return realIp;
  }

  if (shouldTrustForwarded(remoteAddress)) {
    const forwardedIp = rightmostForwardedIp(req.headers["x-forwarded-for"]);
    if (forwardedIp) return forwardedIp;
    const realIp = normalizeIp(headerValue(req.headers["x-real-ip"]));
    if (realIp) return realIp;
  }

  return remoteAddress ?? "unknown";
}
