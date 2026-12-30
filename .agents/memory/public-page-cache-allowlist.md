---
name: Public page cache allowlist
description: Which pages may drop Next's default no-store, and why it's an allowlist set in _app getInitialProps.
---

\_app has getInitialProps, so every page gets Next's `private, no-store` by default. Public info pages opt out via an allowlist of route patterns in \_app (`public, max-age=0, s-maxage=300` + `Vary: Accept, User-Agent`), skipped on custom-domain and self-host renders. Setting the header on ctx.res before render works; Next does not overwrite it.

**Why:** proxy.ts serves Markdown/HTML on the same URL by Accept/User-Agent, and custom domains render different HTML, so caching must vary and be opt-in.
**How to apply:** add a route only if its SSR reads no cookies/auth/per-user data. Keep browser max-age=0 so a deploy never serves HTML pointing at removed chunks.
