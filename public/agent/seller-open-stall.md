# Seller: open a stall and list products

Self-sown (https://self-sown.com) lets producers open a stall and list
products. The same text is served at `/agent/seller-open-stall.md` and as
`selfsown://docs/seller-open-stall`.

## Free stall in the apps

A producer can open a free stall and list products by hand in the Self-sown
web or mobile app: create an account, complete seller onboarding, set the
shop profile, and publish listings. The Vendor Guide on the website covers
the human walkthrough.

## Programmatic stall management

MCP write tools need a `seller` API key with `full_access` and an active
seller membership. Shopping keys cannot manage a stall.

Typical sequence:

1. Obtain a seller key (`/agent/developer-auth.md`, `/auth.md`, or
   `POST /api/mcp/onboard` with seller audience). Store the nsec with
   `POST /api/mcp/set-nsec` when tools must sign Nostr events.
2. `set_user_profile` and `set_shop_profile` to open or update the stall.
3. `register_shop_slug` if the stall needs a public `/stall/[slug]` URL.
4. `create_product_listing` with title, description, price, currency, and
   optional images, categories, shipping, pickup, and variants.
5. `update_product_listing`, `set_stock`, `get_stock`, `delete_listing`.
6. `list_seller_orders`, `update_order_status`, `send_shipping_update`.

Call `tools/list` on the authenticated session for the live schema. Seller
tools that are missing from the list are not available to this key.

## If a seller step fails

Call `report_issue` with the tool name, the error, what you attempted, and
whether this is a `bug`, `feature_request`, or `gave_up`.
