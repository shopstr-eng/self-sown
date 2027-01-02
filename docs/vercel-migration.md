# Vercel migration

Production stays on Replit until the owner approves a cutover. This document lists names only. Never paste secret values into the repo, tickets, or chat.

## What stays the same on Replit

With the current Replit environment, no new variable is required. Direct credentials are preferred when present; the Replit connectors remain the fallback. In-process schedulers stay on unless `ENABLE_IN_PROCESS_SCHEDULERS` is turned off or `VERCEL` is set. Custom domains keep the current Replit CNAME, IP, and TXT defaults until `CUSTOM_DOMAIN_PROVIDER=vercel`.

## Vercel project settings

- Plan: Pro, Fluid compute.
- Node.js: 22.x, at least 22.22.0 (`package.json` `engines` and `.nvmrc`).
- Install: `pnpm install`.
- Build: `pnpm db:migrate && next build`. Do not use `scripts/deploy-build.sh` or `scripts/start-deploy.sh` on Vercel.
- `vercel.json` sets cron paths, Fluid compute, and function `maxDuration`.
- Set `ENABLE_IN_PROCESS_SCHEDULERS=false` on Vercel so isolates do not start timers. Cron calls the job routes with `GET` and `Authorization: Bearer CRON_SECRET`.
- Set `TRUST_PROXY_HEADERS=true` only if a non-Vercel proxy is in front. On Vercel, client IP comes from `x-vercel-forwarded-for` or `x-real-ip`.
- Pool size defaults to 2 on Vercel. Override with `PG_POOL_MAX` if needed.
- Schema setup runs in `pnpm db:migrate` (`initializeTables()`) only when `VERCEL_ENV=production`. The migrate process takes the schema advisory lock once, on the same client that runs DDL and writes `schema_bootstrap.version`. Lock waits are bounded (`lock_timeout` 30s, `statement_timeout` 600s). Preview and development builds skip DDL because those environments currently share the production Neon database. Cold Vercel isolates, including preview, skip request-path DDL. Override with `SS_RUNTIME_SCHEMA_INIT=1` only for emergency recovery.

## Environment variables

Carry these over unchanged. Rotating them makes stored credentials, push tokens, signed links, or agent keys unreadable:

- `AUTH_ENCRYPTION_KEY`
- `PASSWORD_STORAGE_KEY`
- `MOBILE_PUSH_TOKEN_ENCRYPTION_KEY`
- `SESSION_SECRET`
- `ENCRYPTION_NSEC`
- `SELF_SOWN_NSEC`
- `MCP_ENCRYPTION_KEY`
- `EMAIL_FLOW_CLICK_SECRET`
- `FLOW_PROCESSOR_SECRET` (also signs flow links when `EMAIL_FLOW_CLICK_SECRET` is unset)
- `AFFILIATE_UNSUBSCRIBE_SECRET`
- `WEB_BOT_AUTH_ED25519_PRIVATE_KEY`

Database and public URL:

- `DATABASE_URL` — on Vercel this comes from the Neon integration in the Vercel Marketplace. Do not keep pointing production at the Replit-managed database after the host move; that database is not reachable off Replit.
- `NEXT_PUBLIC_BASE_URL` (`https://self-sown.com` after cutover; preview can use the deployment URL)
- `NEXT_PUBLIC_SELF_SOWN_PK`
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`

Payments and shipping:

- `STRIPE_SECRET_KEY`, `STRIPE_TEST_SECRET_KEY`, `STRIPE_CLIENT_ID`
- `STRIPE_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_CONNECT_SECRET`, `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET`, `STRIPE_SUBSCRIPTION_CONNECT_WEBHOOK_SECRET`
- `SQUARE_ACCESS_TOKEN`, `SQUARE_OAUTH_CLIENT_ID`, `SQUARE_OAUTH_CLIENT_SECRET`, `SQUARE_ENVIRONMENT`, `SQUARE_API_VERSION`
- `SHIPPO_OAUTH_CLIENT_ID`, `SHIPPO_OAUTH_CLIENT_SECRET`

Email, SMS, and AI. Set the direct credentials on Vercel. Replit connector variables are not available there:

- `SENDGRID_API_KEY`, `SENDGRID_FROM_EMAIL`, `SENDGRID_EVENT_WEBHOOK_PUBLIC_KEY`
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` or `TWILIO_API_KEY` + `TWILIO_API_KEY_SECRET`, `TWILIO_FROM`, `TWILIO_WEBHOOK_URL`
- `LLM_API_KEY` or `OPENROUTER_API_KEY`
- `LLM_BASE_URL` (defaults to `https://openrouter.ai/api/v1`)
- `LLM_MODEL` (defaults to `x-ai/grok-4.7`), plus optional `LLM_MODEL_ASSISTANT`, `LLM_MODEL_REGULATIONS`, `LLM_MODEL_MODERATION`, `LLM_MODEL_STOREFRONT`, `LLM_MODEL_GEO`
- `REVENUECAT_SECRET_KEY`

Mobile and stores:

- `APNS_*`, `FIREBASE_FCM_SERVICE_ACCOUNT_KEY`, `EXPO_ACCESS_TOKEN`
- `MOBILE_SELLER_PUSH_ENABLED`, `MOBILE_PUSH_DEPLOYMENT`, `MOBILE_PUSH_PROCESSOR_SECRET`
- `APP_STORE_CONNECT_*`, `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY`, `GOOGLE_SERVICES_JSON`

Jobs and domains:

- `CRON_SECRET`
- `AFFILIATE_PAYOUT_CRON_SECRET`
- `CUSTOM_DOMAIN_PROVIDER` (`replit` until cutover, then `vercel`)
- `CUSTOM_DOMAIN_CNAME_TARGET`, `CUSTOM_DOMAIN_APEX_IPS`, `CUSTOM_DOMAIN_VERIFY_TXT`
- `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` (automatic seller domains)
- `PLATFORM_HOSTS` (comma-separated extra platform hosts)
- `ADMIN_PUBKEYS`, `DOMAINS_ADMIN_EMAIL`

Other names already used in production, including `YOUTUBE_*`, `INDEXNOW_KEY`, `VOYAGE_API_KEY`, `LISTING_PASSWORD`, and OAuth client ids, should be copied as well. `REPLIT_CONNECTORS_HOSTNAME`, `REPL_IDENTITY`, and `WEB_REPL_RENEWAL` are Replit-only.

## Schedules

Vercel Cron sends GET. Each route also still accepts the existing POST secret used on Replit.

| Job                | Cadence                | Path                                                |
| ------------------ | ---------------------- | --------------------------------------------------- |
| Calendar reminders | every minute           | `/api/calendar`                                     |
| Escrow payouts     | every minute           | `/api/cashu/escrow/process`                         |
| Mobile push        | every minute           | `/api/mobile/notifications/process`                 |
| Email flows        | every 2 minutes        | `/api/email/flows/process`                          |
| Scheduled blog     | every 2 minutes        | `/api/storefront/blog/process-scheduled`            |
| Abandoned cart     | every 30 minutes       | `/api/email/flows/cron-abandoned-cart`              |
| Suppression sync   | hourly                 | `/api/email/cron-sync-suppressions`                 |
| Pro lifecycle      | every 6 hours          | `/api/pro/cron-lifecycle`                           |
| Winback            | daily                  | `/api/email/flows/cron-winback`                     |
| Affiliate weekly   | Monday 14:00 UTC       | `/api/affiliates/process-payouts?schedule=weekly`   |
| Affiliate biweekly | 1st and 15th 14:00 UTC | `/api/affiliates/process-payouts?schedule=biweekly` |
| Affiliate monthly  | 1st 14:00 UTC          | `/api/affiliates/process-payouts?schedule=monthly`  |
| Custom domain poll | every 5 minutes        | `/api/storefront/cron-custom-domains`               |

Escrow, email flow processing, and mobile push take a Postgres lease so two instances cannot run the same job at once.

## Request bodies over 4.5 MB

Vercel Functions reject request bodies larger than 4.5 MB. These routes currently allow more:

- `/api/content/upload` — 5 MB (`CONTENT_UPLOAD_MAX_BYTES`)
- `/api/encryption/encrypt-file` and `decrypt-file` — 25 MB. Next.js requires that Pages Router `config` export to stay a static value, so the limit is not read from the environment.
- `/api/process-pdf-annotations` — 10 MB (`PDF_ANNOTATIONS_MAX_BYTES`)

Do not raise the Vercel limit from this repo. After cutover, uploads above 4.5 MB need a direct-to-storage path. Until then, keep those flows on Replit or lower the app limits to 4.5 MB.

## Database move

Production Postgres today is Replit-managed Neon. It will not stay reachable after the app leaves Replit. Create a new Neon database through the Vercel Marketplace and let that integration inject `DATABASE_URL`. Copy the data with `scripts/migrate-replit-db-to-neon.ts`. The script is a dry run by default and refuses `--apply` when `CI` is set.

Write freeze and copy:

1. On Replit, set `ENABLE_IN_PROCESS_SCHEDULERS=false` and restart so calendar, email, escrow, and push jobs stop.
2. Set `MAINTENANCE_MODE=true` (all traffic except `/api/health` returns 503) or `APP_READ_ONLY=true` (writes return 503, reads still work).
3. Take the final dump from the Replit database and restore it into the empty Marketplace Neon database:

```sh
pnpm tsx scripts/migrate-replit-db-to-neon.ts
SOURCE_DATABASE_URL=... TARGET_DATABASE_URL=... \
  pnpm tsx scripts/migrate-replit-db-to-neon.ts --apply
```

The apply path runs `pg_dump --format=custom` and `pg_restore --no-owner`. Connection strings stay in the environment and are not printed.

4. Verify: the script prints a row count for every public table, then resets each sequence to `MAX(id)` of the column that owns it.
5. The same apply path runs schema setup once against the new database (`initializeTables()`), which is safe if the restored schema is already current.
6. Keep these keys identical on Replit and Vercel, or stored credentials and tokens become unreadable: `AUTH_ENCRYPTION_KEY`, `PASSWORD_STORAGE_KEY`, `MOBILE_PUSH_TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, `ENCRYPTION_NSEC`, `SELF_SOWN_NSEC`, `MCP_ENCRYPTION_KEY`.
7. Point the Vercel project at the new `DATABASE_URL`, confirm `/api/health`, then continue with DNS cutover.
8. Clear `MAINTENANCE_MODE` / `APP_READ_ONLY` on the host that should accept writes.

## Domain and DNS cutover

Do this only after the owner approves cutover.

1. Add `self-sown.com` and `www.self-sown.com` to the Vercel project. Leave DNS on Replit until the Vercel deployment is verified.
2. Point `self-sown.com` at the A or ALIAS records Vercel shows, and `www` at the CNAME Vercel shows.
3. Keep `milk.market` attached. The app still 301s page traffic to `self-sown.com` and continues to serve `/api/` and `/.well-known/` on the legacy host.
4. Set `NEXT_PUBLIC_BASE_URL=https://self-sown.com`.
5. Re-verify Apple Pay for `self-sown.com`, `www.self-sown.com`, and `milk.market` in Stripe and Square after the hostnames terminate on Vercel. Square still serves `/.well-known/apple-developer-merchantid-domain-association`.
6. Seller custom domains: set `CUSTOM_DOMAIN_PROVIDER=vercel`, then run `pnpm tsx scripts/migrate-custom-domains-to-vercel.ts` (dry run). Re-run with `--apply` only after the dry run looks right. Sellers then add the records Vercel returns. The poll job and Check DNS update status. SSL is issued by Vercel after verification.
7. Mobile universal links stay on `applinks:self-sown.com`. The production app already calls `https://self-sown.com`, so the API base URL does not change at cutover. Confirm `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` on the Vercel deployment before switching DNS.

## Automatic seller domains

Until `CUSTOM_DOMAIN_PROVIDER=vercel`, saving a domain still uses the Replit instructions and admin attach step. After the flag is on, saving a domain adds it to the Vercel project, shows the returned DNS records, and polls verification. Removing a domain removes it from the project. If the domain is already on another Vercel account, the seller is told to add the TXT challenge and check again. Adds are capped at 100 per hour and verifies at 50 per hour; extra work stays pending for the poll job.

## Preview deploys

`.github/workflows/vercel-preview.yml` runs on `pull_request` with a read-only token and deploys with the official Vercel CLI (`vercel pull`, `vercel build`, `vercel deploy --prebuilt`). It skips when `VERCEL_TOKEN`, `VERCEL_ORG_ID`, or `VERCEL_PROJECT_ID` is missing. Creating the Vercel project and adding those GitHub secrets is an owner step. The Vercel GitHub integration is optional for these preview deploys.

## Rollback

Do these in order:

1. Set `MAINTENANCE_MODE=true` on Vercel so it stops taking writes.
2. Point `self-sown.com`, `www`, and `milk.market` DNS back at the Replit deployment.
3. On Replit, clear `MAINTENANCE_MODE` and `APP_READ_ONLY`, then set `ENABLE_IN_PROCESS_SCHEDULERS` back on and restart.
4. Leave the Marketplace Neon database unused. Do not rotate the carry-over encryption keys.
5. Set `CUSTOM_DOMAIN_PROVIDER` back off Vercel if seller domains were switched.
6. Re-verify Apple Pay on the host that is serving checkout again.
7. Mobile apps keep calling `https://self-sown.com`; no store rebuild is required if that hostname is restored to Replit.

If writes landed on the new database after cutover, copy those rows back before reopening Replit writes. The dry-run script does not do that automatically.

## Owner steps before a preview deploy

1. Create the Vercel team and project. Do not attach production domains yet.
2. Set the environment variables above by name.
3. Add GitHub secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` if preview deploys from Actions are wanted.
4. Confirm Node 22.x and Fluid compute on the project.
