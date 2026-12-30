---
name: Sitemap listing eligibility
description: Which listings the sitemap may advertise — must mirror listing-page moderation and the owner's food-only rule.
---

The sitemap may only emit listing URLs that the listing page will actually serve, so it runs listings through the same content-moderation check the page uses (fail closed: if the check errors, emit no listing URLs). It also drops listings tagged as software/digital/services or pet-gifts (owner decision, 2026-12-15: sitemap advertises local food + artisan goods only; such listings stay in the marketplace).

**Why:** an SEO audit found 18/60 sitemap listing URLs returned 404 because moderation hid them.
**How to apply:** any new listing-page visibility rule must be mirrored in the sitemap; extend the off-topic tag set rather than adding ad-hoc filters.

**Numeric tag values (2026-12-15):** some older clients published listing tags with numbers (e.g. `["shipping","Added Cost/Pickup",3,"USD"]`). Moderation used to withhold any non-string tag value instantly and silently (no stored decision, fast 404), hiding real food listings. Finite numbers are now accepted; other non-strings still withhold. A listing that 404s in ~20ms with no stored decision row points at this pre-check, not the AI model.

**/marketplace/<slug> resolution:** sitemap emits the registered shop slug, so the marketplace page must resolve shop slug first (profile-name slug is only a fallback) or sellers whose display name differs 404.

**RSS + noindex parity:** /rss.xml applies the same moderation + off-topic filter, and off-topic listing pages send `X-Robots-Tag: noindex, follow` (still live). Keep all three in step.
