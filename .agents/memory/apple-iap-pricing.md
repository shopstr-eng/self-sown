---
name: Apple in-app purchase pricing
description: Owner rule for App Store membership prices vs card prices, and how the iOS app displays them.
---

App Store (in-app purchase) Herd/Wrangler prices are grossed up so the net
after Apple's 30% cut equals the card (Stripe) price: price = card / 0.7
(owner request, 2026-12-06; replaced an earlier +30% markup). Targets: monthly
$30, yearly $240, lifetime $3,000.

**Why:** owner wants to keep the original amount after Apple's commission.

**How to apply:** if card prices change, re-derive Apple prices as card / 0.7
and update App Store Connect. The iOS app must show StoreKit's localized price
string, never hardcoded cents. Android/web stay on card prices.
