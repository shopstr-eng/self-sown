/**
 * Public origin for this deployment. Replit keeps using NEXT_PUBLIC_BASE_URL
 * or REPLIT_DEV_DOMAIN. Vercel preview/production can fall back to VERCEL_URL.
 */
export function getPublicBaseUrl(fallback = "http://localhost:3000"): string {
  const configured = (process.env.NEXT_PUBLIC_BASE_URL || "").trim();
  if (configured) return configured.replace(/\/+$/, "");

  const replit = (process.env.REPLIT_DEV_DOMAIN || "").trim();
  if (replit) return `https://${replit.replace(/\/+$/, "")}`;

  const vercel = (process.env.VERCEL_URL || "").trim();
  if (vercel) {
    const host = vercel.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return `https://${host}`;
  }

  return fallback;
}

/**
 * Base URL for in-deployment HTTP self-calls. A long-lived Replit process
 * still loops back to localhost. Vercel functions have no listener on PORT,
 * so those calls use the public origin instead.
 */
export function getInternalBaseUrl(): string {
  if (process.env.VERCEL) return getPublicBaseUrl("http://localhost:3000");
  const port = process.env.PORT || 5000;
  return `http://localhost:${port}`;
}

export function isVercelRuntime(): boolean {
  return Boolean(process.env.VERCEL);
}
