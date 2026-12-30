# Developer: auth and API keys

Self-sown MCP is `POST https://self-sown.com/api/mcp` (JSON-RPC 2.0 over
Streamable HTTP). The same text is served at `/agent/developer-auth.md` and
as `selfsown://docs/developer-auth`. Full agent-auth steps: `/auth.md`.

## Keys

Send `Authorization: Bearer ss_...`.

- `shopping` — free. Catalog reads, orders, checkout. Some reads need no key.
- `seller` — membership-gated. Shopping tools plus stall, listings, profile,
  and wallet tools when the key is `full_access`.
- Legacy keys keep `read`, `read_write`, or `full_access` and still work.

Create keys in the app (Settings → API keys), via `POST /api/mcp/onboard`,
or through the OAuth-style flow:

1. `POST /api/agent/identity`
2. `POST /api/oauth2/token`
3. Call MCP with the access token
4. `POST /api/oauth2/revoke` when done

Discovery: `/.well-known/oauth-protected-resource` and
`/.well-known/oauth-authorization-server`.

## Session

1. `initialize` (key optional)
2. Send `mcp-session-id` on later requests
3. `tools/list`, `resources/list`, `prompts/list`
4. Reuse the session until it expires

A presented but invalid key fails closed with 401. Seller keys whose owner
is no longer entitled fail with 403.

## Safety

Never paste API keys, nsecs, or Cashu tokens into `report_issue` or logs.
Identify the agent with a descriptive User-Agent. Honor HTTP 429 and
`Retry-After`. MCP budgets are in `/agents.txt`.
