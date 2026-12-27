import AsyncStorage from "@react-native-async-storage/async-storage";
import type { DeletionCategory } from "@self-sown/domain";
import { queryClient } from "./query-client";
import { clearNwcConnection } from "./nwc";
import { onboardingListingDraftStorageKey } from "./onboarding-listing-draft";
import { storefrontBasicsDraftStorageKey } from "./storefront-basics-draft";

const QUERY_ROOTS: Record<DeletionCategory, string[]> = {
  content: [
    "seller-profile",
    "seller-nostr-profile",
    "seller-listings",
    "seller-listing-events",
    "seller-market-profile",
  ],
  messages: ["seller-orders"],
  contacts: ["seller-notification-email"],
  analytics: [],
  preferences: [
    "seller-stripe-status",
    "seller-square-status",
    "pos-payment-methods",
    "seller-shipping",
    "content-safety",
  ],
};
/** No blanket storage/cache sweep: another seller or a pending payment may share this device. */
export async function clearScopedDeletionCaches(
  pubkey: string,
  categories: DeletionCategory[]
) {
  if (!/^[0-9a-f]{64}$/.test(pubkey))
    throw new Error("Invalid account identity.");
  const keys: string[] = [];
  if (categories.includes("contacts"))
    keys.push(`self-sown:saved-addresses:${pubkey}`);
  if (categories.includes("content"))
    keys.push(`self-sown:user-profile:${pubkey}`);
  if (categories.includes("content") || categories.includes("contacts"))
    keys.push(storefrontBasicsDraftStorageKey(pubkey));
  if (categories.includes("content"))
    keys.push(onboardingListingDraftStorageKey(pubkey));
  if (categories.includes("preferences")) {
    for (const prefix of [
      "self-sown:account:mints",
      "self-sown:account:read-relays",
      "self-sown:account:write-relays",
      "self-sown:account:blossom-servers",
      "tapToPay:education",
      "self-sown:blocked-accounts",
    ])
      keys.push(`${prefix}:${pubkey}`);
    await clearNwcConnection(pubkey);
  }
  if (keys.length) await AsyncStorage.multiRemove(keys);
  const roots = new Set(
    categories.flatMap((category) => QUERY_ROOTS[category])
  );
  const filters = {
    predicate: (query: { queryKey: readonly unknown[] }) =>
      query.queryKey.includes(pubkey) && roots.has(String(query.queryKey[0])),
  };
  await queryClient.cancelQueries(filters);
  queryClient.removeQueries(filters);
}
