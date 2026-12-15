---
name: Sitemap listing eligibility
description: Which listings the sitemap may advertise — must mirror listing-page moderation and the owner's food-only rule.
---
The sitemap may only emit listing URLs that the listing page will actually serve, so it runs listings through the same content-moderation check the page uses (fail closed: if the check errors, emit no listing URLs). It also drops listings tagged as software/digital/services (owner decision, 2026-12-15: sitemap advertises local food + artisan goods only; such listings stay in the marketplace).

**Why:** an SEO audit found 18/60 sitemap listing URLs returned 404 because moderation hid them.
**How to apply:** any new listing-page visibility rule must be mirrored in the sitemap; extend the off-topic tag set rather than adding ad-hoc filters.
