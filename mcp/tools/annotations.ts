import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";

export type MarketplaceToolAnnotations = ToolAnnotations & {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  openWorldHint: boolean;
};

function read(
  title: string,
  openWorldHint: boolean
): MarketplaceToolAnnotations {
  return {
    title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint,
  };
}

function write(
  title: string,
  destructiveHint: boolean,
  idempotentHint: boolean,
  openWorldHint: boolean
): MarketplaceToolAnnotations {
  return {
    title,
    readOnlyHint: false,
    destructiveHint,
    idempotentHint,
    openWorldHint,
  };
}

/**
 * Honest hints for every registered MCP tool. Public catalog reads are
 * open-world. Account reads stay inside the caller's stall. Purchases,
 * listing edits, and other overwrites are destructive.
 */
export const TOOL_ANNOTATIONS: Record<string, MarketplaceToolAnnotations> = {
  search_products: read("Search products", true),
  get_categories: read("List product categories", true),
  get_product_details: read("Get product details", true),
  list_companies: read("List farms and sellers", true),
  get_company_details: read("Get farm or seller details", true),
  get_storefront: read("Get a seller storefront", true),
  get_reviews: read("Get reviews", true),
  check_discount_code: read("Check a discount code", true),
  get_pricing: read("Get seller plan pricing", true),
  estimate_fees: read("Estimate seller fees", true),
  search_map: read("Search the farm map", true),
  catalog_search: read("Search the catalog", true),
  catalog_lookup: read("Look up a catalog item", true),

  get_membership_status: read("Get membership status", false),
  get_order_status: read("Get order status", false),
  list_orders: read("List orders", false),
  get_payment_methods: read("Get payment methods", false),
  get_notifications: read("Get notifications", false),
  get_shipping_label_status: read("Get shipping label status", false),
  list_seller_orders: read("List seller orders", false),
  get_email_analytics: read("Get email analytics", false),
  checkout_list: read("List checkout sessions", false),
  checkout_status: read("Get checkout status", false),
  list_messages: read("List messages", false),
  get_cashu_balance: read("Get wallet balance", false),
  list_discount_codes: read("List discount codes", false),
  get_notification_email: read("Get notification email", false),
  list_email_flows: read("List email flows", false),
  get_email_flow_stats: read("Get email flow stats", false),
  get_email_popup: read("Get email popup", false),
  list_email_captures: read("List email captures", false),
  list_affiliates: read("List affiliates", false),
  list_affiliate_codes: read("List affiliate codes", false),
  list_affiliate_payouts: read("List affiliate payouts", false),
  list_affiliate_click_stats: read("List affiliate click stats", false),
  get_stock: read("Get product stock", false),
  list_failed_relay_publishes: read("List failed publishes", false),
  get_stripe_connect_status: read("Get payment account status", false),
  list_seller_subscriptions: read("List seller subscriptions", false),

  // Books, changes, and cancels reservations. One tool, so the write hints
  // describe the mutating actions.
  stall_calendar: write("Stall calendar", true, false, false),

  // Kept as previously published: a stored report is a write clients should
  // confirm before sending.
  report_issue: write("Report an issue", true, false, false),

  create_order: write("Place an order", true, false, false),
  verify_payment: write("Verify a payment", true, true, false),
  checkout_create: write("Create a checkout", true, false, false),
  checkout_retry: write("Retry a checkout", true, false, false),
  checkout_complete: write("Complete a checkout", true, true, false),
  pay_x402_request: write("Pay an HTTP 402 request", true, false, true),
  send_cashu_payment: write("Send a wallet payment", true, false, false),
  purchase_shipping_label: write("Buy a shipping label", true, false, false),
  receive_cashu_tokens: write("Receive wallet tokens", true, false, false),

  create_product_listing: write("Create a product listing", false, false, true),
  update_product_listing: write("Update a product listing", true, true, true),
  delete_listing: write("Delete a listing", true, true, true),
  set_stock: write("Set product stock", true, true, false),
  set_shop_profile: write("Update the shop profile", true, true, true),
  set_user_profile: write("Update the user profile", true, true, true),
  register_shop_slug: write("Register a shop address", false, false, false),
  set_storefront_policies: write("Set storefront policies", true, true, false),
  manage_custom_domain: write("Manage a custom domain", true, false, false),
  upload_media: write("Upload media", false, false, true),

  publish_review: write("Publish a review", false, false, true),
  reply_to_review: write("Reply to a review", false, false, true),
  create_community_post: write("Create a community post", false, false, true),
  send_direct_message: write("Send a direct message", false, false, true),
  mark_messages_read: write("Mark messages read", false, true, false),

  update_order_address: write("Update an order address", true, true, false),
  send_shipping_update: write("Send a shipping update", false, false, false),
  update_order_status: write("Update order status", true, true, false),
  cancel_subscription: write("Cancel a subscription", true, true, false),
  update_subscription: write("Update a subscription", true, true, false),

  set_relay_list: write("Set relay list", true, true, true),
  set_blossom_servers: write("Set media servers", true, true, true),
  set_cashu_mints: write("Set wallet mints", true, true, false),
  clear_failed_relay_publish: write(
    "Clear a failed publish",
    true,
    true,
    false
  ),
  retry_failed_relay_publish: write(
    "Retry a failed publish",
    false,
    false,
    true
  ),

  create_discount_code: write("Create a discount code", false, false, false),
  delete_discount_code: write("Delete a discount code", true, true, false),

  set_notification_email: write("Set notification email", true, true, false),
  create_email_flow: write("Create an email flow", false, false, false),
  update_email_flow: write("Update an email flow", true, true, false),
  delete_email_flow: write("Delete an email flow", true, true, false),
  toggle_email_flow: write("Turn an email flow on or off", true, true, false),
  set_email_popup: write("Set the email popup", true, true, false),
  enroll_in_email_flow: write("Enroll in an email flow", false, false, false),
  send_test_email: write("Send a test email", false, false, false),
  send_broadcast_email: write("Send a broadcast email", true, false, false),

  create_affiliate: write("Create an affiliate", false, false, false),
  update_affiliate: write("Update an affiliate", true, true, false),
  delete_affiliate: write("Delete an affiliate", true, true, false),
  regenerate_affiliate_invite_token: write(
    "Regenerate an affiliate invite",
    true,
    false,
    false
  ),
  set_affiliate_payouts_enabled: write(
    "Set affiliate payouts",
    true,
    true,
    false
  ),
  create_affiliate_code: write("Create an affiliate code", false, false, false),
  update_affiliate_code: write("Update an affiliate code", true, true, false),
  delete_affiliate_code: write("Delete an affiliate code", true, true, false),
  mark_affiliate_paid: write("Mark an affiliate paid", true, true, false),
  reverse_affiliate_referral: write(
    "Reverse an affiliate referral",
    true,
    false,
    false
  ),

  create_stripe_connect_account: write(
    "Create a payment account",
    false,
    false,
    false
  ),
  create_stripe_onboarding_link: write(
    "Create a payment onboarding link",
    false,
    false,
    false
  ),
};

export function annotationsFor(name: string): MarketplaceToolAnnotations {
  const annotations = TOOL_ANNOTATIONS[name];
  if (!annotations) {
    throw new Error(`Missing MCP tool annotations for ${name}`);
  }
  return annotations;
}
