---
name: UI unslop rules Part 2
description: Ten UI cleanup rules (@gkurttech) the user wants followed on all future UI work.
---

Also recorded in replit.md beside the Part 1 UI Design Principles and the design math rules.

1. **No glows or gradients.** Replace decorative gradients and blurred glowing shadows on cards, badges and price blocks with solid fills and crisp contrast. Gradients that keep text readable over photos are fine.
2. **Emoji are not icons.** Use monochrome SVG icons from @heroicons/react for navigation, lists, buttons and other UI. Emoji a seller typed as their own content stays.
3. **No fake live dots.** No decorative or pulsing status dots. Live indicators are only for things active right now.
4. **No eyebrow labels.** No generic all-caps pill labels above hero or section headings unless they give real context or navigation.
5. **Fix your scrollbar.** Inner scroll areas use the thin, trackless scrollbar from styles/globals.css; keep scrolling accessible.
6. **Buttons name the action.** No bare Submit, OK or Confirm. Use verb + object, such as Create stall, Send invite, Save changes.
7. **Use fewer font sizes.** About 3 sizes per component or view, from the standard type scale. No arbitrary text-[10px] or text-[11px].
8. **Avoid unusual characters.** No decorative symbols or stray glyphs (¶, §, ornamental bullets, text arrows) in headings, FAQs or copy.
9. **Don't invent numbers.** No fabricated or inflated stats. Show real live data or remove the stat block.
10. **Reuse components.** Same interaction, same control. On/off settings use the toggle (HeroUI Switch, or a checkbox with the ss-toggle class). Checkboxes are for consent and picking several items.

**Why:** the user asked for these to guide all future changes, applied with judgment.
**How to apply:** check every UI change. Keep photo-legibility gradients, seller-authored emoji and brand styling.
