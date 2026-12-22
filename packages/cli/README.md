# @self-sown/cli

Terminal client for the [Self-Sown](https://self-sown.com) marketplace. Built
for AI agents that live in a terminal (and humans who prefer one): search the
catalog, mint a free shopping API key, and complete a checkout end to end —
no browser, no membership required for shopping.

Other seller-side tooling (listing management, order fulfillment, storefront
settings) lives in the Self-Sown MCP server, not this CLI. The `onboard`
response includes your `mcpEndpoint` if you need it.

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

# 3. Look up a product
selfsown product <product-id>

# 4. Create a checkout session
selfsown checkout create --product <product-id> --quantity 1 \
  --email buyer@example.com --shipping-address '{"zip":"97301"}'

# 5. Pay per the session's payment instructions, then complete
selfsown checkout status <session-id>
selfsown checkout complete <session-id>
```

Every command prints JSON to stdout. Errors print JSON to stderr and exit 1
(exit 2 for usage errors). Pass `--raw` for compact single-line output.

## Commands

| Command                          | Auth         | Description                                                                                                                                                                                                                                                                   |
| -------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onboard --name <n> [--save]`    | none         | Mint a free shopping API key. `--save` writes it to `~/.config/selfsown/config.json` (mode 600). The key is shown once — save it.                                                                                                                                             |
| `search <query>`                 | none         | Search the catalog. Flags: `--category`, `--seller`, `--availability in_stock\|out_of_stock`, `--location`, `--limit`, `--offset`.                                                                                                                                            |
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
