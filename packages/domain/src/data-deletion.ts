export const DELETION_CATEGORIES = {
  content: "Public profile, storefront, listings, posts and comments",
  messages:
    "Cached messages, order conversation state and completed-order contact details",
  contacts:
    "Contacts, notification email and automations with their related engagement",
  analytics: "Email engagement and cart analytics",
  preferences: "Server preferences and connected-service settings",
} as const;
export type DeletionCategory = keyof typeof DELETION_CATEGORIES;
export type DeletionScope = {
  mode: "account" | "data";
  categories: DeletionCategory[];
};
export const DELETION_NOTICE = [
  "Deletion is irreversible. Back up your Nostr key and export any wallet funds before continuing.",
  "Deleting a Self-sown account does not destroy your Nostr identity, external wallets, or Stripe/Square accounts.",
  "Deleting your account does not cancel a membership bought through Apple. Cancel it on your iPhone in Settings → your name → Subscriptions, or Apple will keep billing you.",
  "Independent relays may retain copies even after accepting a signed deletion request. Messages authored by other keys cannot be deleted from relays with your key.",
  "Relay requests cover owned events known to Self-sown. Uncached history or additional relays may need a separate inventory; contact support@self-sown.com for help.",
  "Payment, fulfillment, dispute and fund-recovery records may need review or retention. We do not promise immediate deletion of those records or third-party backups.",
  "Minimal public-key, event-reference and timestamp suppression records prevent old content from being cached again. New events explicitly published after deletion can recreate content.",
  "Wallet bearer proofs and unresolved payment/escrow recovery material are not erased automatically.",
  "Device cleanup is a separate final step after saving your receipt. Legacy browser data without an identity label is not automatically erased because it may belong to another account.",
] as const;
export function normalizeDeletionScope(input: unknown): DeletionScope {
  if (!input || typeof input !== "object")
    throw new Error("Choose a deletion scope.");
  const { mode, categories } = input as DeletionScope;
  if (mode !== "account" && mode !== "data")
    throw new Error("Invalid deletion mode.");
  if (
    !Array.isArray(categories) ||
    categories.some(
      (c) => !(typeof c === "string" && Object.hasOwn(DELETION_CATEGORIES, c))
    )
  )
    throw new Error("Invalid data categories.");
  const selected =
    mode === "account"
      ? (Object.keys(DELETION_CATEGORIES) as DeletionCategory[])
      : [...new Set(categories)].sort();
  if (!selected.length) throw new Error("Choose at least one data category.");
  return { mode, categories: selected };
}
export type DeletionRelayResult = {
  relay: string;
  accepted: number;
  failed: number;
  pending?: number;
  acceptedEventIds?: string[];
};
export type DeletionReceipt = {
  id: string;
  mode: "account" | "data";
  categories: DeletionCategory[];
  status: "prepared" | "local_removed" | "completed" | "partial";
  eventCount: number;
  counts: Record<string, number>;
  blockers: string[];
  retained: string[];
  relays: string[];
  relayResults: DeletionRelayResult[];
  templates: {
    kind: number;
    content: string;
    created_at: number;
    tags: string[][];
  }[];
};
