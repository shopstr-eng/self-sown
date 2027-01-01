// Apple in-app purchase rail for Herd memberships (iOS app only).
//
// The iOS app sells the same three plans through the App Store using
// RevenueCat (react-native-purchases), with the seller's Nostr pubkey as the
// RevenueCat app user ID. The server never trusts the client or a webhook body
// for entitlement: every grant comes from reading the customer's purchases
// straight from RevenueCat's REST API and mapping that onto the shared
// pro_memberships row. Direct REVENUECAT_SECRET_KEY is preferred; the Replit
// connector remains the fallback so current production keeps working.
//
// Two callers trigger a sync: the app right after a purchase/restore (signed
// by the seller) and RevenueCat's webhook (renewals, cancellations, refunds),
// which is only a "re-read this customer" nudge.

import { ReplitConnectors } from "@replit/connectors-sdk";

import {
  applyProAppleState,
  getProMembership,
  grantLifetimeMembership,
  revokeAppleLifetimeMembership,
} from "@/utils/db/pro-membership";
import {
  computeLapseTimeline,
  PRO_STRIPE_GRACE_DAYS,
  type ProTerm,
} from "@/utils/pro/constants";
import { cancelExistingProSubscription } from "@/utils/pro/membership";

// RevenueCat project + product ids created for the iOS app. These are
// identifiers, not credentials (the connector holds the credential).
export const REVENUECAT_PROJECT_ID = "projf45ca13f";
export const REVENUECAT_PRODUCTS = {
  monthly: { id: "prodd9195e0891", storeId: "selfsown_herd_monthly" },
  yearly: { id: "prodc4155a3b25", storeId: "selfsown_herd_yearly" },
  lifetime: { id: "prod9b2953233c", storeId: "selfsown_wrangler_lifetime" },
} as const;

// Owner decision: App Store prices are grossed up for a 30% Apple commission
// (card / 0.7), so the full card price is kept even outside the Small Business
// Program: $30/mo and $239.99/yr (Apple has no $240.00 point). Lifetime is not
// sold on iPhone yet (Apple caps one-time prices at $1,000 for this account).
// The app always displays StoreKit's localized price, never these numbers.
export const APPLE_IAP_COMMISSION_RATE = 0.3;
export function appleTargetPriceCents(cardPriceCents: number): number {
  return Math.round(cardPriceCents / (1 - APPLE_IAP_COMMISSION_RATE));
}

const PUBKEY_RE = /^[0-9a-f]{64}$/;

export function isAppleAppUserId(value: unknown): value is string {
  return typeof value === "string" && PUBKEY_RE.test(value);
}

// Subset of RevenueCat API v2 Subscription / Purchase objects we rely on.
export interface RevenueCatSubscription {
  product_id: string;
  current_period_ends_at?: number | null;
  ends_at?: number | null;
  gives_access?: boolean;
  status?: string;
  auto_renewal_status?: string;
  environment?: string;
}

export interface RevenueCatPurchase {
  product_id: string;
  status?: string; // "owned" | "refunded"
  environment?: string;
}

const MAX_IDS_PER_EVENT = 20;

// App user IDs a RevenueCat webhook event refers to (pubkeys only).
export function collectWebhookAppUserIds(body: unknown): string[] {
  const event =
    body && typeof body === "object"
      ? (body as { event?: Record<string, unknown> }).event
      : undefined;
  if (!event || typeof event !== "object") return [];
  const candidates: unknown[] = [event.app_user_id, event.original_app_user_id];
  for (const key of ["aliases", "transferred_from", "transferred_to"]) {
    const list = event[key];
    if (Array.isArray(list)) candidates.push(...list);
  }
  const ids = new Set<string>();
  for (const value of candidates) {
    if (isAppleAppUserId(value)) ids.add(value);
    if (ids.size >= MAX_IDS_PER_EVENT) break;
  }
  return [...ids];
}

export interface AppleMembershipDecision {
  lifetime: "owned" | "refunded" | "none";
  subscription: {
    term: ProTerm;
    periodEnd: Date;
    cancelAtPeriodEnd: boolean;
  } | null;
}

function termForProduct(productId: string): ProTerm | null {
  if (productId === REVENUECAT_PRODUCTS.monthly.id) return "monthly";
  if (productId === REVENUECAT_PRODUCTS.yearly.id) return "yearly";
  return null;
}

/**
 * Pure mapping from RevenueCat's view of a customer to what the membership row
 * should say. Lifetime wins over any subscription. Among subscriptions the one
 * whose access runs latest is used; a subscription that no longer gives access
 * (expired or refunded) ends at the earlier of its period end and `ends_at`,
 * so refunds shorten access instead of leaving the full period in place.
 */
export function decideAppleMembership(
  subscriptions: RevenueCatSubscription[],
  purchases: RevenueCatPurchase[]
): AppleMembershipDecision {
  const lifetimePurchases = purchases.filter(
    (p) => p.product_id === REVENUECAT_PRODUCTS.lifetime.id
  );
  const lifetime = lifetimePurchases.some((p) => p.status !== "refunded")
    ? "owned"
    : lifetimePurchases.length > 0
      ? "refunded"
      : "none";

  let best: AppleMembershipDecision["subscription"] = null;
  for (const sub of subscriptions) {
    const term = termForProduct(sub.product_id);
    if (!term) continue;
    const periodEndMs = sub.current_period_ends_at ?? null;
    if (!periodEndMs || !Number.isFinite(periodEndMs)) continue;
    let endMs = periodEndMs;
    if (sub.gives_access === false && sub.ends_at && sub.ends_at < endMs) {
      endMs = sub.ends_at;
    }
    if (best && best.periodEnd.getTime() >= endMs) continue;
    best = {
      term,
      periodEnd: new Date(endMs),
      cancelAtPeriodEnd:
        sub.gives_access === false ||
        sub.status === "expired" ||
        (sub.auto_renewal_status !== undefined &&
          sub.auto_renewal_status !== "will_renew" &&
          sub.auto_renewal_status !== "will_change_product" &&
          sub.auto_renewal_status !== "has_already_renewed"),
    };
  }

  return { lifetime, subscription: best };
}

let connectors: ReplitConnectors | null = null;
function getConnectors(): ReplitConnectors {
  if (!connectors) connectors = new ReplitConnectors();
  return connectors;
}

function revenueCatSecret(): string {
  return (
    process.env.REVENUECAT_SECRET_KEY ||
    process.env.REVENUECAT_API_KEY ||
    ""
  ).trim();
}

async function revenueCatGet(path: string): Promise<Response> {
  const secret = revenueCatSecret();
  if (secret) {
    return fetch(`https://api.revenuecat.com${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secret}`,
        Accept: "application/json",
      },
    });
  }
  return getConnectors().proxy("revenuecat", path, { method: "GET" });
}

async function listCustomerItems<T>(
  pubkey: string,
  kind: "subscriptions" | "purchases"
): Promise<T[]> {
  const path =
    `/v2/projects/${REVENUECAT_PROJECT_ID}/customers/` +
    `${encodeURIComponent(pubkey)}/${kind}?limit=100`;
  const response = await revenueCatGet(path);
  // RevenueCat answers 404 for an app user ID it has never seen: no purchases.
  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error(`RevenueCat ${kind} lookup failed (${response.status})`);
  }
  const body = (await response.json()) as { items?: T[] };
  return Array.isArray(body.items) ? body.items : [];
}

export type AppleSyncResult =
  | "lifetime"
  | "subscription"
  | "subscription_skipped"
  | "lifetime_revoked"
  | "none";

/**
 * Re-read a seller's App Store purchases from RevenueCat and apply them to
 * their membership. Safe to call any number of times: every write is an
 * idempotent upsert of RevenueCat's current answer. Throws on RevenueCat or
 * database errors so webhook deliveries are retried.
 */
export async function syncAppleMembership(
  pubkey: string
): Promise<AppleSyncResult> {
  if (!isAppleAppUserId(pubkey)) {
    throw new Error("Invalid app user id");
  }
  const [subscriptions, purchases] = await Promise.all([
    listCustomerItems<RevenueCatSubscription>(pubkey, "subscriptions"),
    listCustomerItems<RevenueCatPurchase>(pubkey, "purchases"),
  ]);
  const decision = decideAppleMembership(subscriptions, purchases);

  if (decision.lifetime === "owned") {
    const existing = await getProMembership(pubkey);
    if (!existing?.lifetime) {
      // Stop any card subscription so the seller is never billed twice.
      await cancelExistingProSubscription(pubkey);
      await grantLifetimeMembership({ pubkey, billingMethod: "apple" });
    }
    return "lifetime";
  }

  let revoked = false;
  if (decision.lifetime === "refunded") {
    revoked = await revokeAppleLifetimeMembership(pubkey);
  }

  if (decision.subscription) {
    const { graceUntil, readonlyUntil } = computeLapseTimeline(
      decision.subscription.periodEnd,
      PRO_STRIPE_GRACE_DAYS
    );
    const written = await applyProAppleState({
      pubkey,
      term: decision.subscription.term,
      currentPeriodEnd: decision.subscription.periodEnd,
      graceUntil,
      readonlyUntil,
      cancelAtPeriodEnd: decision.subscription.cancelAtPeriodEnd,
    });
    return written ? "subscription" : "subscription_skipped";
  }

  return revoked ? "lifetime_revoked" : "none";
}
