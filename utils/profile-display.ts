/**
 * Public seller labels and deleted-account detection.
 *
 * Listing pages used to prefer a verified NIP-05 (often email-shaped) and
 * hard-cut the result at 15 characters. Shoppers need the farm or shop name.
 * A Nostr profile tombstone (`deleted: true`, or the common "Deleted Account"
 * rewrite) means the seller is gone even if a shop record and listings remain.
 */

export const DELETED_ACCOUNT_LABEL = "Deleted Account";

type ProfileContentLike = {
  name?: unknown;
  display_name?: unknown;
  about?: unknown;
  nip05?: unknown;
  deleted?: unknown;
};

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isAddressLikeIdentifier(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes("@")) return true;
  return /^(npub1|nprofile1)[0-9a-z]+$/i.test(trimmed);
}

export function parseProfileContent(
  raw: unknown
): ProfileContentLike | null {
  if (!raw) return null;
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as ProfileContentLike;
  }
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as ProfileContentLike;
  } catch {
    return null;
  }
}

export function isDeletedNostrProfile(content: unknown): boolean {
  const profile = parseProfileContent(content);
  if (!profile) return false;
  if (profile.deleted === true) return true;

  const name = trimmedString(profile.name);
  const displayName = trimmedString(profile.display_name);
  const about = trimmedString(profile.about);
  const tombstoneName =
    name === DELETED_ACCOUNT_LABEL || displayName === DELETED_ACCOUNT_LABEL;
  return tombstoneName && about === DELETED_ACCOUNT_LABEL;
}

export function resolvePublicDisplayName({
  shopName,
  displayName,
  name,
  fallback = "",
  deleted = false,
}: {
  shopName?: string | null;
  displayName?: string | null;
  name?: string | null;
  fallback?: string;
  deleted?: boolean;
}): string {
  if (deleted) return DELETED_ACCOUNT_LABEL;

  for (const candidate of [shopName, displayName, name]) {
    const value = trimmedString(candidate);
    if (value && !isAddressLikeIdentifier(value)) return value;
  }

  const fallbackValue = trimmedString(fallback);
  if (fallbackValue && !isAddressLikeIdentifier(fallbackValue)) {
    return fallbackValue;
  }
  return fallbackValue;
}

export function shortPubkeyLabel(npub: string): string {
  const value = npub.trim();
  if (value.length <= 16) return value;
  return `${value.slice(0, 12)}…`;
}
