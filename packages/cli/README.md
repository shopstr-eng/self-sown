# @self-sown/cli

Find local farms and food from a terminal. Self-sown stalls are free and the platform fee is zero. Search and view public events without signing in. Shopping keys are free; seller access requires membership and the appropriate permission level. Some actions require a browser, wallet or signer.

## Agent use

Agents can drive the same catalog through the remote MCP server at `https://self-sown.com/api/mcp`, or through this CLI when a shell is available and an MCP runtime is not.

- Public, no key: `selfsown tools --public`, `search`, `map search`, `pricing`, `fees`, and product lookup.
- Free shopping key: `selfsown onboard --name my-agent --save`, then checkout and order commands.
- Skill and MCP setup: https://self-sown.com/skill.md and https://self-sown.com/developers.

Prefer `SELF_SOWN_API_KEY` over putting a key on the command line. Ask the user before spending, sending, or publishing.

## Find and run operations

```sh
selfsown tools --public                      # anonymous catalog
selfsown tools                               # live list with current credentials
selfsown tools stall_calendar                # full input schema and description
printf '%s' '{"q":"honey","availability":"in_stock"}' | selfsown call catalog_search --public --input -
selfsown call list_orders --input - <<'JSON'
{"limit":5}
JSON
selfsown tools update_product_listing
selfsown call list_seller_orders
selfsown call set_shop_profile --input approved-profile.json
```

`tools NAME` describes the deployed MCP contract. `call NAME` takes one JSON object via `--input FILE` or `--input -` (default `{}`). It uses the same session for discovery and execution. Results are JSON; failed calls exit nonzero. An advertised operation may still require an owner, signer or purchase permission. No automatic retries: after a connection failure check status before repeating a purchase, publication or send.

- **Discovery:** `catalog_search` and `catalog_lookup` return UCP products with variant IDs. `search_products` supports price ranges. Use `get_product_details`, `get_storefront` and `stall_calendar` for detail.
- **Buyer:** `checkout_create`, `checkout_list`, `checkout_status`, `checkout_retry`, `checkout_complete` use key-private UCP sessions. `checkout retry ID --input -` is the shortcut for escalated sessions. Resupply any required payment, contact and shipping fields. Search and checkout list accept `--cursor` with the original filters. `create_order` is a separate direct order (default Lightning, unlike UCP's Stripe); use `get_order_status`, `list_orders` and `verify_payment` for those orders. A payment request is not a receipt.
- **Seller:** use a seller key from Settings → API keys. Sales and label reports require seller read/write or full access. Full access adds `create_product_listing`, `update_product_listing`, `delete_listing`, `set_stock`, `set_shop_profile`, `update_order_status`, `send_shipping_update`, `list_messages`, `send_direct_message`, and calendar management. Configure the account signer before signed operations. Shopping credentials never grant those permissions.
- **Handoffs:** confirm Stripe in a compatible client, approve invoices with a wallet, pay manual methods externally and complete processor onboarding in a browser. Device-only Tap to Pay and local signer approvals stay on the device. Get explicit approval before spending, sending, publishing or opting into a public RSVP.

Prefer `SELF_SOWN_API_KEY` or saved config over a command-line secret. Set `SELF_SOWN_BASE_URL` alongside an environment key for another deployment. Use HTTPS, protect input files and stdout (including onboarding output), and never send a private signing key as a tool argument. Use `--public` with tools/call to omit credentials.

## Requirements

Node.js >= 18 (uses the built-in global `fetch`; zero runtime dependencies).

## Install

```bash
npm install -g @self-sown/cli
# or run without installing:
npx @self-sown/cli --help
```

## Quickstart (agents)

```bash
# 1. Mint a free shopping API key (no account or membership needed)
selfsown onboard --name my-shopping-agent --save

# 2. Search the public catalog
selfsown search "raw milk" --limit 5
selfsown map search --location Sacramento --product dairy --dist 25
selfsown pricing
selfsown fees --monthly-sales 2000 --orders 40 --aov 50 --platform barn2door --json

# 3. Look up a product
selfsown product <product-id>

# 4. Create a checkout session
selfsown checkout create --product <product-id> --quantity 1 \
  --email buyer@example.com --shipping-address '{"name":"Example Buyer","address":"1 Main St","city":"Salem","stateProvince":"OR","postalCode":"97301","country":"US"}'

# 5. Pay per the session's payment instructions, then complete
selfsown checkout status <session-id>
selfsown checkout complete <session-id>
```

`map search`, `pricing` and `fees` print a readable summary by default. Pass
`--json` for JSON. Other commands print JSON to stdout. Errors print JSON to
stderr and exit 1 (exit 2 for usage errors). Pass `--raw` for compact
single-line output.

## Commands

| Command                          | Auth         | Description                                                                                                                                                                                                                                                                   |
| -------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onboard --name <n> [--save]`    | none         | Mint a free shopping API key. `--save` writes it to `~/.config/selfsown/config.json` (mode 600). The key is shown once — save it.                                                                                                                                             |
| `search <query>`                 | none         | Search the catalog. Flags: `--category`, `--seller`, `--availability in_stock\|out_of_stock`, `--location`, `--limit`, `--offset`.                                                                                                                                            |
| `map search`                     | none         | Search the farm map. Flags: `--location`, `--lat`, `--lng`, `--dist`, `--q`, `--product`, `--raw-milk`, `--regen`, `--selfsown`, `--limit`, `--cursor`, `--json`.                                                                                                             |
| `pricing`                        | none         | Current Self-sown plan prices from `get_pricing`. Pass `--json` for JSON.                                                                                                                                                                                                     |
| `fees`                           | none         | Fee estimate from `estimate_fees`. Required: `--monthly-sales`, `--orders`, `--aov`. Optional: `--platform`, `--json`.                                                                                                                                                        |
| `product <id>`                   | none         | Fetch one product by id, or `--slug <s> --pubkey <seller-pubkey>`.                                                                                                                                                                                                            |
| `checkout create --product <id>` | shopping key | Create a checkout session. Options: `--quantity`, `--email`, `--variant`, `--size`, `--volume`, `--weight`, `--bulk-units`, `--discount-code`, `--payment-method`, `--mint-url`, `--cashu-token`, `--fiat-method`, `--subscription-frequency`, `--shipping-address '<json>'`. |
| `checkout list`                  | shopping key | List your checkout sessions (`--limit`, `--offset`). Sessions are private to the API key that created them.                                                                                                                                                                   |
| `checkout status <session-id>`   | shopping key | Fetch one session's state.                                                                                                                                                                                                                                                    |
| `checkout complete <session-id>` | shopping key | Idempotently finalize a paid session.                                                                                                                                                                                                                                         |
| `version`                        | none         | Print the CLI version.                                                                                                                                                                                                                                                        |

## Configuration

Resolved in order: `--api-key` flag → `SELF_SOWN_API_KEY` env var →
`~/.config/selfsown/config.json` (written by `onboard --save`).

Point at another deployment with `--base-url <url>` or `SELF_SOWN_BASE_URL`
(default `https://self-sown.com`).

Rate limits: when the API returns 429, the error JSON includes
`retryAfterSeconds` — wait that long and retry.

## Programmatic use

```js
import { main } from "@self-sown/cli";

const exitCode = await main(["search", "honey"]);
```

## License

GPL-3.0-only — see LICENSE.

## Stall calendar (also MCP `stall_calendar`)

Use `selfsown calendar ACTION --seller HEX [--input -]`. Pass extra fields as a JSON object on stdin, not in shell history. MCP takes those same fields plus `action` and `seller` directly. `list` is public; use a purchase-capable key for guest actions on MCP and a full-access seller key for owner actions. Never include guest details in a public event or RSVP.

- `dashboard` returns the owner's version, design, series, reservations, slots and pending signatures. `preview` and `save` take the **whole** `series` array, `design` and current `version`; preserve other entries when editing. For an empty calendar:

```sh
selfsown calendar save --seller "$SELLER" --input - <<'JSON'
{"version":0,"design":{"layout":"cards","heading":"Farm visits"},"series":[{"id":"walk","title":"Farm walk","zone":"America/Los_Angeles","start":"2030-05-01T10:00","end":"2030-05-01T11:00","repeat":"weekly","count":8,"capacity":5,"questions":[{"label":"Name","required":true}]}]}
JSON
```

- `publish` uses the seller's authorized signer, or accepts `signed` matching the pending templates. Repeat until pending is empty. `cancelBooking` takes a reservation `id`. Remove an event from `series` to cancel it after resolving active reservations. Use `exceptions` keyed by occurrence number with a full replacement or null for one cancellation.
- `list` returns slots. `book` takes the slot `key`, `from` in Unix seconds, ordered `answers`, and a fresh cryptographically random 32-byte hex `token`. Store it privately; reuse only for retrying or managing that booking. Private link: `/calendar#SELLER.TOKEN`.
- For reminders first request `code` with that token, `contact` (email or E.164 phone) and `consent:true`. Include those fields, the delivered `code` as a string and `offsets:[1440,60]` in `book`. Use 1–10 distinct future offsets in minutes, or `[]` for none.
- `manage` and `cancel` take the token. `change` takes it plus the desired contact and reminder settings, with a new code if the contact changes. Include a slot key, from and answers to move. Omitted contact and offsets clear them. `rsvp` takes an explicitly approved public signed kind 31925 in `signed:[event]`; it does not reserve space.
