const DROP_WORDS = new Set([
  "farm",
  "farms",
  "dairy",
  "ranch",
  "llc",
  "the",
  "co",
  "company",
  "inc",
]);

export function normalizeFarmName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !DROP_WORDS.has(word))
    .join(" ")
    .trim();
}

export function farmNameTokens(name: string): string[] {
  const normalized = normalizeFarmName(name);
  return normalized ? normalized.split(" ") : [];
}

export function slugifyFarmName(name: string, city?: string | null): string {
  const base = [name, city]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72);
  return base || "farm";
}

export function websiteDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.includes("://") ? url : `https://${url}`);
    return parsed.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeEmail(
  email: string | null | undefined
): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.includes("@") ? trimmed : null;
}

export function normalizeGeocodeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}
