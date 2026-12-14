---
name: Public-content moderation decision store
description: Why every AI safety decision is persisted, and the rules for reads vs publishing; read before touching content-moderation or public list reads.
---

Every public read (marketplace, storefront, profiles, communities) runs its rows through the AI content check. With only a 60s in-memory cache, each visit re-ran the model and re-downloaded every image (3–28s for 34 products in Dec 2026). Decisions are now stored in Postgres, keyed by a digest of the exact payload plus a policy-text version.

Rules:
- Reads serve the stored answer immediately (allowed OR withheld) and re-check in the background once due (allowed 24h, rejected 1h, transient failure 10m).
- Publishing/uploads (`retryWithheld`) re-assess a stored "no" right away so a past transient failure never blocks a seller.
- A transient failure (exception, missing provider) never overturns a stored allowed/rejected decision; it only postpones the re-check.
- List reads wait at most ~4s for never-seen items; late items are withheld this time and saved for the next request.
- Saturation queues assessments; it must never silently withhold (old behavior hid products under concurrent load).
- Server product pages are already checked; clients must not re-check them via /api/content/assess (it only delayed paint and burned the 60/min budget).

**Why:** speed (≈1000x on warm reads) and AI cost per page view, without loosening fail-closed safety.
**How to apply:** new public read paths must go through filterAllowedPublicEvents (one batched store lookup); jest mocks of the content-moderation module that load db-service need `setModerationDecisionStore: jest.fn()`.
