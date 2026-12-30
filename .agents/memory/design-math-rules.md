---
name: Design math rules
description: Ten layout and drawing rules the user wants followed on all future UI work.
---

The full wording lives in replit.md under "Design math (from @jaimintf)", alongside the UI design principles. Check every UI change against all of them:

1. Lists and menus: one column each for icons, labels, counts.
2. Charts: no interpolation overshoot.
3. Nested corners: inner radius = outer radius - padding.
4. Panels over maps or media: the whole subject stays visible.
5. Product grids: reserve three title lines so prices align.
6. Timelines across midnight: one span stays in one row.
7. Segmented rings: trim half the stroke width off each arc end.
8. Portraits: same eye height and scale.
9. QR codes: at least 4 modules of quiet zone.
10. Spinning objects: rotate around the center of the base.

**Why:** the user asked for these to be applied to all future work, not only the one polish pass.
**How to apply:** react-native-qrcode-svg draws quietZone inside `size` and in size units, so size it as 4 \* size / moduleCount or more; the web `qrcode` library's margin is already in modules (default 4).

Storefront gotcha: an unlayered `.sf-layout` rule sets `min-height: 0` on flex and grid children and beats Tailwind min-h utilities, so a reserved height there needs the important suffix.
