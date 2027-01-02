# MCP Server (AI Agent Integration)

Model Context Protocol server lets AI agents participate as buyers and sellers — browse, order, list, profile, upload, DM, review, community, relay/blossom config, discount codes, Cashu wallets — using their Nostr keys.

## Architecture

- **Endpoint**: `pages/api/mcp/index.ts` — Streamable HTTP transport. Server factory: `mcp/server.ts`. Read tools: `mcp/tools/read-tools.ts`. Write tools: `mcp/tools/write-tools.ts`. Resources: `mcp/resources.ts` (catalog via `selfsown://catalog/products`) and `mcp/agent-docs.ts` (skill + how-tos read from `public/skill.md` and `public/agent/*.md`). Prompts cover the same workflows.
- **Signing**: `utils/mcp/nostr-signing.ts` — `McpNostrSigner`, `McpRelayManager`, encrypted nsec storage, `signAndPublishEvent()`.
- **Auth**: `utils/mcp/auth.ts` — PBKDF2-hashed Bearer keys (prefix `ss_`; legacy `mm_` keys keep working), two audiences: `shopping` (free for any pubkey; catalog + purchase tools) and `seller` (Pro-gated; seller tooling). Legacy seller keys keep their stored permission tier (`read`, `read_write`, `full_access`). Agents set nsec post-onboarding via `POST /api/mcp/set-nsec`.
- **Routes**: `api-keys.ts`, `create-order.ts`, `verify-payment.ts`, `onboard.ts`, `set-nsec.ts`, `status.ts`. Manifest at `pages/api/.well-known/agent.json.ts`. Settings UI: `pages/settings/api-keys.tsx`.
- **Tables**: `mcp_api_keys`, `mcp_orders`, `mcp_agent_feedback`.
- **Feedback**: public write tool `report_issue` (`mcp/tools/feedback.ts`) stores stripped reports. Admins list them at `GET/POST /api/admin/agent-feedback`; weekly digest: `pnpm exec tsx scripts/agent-feedback-digest.ts`.
- **Server-side signing**: `full_access` keys store nsec encrypted with AES-256-GCM (`MCP_ENCRYPTION_KEY`). Events sign server-side, cache to DB, publish via `McpRelayManager`.

## Tools (categories)

- **Read** (public catalog; payment methods require a key): product/company search & details, reviews, discount-code check, payment methods. Responses include subscription info, variant options, herdshare agreements, pickup locations, required customer info, payment method discounts, free shipping.
- **Purchase** (shopping or seller `read_write`+): `create_order` (stripe/lightning/cashu/fiat), `verify_payment`, `get_order_status`, `list_orders`, seller read/write or full access for `list_seller_orders`, `get_email_analytics` (seller-private email-flow engagement + conversion stats), `get_notifications`.
- **Write** (`full_access` + stored nsec): profile/shop kinds (0/30019), product CRUD (30402), reviews (31555 + NIP-22 replies via 1111), community posts, NIP-17 DMs, relay/blossom config (10002/10063), media upload (24242), discount codes, Cashu wallet ops (7375/17375), order/shipping/address updates, message read state, email-flow management.
- **Shipping:** `purchase_shipping_label` buys an outbound label for an eligible owned order after authorization. Shippo OAuth and return label setup remain dashboard actions.

## Web/mobile and terminal coverage

The CLI previously offered only catalog and checkout shortcuts plus calendar actions. `selfsown tools [NAME]` and `selfsown call NAME --input -` now use the deployed tools/list and tools/call, including seller features. See `packages/cli/README.md` for commands and approval handoffs. `cli-parity.test.ts` snapshots names and inputs; review changes against the service contracts before updating it.

| Workflow           | Coverage and remaining app handoffs                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery          | `catalog_search` and `catalog_lookup` expose UCP filters, cursor, variant IDs and inventory alongside existing price search. Product details include shipping destinations, handling and page configuration.        |
| Checkout           | `checkout_*` delegates create/list/status/retry/complete to the original key-private routes. Direct `create_order` now includes Stripe, manual fiat and `fiatMethod`; payment confirmation stays with the provider. |
| Listings and stall | Existing signed listing CRUD, stock, shop layout, policies and domain tools are accessible from the terminal. Use the app for visual editing and OAuth.                                                             |
| Orders             | Buyer history and verification are separate from seller-only sales, shipping and fulfillment. Reports cover agent orders, not every encrypted app conversation.                                                     |
| Messaging          | Full seller signer required for encrypted message read/send and read markers. No automatic dispatch.                                                                                                                |
| Calendar           | `stall_calendar` includes discovery, verified reminders, private reservations and signed event sync. Direct CLI guest commands also support anonymous web bookings.                                                 |

## Payment methods

- **Lightning**: Cashu mint quote → bolt11 invoice → `verify_payment`. Default mint: `https://mint.minibits.cash/Bitcoin`.
- **Cashu**: Agent provides serialized token; server verifies and redeems.
- **Stripe**: Creates PaymentIntent. Agent completes via Stripe SDK.
- **Fiat**: Returns seller handles; agent pays externally with order ID in memo and seller confirms manually.
- Per-method discounts apply automatically.

## Agentic Commerce Endpoints

- `GET /.well-known/agent.json` — capabilities manifest (unauth).
- `POST /api/mcp/onboard` — zero-touch registration. Generates a Nostr keypair when `pubkey` omitted (returns `nsec`); reuses identity when provided. Always returns `npub`. Rate-limited 10/IP/hour.
- `GET /api/mcp/status` — health + metrics (`utils/mcp/metrics.ts`).
- **Pricing in protocol**: Every product response has structured `pricing` block. Order creation returns HTTP 402 with payment instructions when Stripe is required.
- **Response metadata**: Many MCP tool responses include `_meta` (`responseTimeMs`, `dataSource`, `dataFreshness`, `resultCount`); HTTP responses include `X-Response-Time`.

## CLI (terminal agents)

`packages/cli` (`@self-sown/cli` on npm, bin `selfsown`) is the zero-dependency terminal client for agents without an MCP runtime. It wraps the public UCP catalog endpoints plus the Bearer-authed checkout session lifecycle, and `onboard` mints free `shopping`-audience keys via `POST /api/mcp/onboard`. The CLI also calls the live MCP tool registry with the current key, including seller operations. Saved keys live at `~/.config/selfsown/config.json` (mode 0600) and are origin-bound to the base URL that minted them.

## Self-host (Wrangler)

The MCP API is a Herd/Wrangler feature. A **Wrangler** (lifetime) seller can run a private, single-tenant copy of Self-sown (see `docs/architecture/self-host.md`); on that instance the MCP server runs for the owner pubkey (entitlement bypass treats the tenant as lifetime). Because the instance is single-tenant — its PostgreSQL cache and relays carry only the owner's own products and orders — the MCP tools surface only that seller's store; there is no marketplace/discovery data to expose. `MCP_ENCRYPTION_KEY` is the only MCP-specific secret the self-hoster sets (for `full_access` server-side signing); it ships as an empty `[generate]` slot in the export bundle's `.env.example`.

## In-app seller assistant

Pro sellers get a built-in chat assistant at **Settings → AI Assistant** (`pages/settings/assistant.tsx`). It is a real MCP client, not a parallel tool implementation: the chat route (`pages/api/assistant/chat.ts`, NIP-98 + `requireProEntitlement`, Pro-only) runs an OpenAI-compatible tool-calling loop (`utils/assistant/agent.ts`) that calls this app's own `/api/mcp` endpoint over loopback HTTP via `utils/assistant/mcp-client.ts`.

Key points:

- Each seller gets a dedicated `full_access` key row named **"Self-sown Assistant (in-app chat)"** (`utils/assistant/assistant-key.ts`). The raw key is never exposed: the route rotates `key_prefix`/`key_hash` on a cache miss and keeps the raw value in process memory only.
- The tool surface is a curated allowlist (`utils/assistant/tools.ts`) — no fund movement, no deletes of listings/discounts/flows, no direct buyer messaging, no decrypted DM content, and no billing/relay config. Order-status/shipping tools still send templated buyer notifications. One-off broadcast emails and Shippo label purchases ARE allowed: broadcasts fail closed on the seller's verified sender domain with a per-recipient idempotency ledger and a daily cap, and labels bill to the seller's own connected Shippo account behind an atomic one-label-per-order claim. Enforced both when exposing tools to the model and again at call time.
- Write tools need server-side signing, so they are only exposed when the assistant key row carries an `encrypted_nsec`. If the seller already configured agent signing on any other `full_access` key, the encrypted blob is copied across automatically; otherwise they paste their nsec in the setup card (`pages/api/assistant/setup.ts`, same posture as `/api/mcp/set-nsec`).
- All assistant tool calls land in the same audit log as external MCP traffic.
- Chat content and the account data the assistant reads (including order details) are processed by third-party models accessed through OpenRouter, a model routing service; prompts are sent to OpenRouter and the underlying model provider; this is disclosed on the assistant page and in the FAQ. Signed chat/setup requests are single-use (event-ID replay guard in `utils/assistant/replay-guard.ts`), the loop runs under a 90s overall deadline, and a stale cached raw key (row revoked, or rotated by another process) is evicted and rotated once on a 401 before failing.
