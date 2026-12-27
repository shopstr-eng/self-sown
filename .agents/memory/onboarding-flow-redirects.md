---
name: Onboarding flow redirects
description: Seller and buyer onboarding routes, and every redirect entry point to update when a step moves.
---

New sellers go `new-account → shop-profile → first-product → stripe-connect → /settings/stall?tab=products&onboarded=1` (own listings plus one next action). `type`, `plan` and `migrate` ride along as query params.

- `user-type` appears only when seller intent is unknown; choosing Vendor goes to `shop-profile`.
- `choose-plan` appears only for a plan deep-link, then goes to `shop-profile`.
- `market-profile` is no longer part of the seller chain (profile lives in settings). Buyers still go `user-type → market-profile → /marketplace`.
- Already-signed-in sellers and returning seller sign-ins still go to `/settings`.
- Finishing keeps two other destinations: Shopify migration and a pending import-draft.

**Rule:** when you insert or move a step, update _every_ entry and redirect, not just the visible button chain: `SignInModal` sign-up redirect, `oauth-success` (new sellers), `new-account`, `user-type` (including its `migrate === "shopify"` auto-redirect), `choose-plan`, and the form-level pushes inside the settings forms used during onboarding.

**Why:** missing one silently bypasses the step and drops threaded params like `plan`.

**How to apply:** grep `router.push`/`router.replace` and `/onboarding/` across pages and components. Progress is one shared list that only marks a step done after a real save; don't add per-page step numbers.

**Custom-stall sign-ups bypass role selection (buyer-only):** A sign-up started on a seller's custom stall/domain must always become a buyer and skip `user-type`. There are MANY sign-up entry points in `SignInModal`, and they don't all route the same way: the 5 in-modal completions (nostr extension/bunker/nsec/ncryptsec, email sign-up, recovery-key close) can route directly to `/onboarding/market-profile?type=buyer`, but **"Create New Account"** (→`new-account`→`user-type`) and **OAuth/Google sign-up** (→external→`oauth-success`→`user-type` for new users) leave the modal first and only rejoin at `user-type`. The custom-stall signal in the modal is `!!sellerBranding`. Cover the leave-the-modal paths with a timestamped `localStorage` marker (`buyerOnlySignup`) set only on a custom stall, consumed+cleared once in `user-type` with a short TTL (stale markers from abandoned/cancelled OAuth must be ignored), plus clear-on-open when the modal mounts off a custom stall. **Why:** `localStorage` is origin-scoped and survives the OAuth full-page round-trip, but stall-slug routes share the `milk.market` origin with the main marketplace, so an un-TTL'd marker could force a later unrelated seller sign-up into the buyer flow. **Rule:** every surface that mounts `SignInModal` on a stall route must render it under `StorefrontBrandingProvider` (or pass `sellerBranding` explicitly) so it stays branded + buyer-gated. Mounting the modal as a sibling _outside_ `StorefrontThemeWrapper` silently drops branding, because the provider only wraps the wrapper's `children` and only when the seller has a Pro custom storefront (`hasCustomStorefront`). Non-Pro stalls render fully unthemed, so an unbranded (Milk Market) modal correctly matches them — branding is intentionally tied to Pro storefront presence, the same signal the other branded surfaces (`protected-route`, `profile-dropdown`) use.
