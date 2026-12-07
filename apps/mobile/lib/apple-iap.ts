import { Platform } from "react-native";
import Purchases, {
  PURCHASES_ERROR_CODE,
  type PurchasesPackage,
} from "react-native-purchases";

import type { ProCheckoutPlan } from "./pro-membership";

// App Store in-app purchases for Herd memberships (iOS only — Apple requires
// IAP for digital memberships bought inside an iPhone app; Android and the web
// keep card checkout). RevenueCat wraps StoreKit; the seller's Nostr pubkey is
// the RevenueCat app user ID so the server can look the purchase up and grant
// the same membership the web uses. The server never trusts this client's
// claim — after a purchase the app asks it to re-read RevenueCat.

// Public SDK key (safe to ship in the app binary), injected at build time.
const IOS_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY ?? "";

// App Store product identifiers, matching the RevenueCat/App Store Connect
// products (and REVENUECAT_PRODUCTS in utils/pro/apple-iap.ts on the server).
export const APPLE_PRODUCT_IDS: Record<ProCheckoutPlan, string> = {
  monthly: "selfsown_herd_monthly",
  yearly: "selfsown_herd_yearly",
  lifetime: "selfsown_wrangler_lifetime",
};

// Wrangler Lifetime is not sold on iPhone yet: Apple caps one-time purchases
// for this account at $1,000, below the lifetime price. The App Store product
// exists (unpriced); flip this once Apple approves a higher price point.
export const APPLE_LIFETIME_ENABLED = false;

export function isAppleIapPlatform(): boolean {
  return Platform.OS === "ios";
}

export function isAppleIapConfigured(): boolean {
  return isAppleIapPlatform() && IOS_API_KEY.length > 0;
}

let configuredFor: string | null = null;

async function ensureConfigured(pubkey: string): Promise<void> {
  if (!isAppleIapConfigured()) {
    throw new Error("In-app purchases are not available in this build.");
  }
  if (configuredFor === null) {
    Purchases.configure({ apiKey: IOS_API_KEY, appUserID: pubkey });
    configuredFor = pubkey;
    return;
  }
  if (configuredFor !== pubkey) {
    await Purchases.logIn(pubkey);
    configuredFor = pubkey;
  }
}

export interface AppleOffer {
  plan: ProCheckoutPlan;
  /** Localized price string from the App Store, e.g. "$30.00". */
  priceString: string;
  pkg: PurchasesPackage;
}

export function planForProductId(productId: string): ProCheckoutPlan | null {
  const entry = (Object.keys(APPLE_PRODUCT_IDS) as ProCheckoutPlan[]).find(
    (plan) => APPLE_PRODUCT_IDS[plan] === productId
  );
  return entry ?? null;
}

/** Load the App Store prices for the three plans (current offering). */
export async function loadAppleOffers(
  pubkey: string
): Promise<Partial<Record<ProCheckoutPlan, AppleOffer>>> {
  await ensureConfigured(pubkey);
  const offerings = await Purchases.getOfferings();
  const result: Partial<Record<ProCheckoutPlan, AppleOffer>> = {};
  for (const pkg of offerings.current?.availablePackages ?? []) {
    const plan = planForProductId(pkg.product.identifier);
    if (plan === "lifetime" && !APPLE_LIFETIME_ENABLED) continue;
    if (plan && !result[plan]) {
      result[plan] = { plan, priceString: pkg.product.priceString, pkg };
    }
  }
  return result;
}

/**
 * Buy a plan through Apple. Resolves "purchased" or "cancelled" (the seller
 * closed Apple's sheet); any other failure throws.
 */
export async function purchaseApplePlan(
  pubkey: string,
  offer: AppleOffer
): Promise<"purchased" | "cancelled"> {
  await ensureConfigured(pubkey);
  try {
    await Purchases.purchasePackage(offer.pkg);
    return "purchased";
  } catch (error) {
    if (isPurchaseCancelled(error)) return "cancelled";
    throw error;
  }
}

export function isPurchaseCancelled(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; userCancelled?: unknown };
  return (
    e.userCancelled === true ||
    e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
  );
}

export async function restoreApplePurchases(pubkey: string): Promise<void> {
  await ensureConfigured(pubkey);
  await Purchases.restorePurchases();
}

/** Open Apple's own subscription management sheet. */
export async function openAppleSubscriptionManagement(
  pubkey: string
): Promise<void> {
  await ensureConfigured(pubkey);
  await Purchases.showManageSubscriptions();
}
