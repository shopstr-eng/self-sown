# Operations runbook

How Self-sown runs, where things live, and what is risky to change. For deep dives by area, see `docs/architecture/`.

## What the app does

Self-sown (https://self-sown.com) is a marketplace for local food and artisan goods.

- Listings, profiles and orders are Nostr events (a public, decentralized network). Postgres keeps a copy so pages render fast server-side and stay readable by search engines and AI agents.
- **Sellers** get storefronts, can use their own custom domain, and can send email campaigns. Shipping labels and some other features require the Pro membership.
- **Buyers** check out as guests or with Nostr keys.
- **Payments:** Bitcoin (Lightning, Cashu), card via Stripe Connect (Square as an alternative per-seller processor), and manual fiat.
- **AI agents** browse and buy through the MCP server (`mcp/`, `pages/api/mcp`) and the UCP checkout API (`pages/api/ucp`).
- **Mobile app** (`apps/mobile`, iOS + Android) is a seller app that includes in-person Tap to Pay.

## Stack

- **Web:** Next.js 16, React 19, TypeScript, HeroUI, Tailwind. Server logic lives in Next.js API routes (`pages/api/`).
- **Runtime:** Node 22 (`.nvmrc`), pnpm 10, Turbo monorepo (`turbo.json`, `pnpm-workspace.yaml`).
- **Packages:** `packages/domain` (shared business rules, web + mobile), `packages/nostr`, `packages/api-client`, `packages/cli`.
- **Mobile:** Expo / React Native in `apps/mobile`, built and released with EAS (`apps/mobile/eas.json`).
- **AI:** third-party models through an OpenAI-compatible endpoint, launched on OpenRouter (`LLM_BASE_URL`, `LLM_API_KEY` or `OPENROUTER_API_KEY`, `LLM_MODEL`). They power the content safety check, the seller assistant and the regulations Q&A.

## Running it

The workflows are defined in `.replit`:

| Workflow           | Command                                  | Notes                                                                                                                                                                                          |
| ------------------ | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js Dev Server | `pnpm run dev` → `scripts/dev-server.sh` | **Not hot reload.** Runs a full production build (~5 min) and serves `.next/standalone` on port 5000. Keeps serving the last good build while a new one runs. Restart after every code change. |
| typecheck          | `tsc --noEmit`                           | Validation check.                                                                                                                                                                              |
| test-ucp-geo       | Jest subset                              | Validation check.                                                                                                                                                                              |
| Staging Cashu Mint | `scripts/staging-cashu-mint.sh`          | Local test mint for Bitcoin payment testing.                                                                                                                                                   |

- **Tests:** Jest (`__tests__/`, `jest.config.cjs`). Real-database suites are switched on by environment flags: `pnpm test:db`, `pnpm test:integration`. See `TESTING.md`.
- **CI:** GitHub Actions in `.github/workflows/` (tests, lint/prettier, security, Android/iOS release).
- **Never run a bare `pnpm run build`** in the workspace; it can run out of memory. Use the Dev Server workflow log instead.

## Configuration and scripts

- **`.replit`:** workflows, the publish build/run commands, and env vars that aren't secret (production sets `TRUST_PROXY_HEADERS=true`, which per-client rate limits depend on).
- **`next.config.mjs`:** Next.js build config.
- **`proxy.ts`:** the request router. Handles custom seller domains, legacy milk.market redirects, agent content negotiation (markdown/JSON views), `/.well-known` files and self-host page hiding.
- **`instrumentation.ts`:** starts the in-process email-flow scheduler and mobile push dispatcher.
- **`scripts/`:**
  - `dev-server.sh`: workspace server (build + standalone).
  - `deploy-build.sh` / `start-deploy.sh`: publish build and production start.
  - `post-merge.sh`: runs `pnpm install` after task merges.
  - `run-staged-checks.mjs`: pre-commit checks (theme colors, globals.css).
  - One-off maintenance: backfills, `reconcile-affiliate-balances.ts`, `recover-mint-quote.ts`, Apple Pay domain sweeps.
  - `e2e-*.mjs`: end-to-end payment and escrow checks against staging.
- **Self-host config:** `utils/self-host/` plus `self-sown.config.example.json` (env vars win over the file). See `docs/architecture/self-host.md`.

## Secrets and environment variables

All secrets live in Replit Secrets; nothing secret is committed. Main groups:

- **Database:** `DATABASE_URL` (the app reads this). `NEON_DATABASE_URL` is used only by some e2e scripts.
- **Payments:**
  - `STRIPE_SECRET_KEY`, `STRIPE_TEST_SECRET_KEY`, `STRIPE_CLIENT_ID`
  - Four Stripe webhook secrets (`STRIPE_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_CONNECT_SECRET`, `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET`, `STRIPE_SUBSCRIPTION_CONNECT_WEBHOOK_SECRET`)
  - `SQUARE_*`, `SHIPPO_OAUTH_*`
- **Auth and encryption:**
  - `AUTH_ENCRYPTION_KEY`, `PASSWORD_STORAGE_KEY`, `MOBILE_PUSH_TOKEN_ENCRYPTION_KEY`: losing or rotating these makes stored user credentials and push tokens unreadable.
  - `SESSION_SECRET`, `ENCRYPTION_NSEC`, `SELF_SOWN_NSEC`
  - Google/Apple sign-in keys, `ADMIN_PUBKEYS`
- **Mobile and app stores:** `APNS_*`, `FIREBASE_FCM_SERVICE_ACCOUNT_KEY`, `APP_STORE_CONNECT_*`, `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY`, `GOOGLE_SERVICES_JSON`, `EXPO_ACCESS_TOKEN`. RevenueCat is a Replit integration.
- **Cron and email:** `FLOW_PROCESSOR_SECRET`, `MOBILE_PUSH_PROCESSOR_SECRET`, `AFFILIATE_UNSUBSCRIBE_SECRET`. SendGrid comes through a Replit integration.
- **AI:** `LLM_API_KEY` or `OPENROUTER_API_KEY`, optional `LLM_BASE_URL` and `LLM_MODEL` plus per-feature `LLM_MODEL_*` overrides. Voyage embeddings stay on `VOYAGE_API_KEY`. `/api/health` reports whether the LLM key is configured.
- **Other:** `WEB_BOT_AUTH_ED25519_PRIVATE_KEY` (signed bot identity), `LISTING_PASSWORD` (anti-bot friction, intentionally not a secret control), `YOUTUBE_*`, `GH_PUSH_TOKEN`, `NPM_TOKEN`.

PEM keys pasted into Secrets can arrive with their newlines collapsed; the code normalizes them.

## Data stores

- **Postgres (Neon)** is the main store. **The schema is created at runtime** by `initializeTables()` in `utils/db/db-service.ts` (about 80 tables, serialized with an advisory lock). `db/schema.sql` is NOT what production uses.
- **Nostr relays + Blossom media servers** are the source of truth for listings, profiles and images. Postgres caches them.
- **Postgres-only data (no other copy):** orders and order status, inventory, Pro memberships, custom domains, email flows/contacts/suppressions, shipping OAuth connections, affiliate balances, Cashu escrow, x402 quotes, rate-limit counters and content-safety decisions.
- **Querying production:** use read-only queries only.

## Publishing (deploy)

- **Target:** Replit Autoscale.
- **Build:** `SELF_SOWN_PUBLISH_BUILD=1 pnpm run build:deploy` → `scripts/deploy-build.sh`. It bundles a checksum-verified Node 22 that must match `.nvmrc`, then **deletes node_modules, .git and tests**. It refuses to run without that flag; never run it by hand.
- **Run:** `scripts/start-deploy.sh` finds the Node 22 binary and serves `.next/standalone/server.js` on port 5000 (external 80).
- **Ports:** the production server listens on `$PORT`, falling back to 5000. `.replit` maps 5000 → 80, and the platform resets `[[ports]]` to that single mapping, so keep `start-deploy.sh` defaulting to 5000.
- **Domains:**
  - self-sown.com is canonical, plus www.
  - milk.market is the legacy domain and redirects with a 301.
  - Seller custom domains go through `proxy.ts`.
- Each publish adds an empty "Published your App" commit on `main`. Check `git status`/`git log` before committing after a publish.
- **Mobile:** EAS builds. iOS is submitted with `scripts/submit-ios.mjs`, which verifies the Tap to Pay entitlement in the signed app.

## Risky to change

1. **Money paths:** `pages/api/stripe/*` (webhooks, Connect, payment intents), `utils/cashu`, `pages/api/x402`, platform-fee math, membership time stacking. Mistakes double-charge, drop payments or give away paid time.
2. **`utils/db/db-service.ts`:** one large file with every table definition and query. Schema changes run on every production start. Always release a pooled connection before slow work (for example the content check); holding it exhausted the production pool in Dec 2026 and stalled the whole site.
3. **`proxy.ts`:** a single mistake can break every custom domain, the milk.market redirects or agent/crawler access at once.
4. **Content safety check** (`utils/server/content-moderation.ts`): changing the policy text or version re-checks every item, so list pages run slower for a few minutes after publishing.
5. **Auth and credential encryption** (`utils/auth`, session revocation): changes can lock users out or orphan stored credentials.
6. **Publish setup:** the `.replit` deployment section, `deploy-build.sh`, `start-deploy.sh`, `.nvmrc`. The Node version is pinned in three places that must match.
7. **Mobile release config** (`apps/mobile/app.config.ts`, the Kotlin version pin, Tap to Pay entitlements): drift breaks store builds or App Review.
8. **Shared packages** (`packages/domain`): both web and mobile use them. Mobile only sees changes after `pnpm install`.

## Common operations

- **Site slow or erroring live:** check deployment logs for `timeout exceeded when trying to connect` (pool exhaustion) or `DB_LOOKUP_OUTAGE`.
- **After a task merge:** `scripts/post-merge.sh` runs automatically. If it fails, run `pnpm install` and restart the Dev Server workflow.
- **Verify a change:**
  1. Restart the Next.js Dev Server workflow.
  2. Wait for `.next/standalone/.next/BUILD_ID` to update.
  3. Check `localhost:5000/api/health`.
