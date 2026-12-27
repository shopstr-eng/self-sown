---
name: UI unslop rules Part 3
description: Rules 32-41 (@gkurttech) the user wants followed on all future UI work.
---

Source: https://x.com/gkurttech/status/2137095387035128179. Also recorded in replit.md. Apply with judgment, alongside rules 1–31.

32. **Don't draw your photos.** Replace illustrated, gradient, or drawn placeholder images for real things (listings, stalls, products) with real photos. Keep a neutral placeholder only when no photo exists.
33. **Never use the sparkles icon.** No sparkle/✨ icons on AI or "magic" actions (assistant, generate, improve, summarize). Use a plain monochrome icon from @heroicons/react, or a text label alone.
34. **Write dates and numbers one way.** One date format (e.g., Jan 4, 2027) and one currency format (e.g., $1,250.00) within a view; no mixing 01/05/27, 2027-01-06, 7th of January, weekday-only, 980 USD, $1.4k, or 2310$.
35. **Use color only for meaning.** Keep icons, labels, and buttons neutral; reserve color for states that need attention or intentional brand accents. No rainbow icon tiles or randomly tinted tags.
36. **Highlight rows on hover.** Clickable list rows show a full-row hover background and pressed state.
37. **One primary button.** One filled primary action per view or action group; secondary actions (Download, Duplicate, Edit) are neutral/gray.
38. **Delete AI words.** Remove filler like "Seamlessly", "Unlock effortless", "Supercharge your", "Elevate your", "cutting-edge" from UI copy. Never change SEO/AEO copy.
39. **Use fewer borders.** Drop nested boxes (card inside card, bordered box around every field or value); use one container with plain rows and light dividers.
40. **Keep every page the same width.** Sibling tabs/pages in one section share one content width and the same left/right edges.
41. **Align everything exactly.** In forms, labels, inputs, and the submit button share one left edge.

**Why:** the user asked for these to guide all future changes. SEO/AEO copy and marketing pages are never edited for them.
**How to apply:** check every UI change. Dates and prices go through the shared web date and price formatters, not ad-hoc toLocale calls.

**Current scoped exception:** Keep the mobile Assistant tab's `sparkles` / `sparkles-outline` icon for now because it identifies that AI feature.

**Why:** the user explicitly chose to retain this specific icon despite the general no-sparkles rule.
**How to apply:** preserve this tab icon unless the user asks to change it; do not extend the exception to other screens.
