---
name: Apple in-app purchase pricing
description: Owner rule for App Store membership prices vs card prices, and how the iOS app displays them.
---

App Store (in-app purchase) Herd/Wrangler prices = card (Stripe) prices + 30%
(owner request, 2026-12-06). Targets: monthly $27.30, yearly $218.40, lifetime
$2,730; App Store Connect snaps each to Apple's nearest price point.

**Why:** offset Apple's commission (owner's choice; note +30% does not fully
cover a 30% cut — that would need ~+43%; with the Small Business Program the
cut is 15%).

**How to apply:** if card prices change, re-derive the Apple prices with the
same markup and update App Store Connect. The iOS app must show StoreKit's
localized price string, never hardcoded cents. Android/web stay on card prices.
