---
name: UI unslop rules Parts 4 and 5
description: Rules 49-67 (@gkurttech) the user wants followed on all future UI work.
---

Source: "How to unslop your UI" Parts 4 and 5 (@gkurttech). Also recorded in replit.md. Apply with judgment, alongside rules 1–48. Visual, copy, and layout only. Never change SEO/AEO copy, auth logic, payment or escrow logic, or analytics events.

49. **Make it feel like one app.** Sibling screens share heading weight and capitalization, row alignment, button size and baseline, and label style. Dates and prices use the shared format from rule 34 on web and mobile.
50. **No toast for the obvious.** If the control already shows the result, skip the success toast. Keep the new-version toast.
51. **Say what went wrong.** Replace generic "Something went wrong" / "Failed to…" copy with the specific cause when the code knows it, and a control that names the next action.
52. **Line up your numbers.** Right-align amount columns and use tabular figures.
53. **No arrows on buttons.** Remove trailing arrows on buttons. Turn text links that end in "→" into clean underlined links. Keep row chevrons.
54. **Use words customers know.** Soften protocol jargon on visible labels (nsec, npub, Nostr Wallet Connect). Keep the technical term as secondary text where needed. Do not change auth logic.
55. **No grid backgrounds.** Do not use decorative grid or plus patterns. Use plain brand backgrounds.
56. **Stop fading everything in.** Page content shows immediately. Popups and notices may keep entrance motion.
57. **Number only real steps.** Number a sequence only when the person is actually moving through ordered steps.
58. **One strong visual anchor.** Content and landing pages get one dominant real photo. Storefront heroes use the seller image when set. Lighten a heavy default overlay. Reserve image space.
59. **Keep the earth-tone palette.** Keep cream, sand, green, yellow, and mobile terracotta. Do not default new designs to beige.
60. **Keep filters in the URL.** Marketplace filters, storefront search/sort/category, and mobile order filters belong in the URL or Expo Router params. Use replace-state so analytics does not log extra page views. Never put private contact searches in URLs. Do not change canonical URLs.
61. **No separator characters.** Replace inline "·" or "|" joins with spacing or aligned columns.
62. **Don't squeeze text.** Give descriptions room and stack on narrow screens. Keep tap targets.
63. **Put controls next to what they change.** Place the action beside the status or field it updates.
64. **Skip the greeting.** Sprout opens with a compact, literal line and still says what it can do.
65. **Group related things.** Tight spacing within a group and larger gaps between groups. Use spacing, not nested cards.
66. **Consistent fonts and icons.** Keep Poppins plus Heroicons on web and Ionicons on mobile. Seller-chosen storefront fonts stay.
67. **Logos for recognizable brands.** Use brand logos only on secondary links such as social, with accessible names. Keep text on sign-in and payment choices.

**Why:** the user asked for these to guide all future changes. Owner rulings: remove `bg-grid-pattern` across the site; keep the earth-tone palette and do not default new designs to beige.
**How to apply:** check every UI change. Dates and prices go through the shared formatters in `packages/domain/src/format.ts`. On auth and payment screens, change only error sentences and visual layout.
