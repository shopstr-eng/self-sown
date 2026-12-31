# Developer: auth and API keys

Self-sown MCP is `POST https://self-sown.com/api/mcp` (JSON-RPC 2.0 over
Streamable HTTP). The same text is served at `/agent/developer-auth.md` and
as `selfsown://docs/developer-auth`. Full agent-auth steps: `/auth.md`.

## OAuth 2.1

User-connected clients (Claude, ChatGPT, Gemini, VS Code, Cursor) should use
OAuth. Public tools stay usable without a token.

1. Read `/.well-known/oauth-protected-resource/api/mcp` (resource
   `https://self-sown.com/api/mcp`) or
   `/.well-known/oauth-protected-resource/api/mcp/openai` (resource
   `https://self-sown.com/api/mcp/openai`) and
   `/.well-known/oauth-authorization-server`.
2. Identify with a Client ID Metadata Document, or `POST /api/oauth2/register`.
3. Send the user to `/oauth/authorize` with PKCE `S256` and
   `resource` set to the MCP endpoint you are calling.
4. Exchange the code at `POST /api/oauth2/token`. Access tokens expire in 15
   minutes; rotate the refresh token on every use.
5. Call MCP with `Authorization: Bearer sso_…`. Revoke with
   `POST /api/oauth2/revoke`.

Scopes: `buyer:read`, `buyer:checkout`, `seller:read`, `seller:manage`.
`shopping` and `seller` remain aliases. Seller scopes need an active
membership.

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
