---
name: UI unslop rules Parts 4 and 5
description: Rules 49-67 (@gkurttech) the user wants followed on all future UI work.
---

Source: "How to unslop your UI" Parts 4 and 5 (@gkurttech). Also recorded in replit.md. Apply with judgment, alongside rules 1–48. Part 4’s matched corners are already rule 14. Visual, copy, and layout only. Never change SEO/AEO copy, auth logic, payment or escrow logic, or analytics events.

49. **Make it feel like one app.** Sibling screens share heading weight and capitalization, row alignment, button size and baseline, and label style. Dates and prices use the shared format from rule 34 on web and mobile.
50. **No toast for the obvious.** If the control already shows the result, skip the success toast. Keep the new-version toast.
51. **Say what went wrong.** Replace generic "Something went wrong" / "Failed to…" copy with the specific cause when the code knows it, and a control that names the next action.
52. **Line up your numbers.** Right-align amount columns with tabular figures so decimals align; never center them.
53. **No arrows on buttons.** Remove trailing arrows on buttons. Turn text links that end in "→" into clean underlined links. Keep row chevrons (rule 8) and external-link marks on text links.
54. **Use words customers know.** Replace internal and protocol jargon with everyday words on visible labels (nsec, npub, Nostr Wallet Connect). Keep the technical term as secondary text where needed. Do not change auth logic.
55. **No grid backgrounds.** Do not use decorative grid or plus patterns, including `bg-grid-pattern`. Use plain brand backgrounds.
56. **Stop fading everything in.** Page content shows immediately. Popups and notices may keep entrance motion.
57. **Number only real steps.** Number a sequence only when the person is actually moving through ordered steps.
58. **One strong visual anchor.** Content and landing pages get one dominant real photo of the product, farm, or stall without hiding essential details. Storefront heroes use the seller image when set. Lighten a heavy default overlay. Reserve image space.
59. **Keep the earth-tone palette.** Keep cream, sand, green, yellow, and mobile terracotta. Preserve seller themes. Do not default new designs to beige, serif, and terracotta.
60. **Keep filters in the URL.** Keep browsing filters, search and sort in web query params or Expo Router params, including marketplace filters, storefront categories and mobile order filters. Use replace-state so analytics does not log extra page views. Never put private searches in URLs. Do not change canonical URLs.
61. **No separator characters.** Replace inline dots, bullets, or pipes with spacing or aligned columns.
62. **Don't squeeze text.** Give labels and descriptions room and stack or use a compact control on narrow screens. Keep tap targets.
63. **Put controls next to what they change.** Place the action beside the status or field it updates, not in a general quick-actions box.
64. **Skip the greeting.** Open screens with a compact, literal task or status heading instead of a greeting. Sprout opens with a compact, literal line and still says what it can do.
65. **Group related things.** Keep labels close to fields. Tight spacing within a group and larger gaps between groups. Use spacing, not nested cards.
66. **Consistent fonts and icons.** Keep Poppins plus Heroicons on web and Ionicons on mobile. Fix stray system fonts and mismatched icons. Seller-chosen storefront fonts stay.
67. **Logos for recognizable brands.** Use logo-only controls only on secondary links such as social, with accessible names. Keep text on sign-in and payment choices.

**Why:** the user asked for these to guide all future changes. Owner rulings: remove `bg-grid-pattern` across the site; keep the earth-tone palette and do not default new designs to beige.
**How to apply:** check every UI change. Dates and prices go through the shared formatters in `packages/domain/src/format.ts`. On auth and payment screens, change only error sentences and visual layout.
