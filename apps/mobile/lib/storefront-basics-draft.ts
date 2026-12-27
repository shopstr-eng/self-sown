import AsyncStorage from "@react-native-async-storage/async-storage";

import type { StorefrontBasicsDraft } from "@self-sown/domain";

const DRAFT_KEY_PREFIX = "self-sown:onboarding:storefront-basics";
const pendingStorageOperations = new Map<string, Promise<void>>();

export function storefrontBasicsDraftStorageKey(pubkey: string): string {
  if (!/^[0-9a-f]{64}$/.test(pubkey)) {
    throw new Error("Invalid account identity.");
  }
  return `${DRAFT_KEY_PREFIX}:${pubkey}`;
}

function isStorefrontBasicsDraft(
  value: unknown
): value is StorefrontBasicsDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.shopName === "string" &&
    typeof draft.about === "string" &&
    typeof draft.notificationEmail === "string" &&
    typeof draft.shopSlug === "string"
  );
}

function enqueueStorageOperation(
  key: string,
  operation: () => Promise<void>
): Promise<void> {
  const previous = pendingStorageOperations.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  pendingStorageOperations.set(key, next);
  void next
    .finally(() => {
      if (pendingStorageOperations.get(key) === next) {
        pendingStorageOperations.delete(key);
      }
    })
    .catch(() => {});
  return next;
}

export async function readStorefrontBasicsDraft(
  pubkey: string
): Promise<StorefrontBasicsDraft | null> {
  const key = storefrontBasicsDraftStorageKey(pubkey);
  await pendingStorageOperations.get(key)?.catch(() => {});
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (isStorefrontBasicsDraft(parsed)) return parsed;
  } catch {
    // Remove a corrupted local draft and let the seller's saved profile load.
  }

  await enqueueStorageOperation(key, () => AsyncStorage.removeItem(key));
  return null;
}

export function saveStorefrontBasicsDraft(
  pubkey: string,
  draft: StorefrontBasicsDraft
): Promise<void> {
  const key = storefrontBasicsDraftStorageKey(pubkey);
  const value = JSON.stringify(draft);
  return enqueueStorageOperation(key, () => AsyncStorage.setItem(key, value));
}

export function clearStorefrontBasicsDraft(pubkey: string): Promise<void> {
  const key = storefrontBasicsDraftStorageKey(pubkey);
  return enqueueStorageOperation(key, () => AsyncStorage.removeItem(key));
}
