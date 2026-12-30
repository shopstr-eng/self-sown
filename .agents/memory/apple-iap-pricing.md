---
name: Apple in-app purchase pricing
description: Owner rules for App Store membership prices vs card prices, the lifetime exception, and how the iOS app displays prices.
---

Rules (owner decisions, 2026-12-06):

- iPhone subscription prices = card price / 0.7 (priced for a 30% cut even though
  the account is in the Small Business Program at 15% — owner chose the higher
  price knowingly). Monthly $30, Yearly $239.99 (no $240.00 point exists).
- Wrangler Lifetime is NOT sold on iPhone: Apple caps one-time IAP prices at
  $1,000 for this account. The ASC product exists unpriced; app flag
  APPLE_LIFETIME_ENABLED stays false until Apple approves a higher price point.
- Android/web keep card prices. The iOS app shows StoreKit's localized price,
  never hardcoded cents.

**Why:** owner wants to keep at least the card amount after Apple's cut, and
won't sell lifetime far below its $2,100 card price.

**How to apply:** if card prices change, re-derive (card / 0.7, snap to an
existing Apple price point) and re-run apps/mobile/scripts/appstore-iap.mjs.
ASC price points: customerPrice strings are loosely formatted ("30.0"), compare
numerically; an IAP's iapPriceSchedule exists even when unpriced (check
manualPrices); full-territory subscription pricing is ~175 POSTs and can exceed
a 5-minute shell timeout — run detached and re-run (script is idempotent).

Keep the unpriced Lifetime product detached from the current RevenueCat
offering, not just hidden by the app's Lifetime flag.

**Why:** RevenueCat resolves the offering's products through StoreKit before the
app filters packages. A client-side visibility flag does not prevent a request
for an unavailable store product. Detaching a package association preserves the
product and historical purchases.

**How to apply:** when disabling a store plan, inspect the actual current
RevenueCat offering and remove its product association there too. Matching SDK
keys, identifiers and credential-configured flags do not prove on-device
StoreKit retrieval works; verify in TestFlight, and independently check Apple's
active paid agreement, banking/tax requirements and review metadata.

The owner confirmed monthly/yearly prices loaded in the existing TestFlight
binary after the missing RevenueCat App Store Connect connection was configured,
unpriced Lifetime was detached, and the app was reopened. This verified product
loading, not a completed purchase or restore. Do not claim a particular one of
those combined changes was the sole cause, or require a new binary for
dashboard-only corrections.
