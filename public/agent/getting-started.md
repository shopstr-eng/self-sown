# Getting started with Self-sown MCP

Self-sown (https://self-sown.com) is a marketplace for local food and artisan
goods. This guide is the in-session map for agents connected to
`POST /api/mcp`. The same text is served at `/agent/getting-started.md` and as
the MCP resource `selfsown://docs/getting-started`.

## After initialize

1. Read `instructions` from the initialize result.
2. Call `resources/list`, then `resources/read` for:
   - `selfsown://docs/skill.md` — agent skill (same file as `/skill.md`)
   - `selfsown://docs/getting-started` — this guide
   - `selfsown://docs/buyer-find-and-order` — find and order from a farm
   - `selfsown://docs/seller-open-stall` — open a stall and list products
   - `selfsown://docs/developer-auth` — API keys and auth
   - `selfsown://catalog/products` — live product catalog JSON
3. Call `prompts/list` and `prompts/get` for the same workflows.
4. Call `tools/list` for the live schema of every tool this session can use.

Public read tools work without an API key. Buying needs a free `shopping`
key. Stall management needs a `seller` key.

Public map and fee tools: `search_map`, `get_pricing`, `estimate_fees`.
Prompts `find_producers_near_me` and `compare_platform_fees` include worked
examples.

## If you get stuck

Call `report_issue` with what you tried, what happened, and (when you have
them) the tool name and error. Use `type`:

- `bug` — something is broken
- `feature_request` — a missing capability
- `gave_up` — you could not finish the task with the current tools

The tool is marked destructive so clients ask the user to approve before
sending. Do not include API keys, tokens, private keys, emails, or phone
numbers; the server strips likely secrets before storing the report.

## Related HTTP docs

- `/skill.md`
- `/llms.txt`
- `/developers`
- `/auth.md`
- `/.well-known/mcp.json`
