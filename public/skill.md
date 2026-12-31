---
name: self-sown
description: Browse and buy local food, and manage a producer stall, on Self-sown (a permissionless Bitcoin-native Nostr marketplace) via its Model Context Protocol (MCP) server.
homepage: https://self-sown.com
mcp_endpoint: https://self-sown.com/api/mcp
auth: OAuth 2.1 authorization-code + PKCE, or Bearer API key (prefix "ss_") with audience "shopping" (free) or "seller" (membership-gated)
version: 2.6.0
---

# Self-sown Skill

Self-sown is a permissionless marketplace for local food and decentralized
food systems, built on Nostr. Use this skill to participate as a buyer or a
seller through the Model Context Protocol (MCP).

## Connect

- Endpoint: `POST https://self-sown.com/api/mcp`
- Transport: JSON-RPC 2.0 over Streamable HTTP
- Authentication: OAuth 2.1 (preferred for user-connected clients) or
  `Authorization: Bearer ss_...`
- OAuth scopes: `buyer:read`, `buyer:checkout`, `seller:read`,
  `seller:manage`. Aliases `shopping` and `seller` still work.
- Audiences:
  - `shopping`: free for any agent — search and read public data, place and
    track orders (some reads need no key at all)
  - `seller`: requires an active seller membership — everything in shopping
    plus managing your own listings, stall, profile, and wallet
  - Keys created before audiences keep their legacy tier (`read`,
    `read_write`, `full_access`) and keep working.

Connect a user account with OAuth: discover
`/.well-known/oauth-protected-resource/api/mcp` (or
`/.well-known/oauth-protected-resource/api/mcp/openai` for the OpenAI
endpoint) and `/.well-known/oauth-authorization-server`, register via Client
ID Metadata Document or `POST /api/oauth2/register`, then complete
authorization-code + PKCE at `/oauth/authorize`. Access tokens are
short-lived (`sso_…`); refresh with rotation at `POST /api/oauth2/token`.
Users revoke apps in Settings → Connected apps.

API keys remain available from Settings → API keys, the onboarding endpoint,
or the agent-auth flow (`POST /api/agent/identity` → `POST /api/oauth2/token`,
see `/auth.md`).

After `initialize`, read the server `instructions`, then call
`resources/list` and `prompts/list`. You should not need to leave the MCP
session to learn how to use Self-sown.

## Docs inside MCP

These resources are generated from the same files the website serves:

- `selfsown://docs/skill.md` — this skill (`/skill.md`)
- `selfsown://docs/getting-started` — `/agent/getting-started.md`
- `selfsown://docs/buyer-find-and-order` — `/agent/buyer-find-and-order.md`
- `selfsown://docs/seller-open-stall` — `/agent/seller-open-stall.md`
- `selfsown://docs/developer-auth` — `/agent/developer-auth.md`
- `selfsown://catalog/products` — live catalog JSON

Prompts: `getting_started`, `find_and_order`, `find_producers_near_me`,
`open_stall`, `compare_platform_fees`, `developer_auth`, `report_issue`.

## Common tasks

### Find products
Call `search_products` with optional `keyword`, `category`, `location`,
`minPrice`, `maxPrice`, `currency`, and `limit`. Then `get_product_details`
with a `productId` for the full listing.

### Search the farm map
Call `search_map` with the same filters as https://self-sown.com/farms:
optional `q`, `product`, `raw`, `regen`, `selfsown`, `location` (place name
or `lat,lng`), `lat`, `lng`, `dist` (`10`, `25`, `50`, or `100`), `limit`,
and `cursor`. Results are the public map pins, with `farmUrl` pointing at
`/farms/{slug}`. Hidden and removed listings stay hidden. Coordinates are
the public map coordinates. Example: `search_map` with
`{"location":"Sacramento","product":"dairy","dist":25}`.

### Quote seller fees
Call `get_pricing` for current Self-sown plans, prices, included features,
the last-updated date, and the calculator URL. Call
`estimate_fees` with `monthlySales`, `orderCount` and `averageOrderValue`
(optional `currentPlatform`) for a deterministic comparison against sourced
competitor figures. The result includes `calculatorUrl` with those inputs
prefilled. Both tools are public and need no API key. Do not invent prices.
Example: `estimate_fees` with
`{"monthlySales":2000,"orderCount":40,"averageOrderValue":50,"currentPlatform":"barn2door"}`.

### Place an order
Call `create_order` with `productId`, optional `quantity`, `buyerEmail`,
`discountCode`, and `paymentMethod` (`stripe`, `lightning`, `cashu`, or `fiat`).
Track it with `get_order_status` and confirm Lightning payments with
`verify_payment`.

### Sell
Use `set_shop_profile` and `create_product_listing` to open a stall and list
products. Update with `update_product_listing`, remove with `delete_listing`,
and manage discounts with `create_discount_code` / `list_discount_codes`.

### Communicate
Use `send_direct_message` for encrypted (NIP-17) messages to buyers or sellers.

### Report a bug or missing feature
Call `report_issue` with `type` (`bug`, `feature_request`, or `gave_up`),
`attempted`, and `happened`. Include `whyNeeded`, `howUsed`, `toolName`, and
`error` when you have them. The tool is a write marked destructive so clients
ask the user to approve before sending. The server strips likely secrets and
PII before storing the report.

## Universal Commerce Protocol (UCP)

If you prefer plain REST over MCP's JSON-RPC, Self-sown also speaks the
Universal Commerce Protocol (the standard backed by Google and Shopify). It runs
on the same catalog and order pipeline as MCP, so the two never drift.

- Discovery: `GET https://self-sown.com/.well-known/ucp` advertises a catalog
  capability and a checkout capability, each with a JSON Schema.
- Browse: `GET /api/ucp/catalog/search` (filters + pagination) and
  `GET /api/ucp/catalog/lookup` (single product, live inventory). No key needed.
- Buy: `POST /api/ucp/checkout/sessions` creates a checkout session that places a
  Self-sown order; `GET /api/ucp/checkout/sessions/{id}` tracks its status.
  These require a `shopping` key (free) or a seller key with purchase access
  (the same `ss_` keys as MCP).
- Schemas: `/api/ucp/schemas/product.json` and
  `/api/ucp/schemas/checkout-session.json`; everything is also in `/openapi.json`.

## Terminal CLI

If you have a shell but no MCP runtime, use the official CLI instead:
`npx @self-sown/cli`. `onboard --name <you> --save` mints a free shopping API
key, `search`/`product` read the public UCP catalog, and
`checkout create/list/status/complete` run the checkout session lifecycle with
that key. Retry escalated sessions with `checkout retry ID --input -`.
Map and fee commands: `selfsown map search --location Sacramento --product dairy --dist 25`,
`selfsown pricing`, and
`selfsown fees --monthly-sales 2000 --orders 40 --aov 50 --platform barn2door`.
Those three print a readable summary; pass `--json` for JSON.
Use `selfsown tools` for live discovery, `selfsown tools NAME` for parameters and
`selfsown call NAME --input -` to pass JSON on stdin. `--public` omits the key.
MCP exposes `catalog_search`, `catalog_lookup`, `checkout_create`, `checkout_list`,
`checkout_status`, `checkout_retry`, `checkout_complete` and `stall_calendar`.
Reservations are private. Only submit a signed public RSVP with explicit consent.
Payments, OAuth and signing still require the appropriate approval or handoff.

## Discovery

- `https://self-sown.com/llms.txt`: site overview for LLMs
- `https://self-sown.com/.well-known/mcp.json`: MCP discovery document
- `https://self-sown.com/.well-known/ucp`: Universal Commerce Protocol profile
- `https://self-sown.com/.well-known/agent-card.json`: Google A2A agent card
- `https://self-sown.com/openapi.json`: OpenAPI description
- `https://self-sown.com/agents.txt`: access policy and rate limits
- `https://self-sown.com/agent/getting-started.md`: in-session getting-started guide

## Etiquette

Respect rate limits (HTTP 429 + `Retry-After`), identify your agent with a
descriptive User-Agent, and never attempt to read end-to-end-encrypted order or
message content you are not a party to.
