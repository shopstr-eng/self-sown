---
name: Public-content moderation decision store
description: Why every AI safety decision is persisted, and the rules for reads vs publishing; read before touching content-moderation or public list reads.
---

Every public read (marketplace, storefront, profiles, communities) runs its rows through the AI content check. With only a 60s in-memory cache, each visit re-ran the model and re-downloaded every image (3–28s for 34 products in Dec 2026). Decisions are now stored in Postgres, keyed by a digest of the exact payload plus a policy-text version.

Rules:

- Reads serve the stored answer immediately (allowed OR withheld) and re-check in the background once due (allowed 24h, rejected 1h, transient failure 10m).
- Publishing/uploads (`retryWithheld`) re-assess a stored "no" right away so a past transient failure never blocks a seller.
- A transient failure (exception, missing provider) never overturns a stored allowed/rejected decision; it only postpones the re-check. With no earlier answer it IS stored as a short (3 min) withheld + remembered in memory: not storing it made every page view re-download broken media and hit the 4s list deadline (Dec 2026 slowness).
- Bulk lists (all products, all profiles, whole-kind lists) use the ~4s deadline; waiting made the all-profiles list take 24s–2min. Targeted reads (one seller's profile/30019/products, ≤10 pubkeys) wait for the answer: a withheld kind 0/30019 breaks a whole storefront/custom domain (Dec 2026 incident: naughtygoat.co).
- False-positive withholds found on real data (Dec 2026): Blossom media redirects (safeFetch needs followRedirects), footer social links + social_posts sections matched as "embedded video", banners >5MB, GIF/AVIF avatars. Before tightening extraction rules, run publicMediaUrls + a fetch over every prod profile/product.
- Never hold a pooled DB connection across filterAllowedPublicEvents: release it right after the query. Holding it while AI checks ran exhausted the prod Neon pool (Dec 2026: "timeout exceeded when trying to connect" everywhere, slow products + custom domains).
- Readers that wait (targeted reads, publishing) are urgent and jump the assessment queue; bulk-list work is queued behind them.
- A POLICY_VERSION bump re-checks everything: expect ~3 min of 4s list loads after publish while the backlog drains (4 parallel).
- Changing extraction rules: bump the `:N` suffix on POLICY_VERSION so stale stored answers are re-assessed.
- Saturation queues assessments; it must never silently withhold (old behavior hid products under concurrent load).
- Server product pages are already checked; clients must not re-check them via /api/content/assess (it only delayed paint and burned the 60/min budget).

**Why:** speed (≈1000x on warm reads) and AI cost per page view, without loosening fail-closed safety.
**How to apply:** new public read paths must go through filterAllowedPublicEvents (one batched store lookup); jest mocks of the content-moderation module that load db-service need `setModerationDecisionStore: jest.fn()`.
