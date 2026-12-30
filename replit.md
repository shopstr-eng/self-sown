# Overview

Self-sown is a permissionless Nostr-based marketplace for local food and artisan goods. Payments: Bitcoin (Lightning, Cashu), Stripe, manual fiat. Implements 15+ NIPs, with PostgreSQL caching for SSR + analytics. Sellers run customizable storefronts; buyers can check out as guests or with Nostr keys; AI agents participate via the MCP API.

# User Preferences

Preferred communication style: Simple, everyday language.

# UI Design Principles

Apply these rules to all new and updated web and mobile screens. Check the affected views against them before finishing any UI change.

1. **No accent stripes.** Do not use colored left borders or accent stripes on cards, list items, or rounded elements. Plain row dividers are fine.
2. **Keep only essential guidance.** Omit intro sentences under page or dialog titles, helper lines that repeat field labels, and explanatory notes under buttons.
3. **Never nest modals.** Keep at most one modal layer open. Use inline steps, autocomplete dropdowns, in-place confirmations, or separate pages.
4. **Write literal copy.** Name the content or action in headings, labels, and buttons. Avoid clever or promotional phrasing.
5. **Cut clutter.** Remove greeting and welcome subtitles, non-actionable stat cards, and redundant metadata in list rows.
6. **Reserve status badges for exceptions.** Use badges only for states that need attention, such as Delayed, Failed, or Pending action. Show normal states as plain text.
7. **Prevent layout shift.** Reserve space up front for images, asynchronous content, and dynamic elements so text and controls stay in place as content loads.
8. **Make the whole row clickable.** When a list row opens a detail view, give the full row hover and pressed states and a trailing chevron instead of a small “View” link. Keep nested controls independently operable.
9. **Follow established app conventions.** Use familiar layouts for common screens. For example, place the order total directly above the primary checkout action at the bottom.
10. **Match loading states to the view.** Use one skeleton per view that mirrors the actual layout, including avatar, text, and timestamp positions. Never show a mismatched skeleton or an empty state before loading finishes.
11. **Respect the existing brand.** Avoid overused AI design patterns, such as orange accents on a cream background, unless they are already part of the brand.

## Design math (from @jaimintf)

Source: https://x.com/jaimintf/status/2136486360114659450 ("everyone talks about taste. here's the math behind it."). Apply these together with the rules above.

12. **Line up the sidebar.** In nav, sidebars, menus and settings lists, give icons one column, labels one column, and counts or badges one trailing column.
13. **Remove false peaks.** Chart curves must stay between the measured values. Use monotone or linear interpolation, never a spline that overshoots.
14. **Keep the border even.** For nested rounded elements, inner radius = outer radius − padding (never below 0).
15. **Show the whole route.** When a panel covers part of a map, diagram or media, fit the whole subject (both ends) in the area still visible.
16. **Line up the prices.** In product grids, reserve three lines for each product name so prices and buttons sit on one row.
17. **Keep each night together.** On timelines that cross a day boundary, pick the row origin (for sleep, noon) so one continuous span stays in one row.
18. **Show each round.** On segmented rings with round caps, trim half the stroke width from both ends of every arc so the gaps stay visible.
19. **Line up the eyes.** Crop portraits in a row to the same eye height and face scale.
20. **Give QR codes space.** Keep a blank quiet zone of at least 4 modules on every side.
21. **Keep the bag centered.** For spinning objects, set the rotation origin to the center of the object's base so it turns in place.

## UI Unslop Rules (Part 2)

From "How to unslop your UI, Part 2" (@gkurttech). Apply with judgment, alongside the rules above: fix real AI-default slop and keep intentional brand styling and real data.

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

## UI Unslop Rules (Part 3)

From "How to unslop your UI, part 3" (@gkurttech). Apply with judgment, alongside rules 1–31.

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

## Onboarding Psychology Rules

From "The Hidden Psychology of High-Converting Onboarding" (@manu_zurcher): https://x.com/manu_zurcher/status/2136436724754780363. Apply to all onboarding and first-run screens, alongside rules 1–41.

42. **Lead to the first useful task.** Seller sign-up should reach stall setup and the first product, not a settings menu.
43. **Count decisions, not screens.** During onboarding, ask only what the first listing or stall needs; move the rest to settings.
44. **Put value before profile.** Stall and first product come before profile, payment preferences, and plan choices.
45. **Credit progress already made.** Show completed steps, including account creation, and name the next task.
46. **Ask in context and keep a way out.** Explain payment or permission requests where they matter, and always allow skipping.
47. **Protect unfinished work.** Onboarding drafts survive refreshes and payment round-trips.
48. **End on the result and the next step.** Finish onboarding on the seller's own stall or listing with one specific next action.

## UI Unslop Rules (Parts 4 and 5)

From "How to unslop your UI" Parts 4 and 5 (@gkurttech). Apply with judgment, alongside rules 1–48. Part 4’s matched corners are already rule 14. Visual, copy, and layout only. Never change SEO/AEO copy, auth logic, payment or escrow logic, or analytics events.

49. **Make it feel like one app.** Sibling screens share heading weight and capitalization, row alignment, button size and baseline, and label style. Dates and prices use the shared format from rule 34 on web and mobile.
50. **No toast for the obvious.** If the control already shows the result, skip the success toast. Keep the new-version toast.
51. **Say what went wrong.** Replace generic "Something went wrong" / "Failed to…" copy with the specific cause when the code knows it, and a control that names the next action.
52. **Line up your numbers.** Right-align amount columns with tabular figures so decimals align; never center them.
53. **No arrows on buttons.** Remove trailing arrows on buttons. Turn text links that end in "→" into clean underlined links. Keep row chevrons (rule 8) and external-link marks on text links.
54. **Use words customers know.** Replace internal and protocol jargon with everyday words on visible labels (nsec, npub, Nostr Wallet Connect). Keep the technical term as secondary text where needed. Do not change auth logic.
55. **No grid backgrounds.** Do not use decorative grid or plus patterns, including `bg-grid-pattern`. Use plain brand backgrounds.
56. **Stop fading everything in.** Page content shows immediately. Popups and notices may keep entrance motion.
57. **Number only real steps.** Number a sequence only when the person is actually moving through ordered steps.
58. **One strong visual anchor.** Content and landing pages get one dominant real photo of the product, farm, or stall without hiding essential details. Storefront heroes use the seller image when set. Lighten a heavy default overlay. Reserve image space.
59. **Keep the earth-tone palette.** Keep cream, sand, green, yellow, and mobile terracotta. Preserve seller themes. Do not default new designs to beige, serif, and terracotta.
60. **Keep filters in the URL.** Keep browsing filters, search and sort in web query params or Expo Router params, including marketplace filters, storefront categories and mobile order filters. Use replace-state so analytics does not log extra page views. Never put private searches in URLs. Do not change canonical URLs.
61. **No separator characters.** Replace inline dots, bullets, or pipes with spacing or aligned columns.
62. **Don't squeeze text.** Give labels and descriptions room and stack or use a compact control on narrow screens. Keep tap targets.
63. **Put controls next to what they change.** Place the action beside the status or field it updates, not in a general quick-actions box.
64. **Skip the greeting.** Open screens with a compact, literal task or status heading instead of a greeting. Sprout opens with a compact, literal line and still says what it can do.
65. **Group related things.** Keep labels close to fields. Tight spacing within a group and larger gaps between groups. Use spacing, not nested cards.
66. **Consistent fonts and icons.** Keep Poppins plus Heroicons on web and Ionicons on mobile. Fix stray system fonts and mismatched icons. Seller-chosen storefront fonts stay.
67. **Logos for recognizable brands.** Use logo-only controls only on secondary links such as social, with accessible names. Keep text on sign-in and payment choices.

# Plan Limits

- **Free**: stall design, custom product pages, community page and shipping labels, managed by hand, served under `/stall/`.
- **Herd / Wrangler**: custom domains, affiliates, discount codes, seller AI tools, email flows, and the other stall design switches (including removing "Powered by Self-sown").

# Stack

- **Frontend**: Next.js 16 (App Router) + TypeScript v4, React 19, HeroUI, Tailwind, Framer Motion, PWA. State via React Context per domain; localStorage for prefs/auth; service worker caching.
- **Backend**: Next.js API routes, PostgreSQL, Formidable uploads.
- **Runtime**: Node `>=22.4.0` (`.nvmrc` = `22`); `@cashu/cashu-ts` pinned to `4.5.1`.
- **Routing**: Friendly slugs for listings + profiles with pubkey disambiguation; naddr/npub URLs redirect to slugs (`utils/url-slugs.ts`).
- **SSR OpenGraph**: `/listing/`, `/shop/`, `/marketplace/`, `/communities/` fetch from PostgreSQL in `getServerSideProps` and inject meta via `pageProps.ogMeta` → `DynamicHead` (`_app.tsx`).

# Deployment

- **Trusted-proxy / per-agent rate limiting**: The deployment runs behind Replit's edge proxy (autoscale), so `req.socket.remoteAddress` is the shared internal forwarder, not the real caller. `getRequestIp` (`utils/rate-limit.ts`) only honors `x-forwarded-for` / `x-real-ip` when `TRUST_PROXY_HEADERS` is truthy OR `req.socket.remoteAddress` is in `TRUSTED_PROXY_IPS`. **Production must set `TRUST_PROXY_HEADERS=true`** (set in the production env) — otherwise every agent arriving through the shared proxy is bucketed under one upstream IP and a normal crawl can trip the 600/min `agent-view` ceiling (empty 429s). `TRUST_PROXY_HEADERS=true` is the correct choice here (not `TRUSTED_PROXY_IPS`) because the app's only ingress is Replit's edge proxy — the rightmost `x-forwarded-for` token is the real client IP and is not client-spoofable — and autoscale forwarder IPs aren't a stable allow-list. Changing this env var only takes effect after the next publish from the main app. **Verified live (2026-06-29):** sequential requests to `https://milk.market/about` (Accept: text/markdown / `?format=json`) decrement a per-client `agent-view` counter with zero gaps from other global traffic, the first request of each 60s window starts fresh at `ratelimit-remaining: 599` / `ratelimit-reset: 60`, and a spoofed client-supplied leftmost `x-forwarded-for` (e.g. `203.0.113.99`) keeps decrementing the _same_ counter rather than minting a fresh budget — confirming Replit's edge is a single trusted hop whose rightmost `x-forwarded-for` token is the real, un-spoofable client IP, so each agent gets its own 600/min budget. No code change to `getRequestIp` was needed (the `x-real-ip` fallback is unnecessary).

# External Dependencies

- **Nostr**: Relays for events, Blossom for media, NIP-05 DNS verification.
- **Payments**: Lightning, Cashu Mints, Getalby Lightning Tools (LN address utils), Stripe Connect, SendGrid (transactional email).
- **Email sender domains (Pro/Herd)**: Sellers send flow + order-confirmation/new-order emails from their OWN SendGrid Domain-Authenticated domain. Connect/verify mirrors the storefront custom-domain flow but lives under EMAIL settings (`pages/settings/email-flows.tsx`). Connections in Postgres (`email_sender_domains`), managed via SendGrid Domain Authentication API (`utils/email/sendgrid-domain-auth.ts`). Write endpoints (`pages/api/email/sender-domain.ts`, `verify-sender-domain.ts`) gated by `requireProEntitlement` + `verifyNostrAuth` binding `"email-sender-domain-write"`. **Fail-closed:** the custom from-address is used only when SendGrid reports the domain valid AND the from-email host exactly equals the domain; `sendEmail()` retries once with the global verified sender on a SendGrid 403 verified-sender error, so a misconfigured seller domain never drops an email. Custom-from is used only where the caller is proven to own the seller domain (authed paths resolve from the verified pubkey: order-confirmation/new-order, order/shipping updates, NIP-98-authed flow test sends, flow + one-time emails) OR the recipient is the seller's own server-resolved email (product inquiries, return/refund requests). Subscription lifecycle and the storefront popup welcome stay on the global sender because they're unauthenticated with caller-supplied recipients (custom-from there would enable seller-domain spoofing); platform→user emails (recovery/admin/affiliate/pro receipts/contact form + systemic Stripe payment-failure) also stay global.
- **Text alerts (Twilio)**: Self-sown's own new-order texts to sellers and order-update texts to opted-in buyers (`utils/sms/`, US numbers only). Off unless `SMS_ALERTS_ENABLED=true`; set it only after carrier (A2P 10DLC) registration is approved. Message bodies are fixed wording plus a buyer or shop name filtered by `smsSafeName` (no links or phone numbers), and order routes only text verified or opted-in numbers. Sellers do not text their own customers.
- **Shipping**: Shippo via per-seller OAuth ("standalone/gray-label" accounts). Each seller connects their own Shippo account (`Bearer oauth.*` token, never expires, no refresh); Shippo bills the seller directly so the platform holds no shipping float and enforces no spend cap. Registered OAuth callback path `/shippo-oauth-redirect`; needs `SHIPPO_OAUTH_CLIENT_ID` + `SHIPPO_OAUTH_CLIENT_SECRET`. Connections + single-use OAuth state stored in Postgres (`shipping_oauth_connections`, `shipping_oauth_states`). Seller-side label management (connect/start OAuth, signed-seller rates, buy/return labels, defaults POST, parcel-templates POST/DELETE) is **free on every plan** (Shippo charges the seller, not the platform), authorized by signed Nostr proofs; buyer/guest paths need none.
- **Self-host (Wrangler/lifetime)**: A lifetime seller can run their OWN single-tenant copy. Config in `utils/self-host/` (env + optional `self-sown.config.json`, env wins; `getSelfHostConfig`/`isSelfHost`/`isSelfHostTenant`). When `SS_SELF_HOST` (legacy `MM_SELF_HOST`) is on: marketplace/discovery/Pro-billing AND all platform pages (about/faq/vendor-guide/contact/terms/privacy) hidden via `proxy.ts` (pure rules in `utils/self-host/routing.ts`, exact-or-subpath boundary), entitlement bypassed ONLY for the tenant pubkey in `getMembershipView` (fail-closed), and card checkout runs on the seller's OWN standard Stripe account (direct charges, no Connect/fees) in `create-payment-intent.ts` + `connect/seller-status.ts`. Every served page (settings included) is forced into the seller's storefront theme via `_app.tsx` forwarding `x-ss-self-host`→`forceSelfHostChrome` to `StorefrontThemeWrapper` (no Self-sown chrome, no Pro gate), so the seller only ever sees their own branded store; they publish their OWN terms/privacy/return policy via the storefront page builder. Wrangler-gated export endpoint `pages/api/pro/export-store.ts` streams a setup bundle (dependency-free ZIP via `utils/self-host/zip.ts`, contents built by `utils/self-host/export-bundle.ts`) wiring the seller to the public repo for `git pull`. **NEVER packages secrets or other sellers' data** (only the caller's own public config + placeholder templates; `stripSecrets()` defends the branding snapshot). Default hosted behavior UNCHANGED when off. See `docs/architecture/self-host.md`.
- **Libraries**: `crypto-js`, `nostr-tools`, `@cashu/cashu-ts`, `@heroui/react`, `@heroicons/react`, `framer-motion`, `stripe`, `@stripe/stripe-js`, `@stripe/react-stripe-js`, `pdf-lib`, `qrcode`, `@modelcontextprotocol/sdk`.

# Architecture Docs

Deep-dive notes live under `docs/architecture/`. Read the relevant file only when the task touches that area:

- **`auth.md`** — NIP-07/46/49 signers, account recovery flow, PBKDF2/email-verification security.
- **`nostr.md`** — NIPs in use, hybrid event caching (IndexedDB + Postgres + relays), order-message tags (payment method, currency, shipping, grouping, subject routing).
- **`payments.md`** — Lightning + Cashu (`@cashu/cashu-ts` v4 gotchas, hardening utils), Stripe Connect (Express, webhooks, retries, pending-payments, cron cleanup), donation/platform fee, multi-currency cart math, manual fiat, API rate limiting.
- **`inventory.md`** — Centralized Postgres `inventory` + `inventory_log`, variant keys, deduction flows, MCP availability.
- **`features.md`** — Trust/reviews, order summary, email + guest checkout, custom email flows, return/refund requests, bulk/bundle pricing, variants & pickup, Subscribe & Save, cart multi-payment, free shipping threshold, payment method discounts, herdshare, Shopify migration.
- **`storefronts.md`** — Customizable `/shop/[slug]` storefronts (colors, fonts, page builder, SEO/OG meta, built-in shop page), self-serve custom domains (DNS, proxy rewrite, admin).
- **`mcp.md`** — Model Context Protocol server: endpoint, signing, auth (`sk_` keys, 3 perm levels), read/purchase/write tool categories, payment methods, agentic commerce endpoints.
- **`affiliates.md`** — Seller-managed affiliate links + codes (data model, APIs, Stripe + Cashu integration, anti-abuse, cron payouts, email/unsubscribe, operator runbook).
- **`seo.md`** — On-page SEO, GEO citations, dev-mode optimizations (Turbopack, PWA + flow scheduler off in dev).
- **`self-host.md`** — Wrangler (lifetime) single-tenant self-host: config (`utils/self-host/`), tenant-scoped entitlement bypass, proxy marketplace-hiding, own-Stripe direct charges, and the dependency-free export-bundle endpoint.
- **`dependency-upgrades.md`** — Durable decisions on upstream major dependency bumps: which were adopted vs deferred (HeroUI 3, TypeScript 7) and the exact triggers to revisit each deferral.

Other long-form docs:

- **`docs/operations-runbook.md`** — Ops overview: how to run/publish, config + scripts, secrets groups, data stores, and what is risky to change.
- **`docs/affiliate-payout-cron.md`** — Scheduled deployment cron details for affiliate payouts.
