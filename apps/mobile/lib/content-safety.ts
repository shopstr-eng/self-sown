import type { EventTemplate } from "nostr-tools";
import type { SellerOrder } from "@self-sown/domain";

export const REPORT_REASONS = [
  ["nudity", "Sexual content or nudity"],
  ["profanity", "Hateful or offensive language"],
  ["illegal", "Illegal goods or activity"],
  ["spam", "Spam"],
  ["impersonation", "Impersonation"],
  ["malware", "Malware or unsafe links"],
  ["other", "Violence or another safety concern"],
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number][0];
export const SAFETY_LIMITS =
  "Blocking hides this account's public content and incoming order-message history in Self-sown on this device. Existing orders and fulfillment records remain available. It cannot stop publication, erase relay copies, or disable payment and order service alerts.";
const HEX = /^[a-f0-9]{64}$/i;

export function requirePubkey(value: string): string {
  if (!HEX.test(value)) throw new Error("Enter a valid Nostr public key.");
  return value.toLowerCase();
}

export function updateBlockedAccounts(
  accounts: readonly string[],
  owner: string,
  target: string,
  blocked: boolean
): string[] {
  const pubkey = requirePubkey(target);
  if (requirePubkey(owner) === pubkey)
    throw new Error("You cannot block your own account.");
  const result = accounts.filter((key) => key !== pubkey);
  return blocked ? [...new Set([...result, pubkey])] : result;
}

export function buildReport(input: {
  owner: string;
  pubkey: string;
  eventId?: string;
  reason: ReportReason;
  createdAt?: number;
}): EventTemplate {
  const pubkey = requirePubkey(input.pubkey);
  if (requirePubkey(input.owner) === pubkey)
    throw new Error("You cannot report your own account.");
  if (!REPORT_REASONS.some(([reason]) => reason === input.reason))
    throw new Error("Choose a supported report reason.");
  if (input.eventId && !HEX.test(input.eventId))
    throw new Error("The public event ID is invalid.");
  return {
    kind: 1984,
    created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
    // Reports are public. Never accept private order text or identifiers here.
    content: "",
    tags: input.eventId
      ? [
          ["p", pubkey],
          ["e", input.eventId.toLowerCase(), input.reason],
        ]
      : [["p", pubkey, input.reason]],
  };
}

export function hasContentWarning(event: { tags: string[][] }): boolean {
  return event.tags.some(
    (tag) =>
      tag[0] === "content-warning" ||
      (tag[0] === "L" && tag[1] === "content-warning") ||
      (tag[0] === "l" && tag[2] === "content-warning")
  );
}

export function maskBlockedOrderHistory(
  orders: SellerOrder[],
  blockedAccounts: string[] | undefined
): SellerOrder[] {
  return orders.map((order) =>
    !blockedAccounts ||
    (order.buyerPubkey && blockedAccounts.includes(order.buyerPubkey))
      ? { ...order, history: [], unread: false }
      : order
  );
}

export function setMuteListAccount(
  publicTags: string[][],
  privateTags: string[][],
  target: string,
  blocked: boolean
) {
  const pubkey = requirePubkey(target);
  const withoutTarget = (tags: string[][]) =>
    tags.filter((tag) => !(tag[0] === "p" && tag[1]?.toLowerCase() === pubkey));
  return {
    publicTags: withoutTarget(publicTags),
    privateTags: [
      ...withoutTarget(privateTags),
      ...(blocked ? [["p", pubkey]] : []),
    ],
  };
}
