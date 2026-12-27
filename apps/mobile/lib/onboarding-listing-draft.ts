import AsyncStorage from "@react-native-async-storage/async-storage";

import type { SellerListingDraft } from "@self-sown/domain";

const DRAFT_KEY_PREFIX = "self-sown:onboarding:listing";
const pendingStorageOperations = new Map<string, Promise<void>>();

export function onboardingListingDraftStorageKey(pubkey: string): string {
  if (!/^[0-9a-f]{64}$/.test(pubkey)) {
    throw new Error("Invalid account identity.");
  }
  return `${DRAFT_KEY_PREFIX}:${pubkey}`;
}

function isSellerListingDraft(value: unknown): value is SellerListingDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.title === "string" &&
    typeof draft.description === "string" &&
    Array.isArray(draft.images) &&
    draft.images.every((image) => typeof image === "string") &&
    typeof draft.price === "string" &&
    typeof draft.currency === "string" &&
    Array.isArray(draft.categories) &&
    draft.categories.every((category) => typeof category === "string") &&
    typeof draft.location === "string" &&
    typeof draft.shippingType === "string" &&
    typeof draft.shippingCost === "string" &&
    Array.isArray(draft.pickupLocations) &&
    draft.pickupLocations.every((location) => typeof location === "string") &&
    typeof draft.quantity === "string" &&
    (draft.status === "active" || draft.status === "inactive")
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

export async function readOnboardingListingDraft(
  pubkey: string
): Promise<SellerListingDraft | null> {
  const key = onboardingListingDraftStorageKey(pubkey);
  await pendingStorageOperations.get(key)?.catch(() => {});
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (isSellerListingDraft(parsed)) return parsed;
  } catch {
    // Remove a corrupted draft and let the seller start a clean product form.
  }

  await enqueueStorageOperation(key, () => AsyncStorage.removeItem(key));
  return null;
}

export function saveOnboardingListingDraft(
  pubkey: string,
  draft: SellerListingDraft
): Promise<void> {
  const key = onboardingListingDraftStorageKey(pubkey);
  const value = JSON.stringify(draft);
  return enqueueStorageOperation(key, () => AsyncStorage.setItem(key, value));
}

export function clearOnboardingListingDraft(pubkey: string): Promise<void> {
  const key = onboardingListingDraftStorageKey(pubkey);
  return enqueueStorageOperation(key, () => AsyncStorage.removeItem(key));
}
