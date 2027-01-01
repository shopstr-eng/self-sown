import { registerCheckout } from "@/mcp/tools/ucp";
import { registerCalendar } from "@/mcp/tools/calendar";
import type { NextApiRequest, NextApiResponse } from "next";
import { randomUUID } from "crypto";
import { z } from "zod/v4";
import type { ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ZodRawShapeCompat } from "@modelcontextprotocol/sdk/server/zod-compat.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "@/mcp/server";
import {
  extractBearerToken,
  validateApiKey,
  initializeApiKeysTable,
  isApiKeyOwnerProEntitled,
  MCP_PRO_REQUIRED_MESSAGE,
  ApiKeyRecord,
  canUseBuyerReadTools,
  canUsePurchaseTools,
  canUseSellerReadTools,
  canUseSellerWriteTools,
} from "@/utils/mcp/auth";
import { initializeOAuthTables } from "@/utils/oauth/store";
import { tokenAudienceAllowsRequest } from "@/utils/oauth/resource";
import { mcpProtectedResourceMetadataUrl } from "@/utils/oauth/resource";
import { recordRequest } from "@/utils/mcp/metrics";
import { registerWriteTools } from "@/mcp/tools/write-tools";
import { applyRateLimit, getRequestIp } from "@/utils/rate-limit";
import { applyMcpAcceptHeader } from "@/utils/api/mcp-accept";
import {
  MAX_ORDER_QUANTITY,
  MAX_SELECTED_BULK_UNITS,
} from "@/utils/ucp/order-limits";
import { type ToolCb } from "@/mcp/audit-log";
import { computeMcpRequestHash } from "@/utils/x402/request-binding";
import {
  encodePaymentSignatureHeader,
  type X402PaymentPayload,
} from "@/utils/x402/types";
import { registerX402Tools } from "@/mcp/tools/x402-tools";
import { registerTool } from "@/mcp/tools/register-tool";
import { profileFromRequestUrl, type McpProfile } from "@/mcp/openai-profile";
import { getSiteUrl } from "@/utils/site-url";
import { getInternalBaseUrl } from "@/utils/deployment-url";
import { internalHopHeaders } from "@/utils/internal-hop";

// MCP protocol entry — high per-IP cap for legitimate session traffic, with
// a tighter per-key cap so a single compromised credential cannot exhaust
// the connection pool.
const RATE_LIMIT = { limit: 600, windowMs: 60 * 1000 };
const PER_KEY_LIMIT = { limit: 300, windowMs: 60 * 1000 };
// Keyless initialize is public (the discovery documents advertise it), so it
// gets its own tighter budget plus a per-IP concurrent-session cap: without
// these, one source could retain a transport per initialize for the full
// 30-minute TTL (600 req/min would allow ~18k retained sessions per IP per
// window).
const UNAUTH_INIT_LIMIT = { limit: 30, windowMs: 60 * 1000 };
const MAX_UNAUTH_SESSIONS_PER_IP = 5;

let tablesReady = false;

async function ensureTables() {
  if (!tablesReady) {
    await initializeApiKeysTable();
    await initializeOAuthTables();
    tablesReady = true;
  }
}

const SESSION_TTL_MS = 30 * 60 * 1000;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

interface McpSession {
  transport: StreamableHTTPServerTransport;
  // Null for unauthenticated sessions (initialize handshake + public read
  // tools only, as advertised by /.well-known/mcp.json).
  apiKey: ApiKeyRecord | null;
  createdAt: number;
  lastActivityAt: number;
  // Set on keyless sessions so the per-IP concurrency cap can be enforced.
  anonIp?: string;
  // OpenAI sessions are opened on /api/mcp/openai and must stay on that
  // profile so a later request cannot pick up the public fee tools.
  profile: McpProfile;
}

const sessions = new Map<string, McpSession>();
const anonSessionIdsByIp = new Map<string, Set<string>>();

// Removes a session from every index (the main map plus the per-IP anonymous
// index) and closes its transport. All teardown paths go through here.
function dropSession(sessionId: string) {
  const session = sessions.get(sessionId);
  if (!session) return;
  try {
    // Fire-and-forget teardown: close() settles independently and a rejection
    // here must not escape dropSession.
    void session.transport.close?.();
  } catch {}
  sessions.delete(sessionId);
  if (session.anonIp) {
    const ids = anonSessionIdsByIp.get(session.anonIp);
    if (ids) {
      ids.delete(sessionId);
      if (ids.size === 0) anonSessionIdsByIp.delete(session.anonIp);
    }
  }
}

function rejectSessionMismatch(res: NextApiResponse) {
  return res.status(403).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Session belongs to a different API key" },
    id: null,
  });
}

function evictIfExpired(sessionId: string, session: McpSession): boolean {
  if (Date.now() - session.lastActivityAt > SESSION_TTL_MS) {
    dropSession(sessionId);
    return true;
  }
  return false;
}

// Unref'd so importing this module (e.g. in tests) never holds the process
// open; a running server has plenty of other handles keeping it alive.
// (DOM typings type setInterval as returning a number, hence the cast.)
const sessionSweeper = setInterval(() => {
  const now = Date.now();
  for (const [sid, session] of sessions) {
    if (now - session.lastActivityAt > SESSION_TTL_MS) {
      dropSession(sid);
    }
  }
}, SWEEP_INTERVAL_MS);
(sessionSweeper as unknown as { unref?: () => void }).unref?.();

export const config = {
  api: {
    bodyParser: true,
  },
};

// Exported for tests (pagination schema bounds) — registration still only
// happens per-session in the handler below.
export function registerPurchaseTools(
  server: ReturnType<typeof createMcpServer>,
  apiKey: ApiKeyRecord,
  token: string
) {
  const baseUrl = getInternalBaseUrl();
  const auditContext = { apiKeyId: apiKey.id, pubkey: apiKey.pubkey };
  function reg<Args extends ZodRawShapeCompat>(
    name: string,
    description: string,
    schema: Args,
    cb: ToolCallback<Args>
  ) {
    return registerTool(
      server,
      name,
      description,
      schema,
      cb as ToolCb,
      auditContext
    );
  }

  function permissionError(kind: "purchase" | "seller" = "purchase") {
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            error:
              kind === "seller"
                ? "Insufficient permissions. This action requires a seller API key."
                : "Insufficient permissions. This action requires a shopping API key or a seller key with purchase access.",
          }),
        },
      ],
      isError: true,
    };
  }

  reg(
    "create_order",
    "Place an order for a product. Supports stripe (confirm with Stripe), fiat (pay externally), lightning (Bitcoin Lightning invoice) or cashu (ecash tokens). Supports selecting product specifications (size, volume, weight, bulk bundle) and providing a shipping address. To start a recurring Subscribe & Save order, pass subscriptionFrequency (only for products that offer subscriptions); recurring orders are billed via Stripe regardless of the chosen Bitcoin paymentMethod. Requires a shopping or seller API key.",
    {
      productId: z.string().describe("The product event ID to purchase"),
      // Bounded like limit/offset below: quantity multiplies unit price into
      // invoice/order amounts, so an absurd agent-supplied value must be
      // rejected by the schema before it reaches the order flow. The bound
      // comes from utils/ucp/order-limits.ts, the same constant the order
      // service enforces server-side for direct REST callers.
      quantity: z
        .number()
        .int()
        .min(1)
        .max(MAX_ORDER_QUANTITY)
        .optional()
        .describe(`Quantity to order (default 1, max ${MAX_ORDER_QUANTITY})`),
      selectedSize: z
        .string()
        .optional()
        .describe(
          "Selected size option (must match a size defined on the product)"
        ),
      selectedVolume: z
        .string()
        .optional()
        .describe(
          "Selected volume/variant option (must match a volume defined on the product). Overrides base price."
        ),
      selectedWeight: z
        .string()
        .optional()
        .describe(
          "Selected weight option (must match a weight defined on the product, e.g. '1 oz', '1 lb'). Overrides base price."
        ),
      selectedBulkUnits: z
        .number()
        .int()
        .min(1)
        .max(MAX_SELECTED_BULK_UNITS)
        .optional()
        .describe(
          `Selected bulk/bundle tier (number of units, max ${MAX_SELECTED_BULK_UNITS}). Must match a bulk tier defined on the product.`
        ),
      shippingAddress: z
        .object({
          name: z.string().describe("Recipient name"),
          address: z.string().describe("Street address"),
          unit: z.string().optional().describe("Apartment/unit number"),
          city: z.string().describe("City"),
          postalCode: z.string().describe("Postal/ZIP code"),
          stateProvince: z.string().describe("State or province"),
          country: z.string().describe("Country"),
        })
        .optional()
        .describe("Shipping address for physical goods"),
      discountCode: z.string().optional().describe("Optional discount code"),
      buyerEmail: z
        .string()
        .optional()
        .describe(
          "Buyer email for order confirmation. Required when starting a recurring subscription (subscriptionFrequency)."
        ),
      fiatMethod: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .optional()
        .describe("Seller manual payment option for fiat"),
      paymentMethod: z
        .enum(["lightning", "cashu", "stripe", "fiat"])
        .optional()
        .describe(
          "Payment method: lightning (default, Bitcoin Lightning invoice), cashu (ecash tokens), stripe or fiat"
        ),
      mintUrl: z
        .string()
        .optional()
        .describe(
          "Cashu mint URL for Lightning invoice generation (optional, defaults to minibits mint)"
        ),
      cashuToken: z
        .string()
        .optional()
        .describe("Serialized Cashu token string for cashu payment method"),
      subscriptionFrequency: z
        .string()
        .optional()
        .describe(
          "Start a recurring Subscribe & Save order at this frequency (e.g. 'weekly', 'every_2_weeks', 'monthly', 'every_2_months', 'quarterly'). Only valid for products that offer subscriptions and only one of the seller-defined frequencies. Recurring orders are billed via Stripe and return a Stripe clientSecret to confirm the first payment."
        ),
    },
    async (
      {
        productId,
        quantity,
        selectedSize,
        selectedVolume,
        selectedWeight,
        selectedBulkUnits,
        shippingAddress,
        discountCode,
        buyerEmail,
        fiatMethod,
        paymentMethod,
        mintUrl,
        cashuToken,
        subscriptionFrequency,
      },
      extra
    ) => {
      const startTime = Date.now();
      if (!canUsePurchaseTools(apiKey)) return permissionError();

      try {
        // x402 mcp:1 request binding, computed from the tools/call params and
        // handed to the REST route over the loopback trust channel (the route
        // honors these headers only from loopback). No _meta member is bound:
        // none of them affect the purchased operation.
        const toolArgs: Record<string, unknown> = {};
        for (const [key, value] of Object.entries({
          productId,
          quantity,
          selectedSize,
          selectedVolume,
          selectedWeight,
          selectedBulkUnits,
          shippingAddress,
          discountCode,
          buyerEmail,
          fiatMethod,
          paymentMethod,
          mintUrl,
          cashuToken,
          subscriptionFrequency,
        })) {
          if (value !== undefined) toolArgs[key] = value;
        }
        const meta = (extra as any)?._meta as
          | Record<string, unknown>
          | undefined;
        const { requestHash, params: bindingParams } = computeMcpRequestHash({
          server: `${getSiteUrl()}/api/mcp`,
          toolName: "create_order",
          args: toolArgs,
          meta,
          boundMetadata: [],
        });

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-x402-profile": "mcp:1",
          "x-x402-request-hash": requestHash,
          "x-x402-profile-params": JSON.stringify(bindingParams),
          ...internalHopHeaders(),
        };
        // A client that already holds a paid invoice for a previous challenge
        // settles by re-calling this tool with the x402 payment payload in
        // params._meta["x402/payment"] (payload object or base64 string).
        const x402Payment = meta?.["x402/payment"];
        if (x402Payment) {
          headers["payment-signature"] =
            typeof x402Payment === "string"
              ? x402Payment
              : encodePaymentSignatureHeader(x402Payment as X402PaymentPayload);
        }

        const orderRes = await fetch(`${baseUrl}/api/mcp/create-order`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            productId,
            quantity: quantity || 1,
            selectedSize,
            selectedVolume,
            selectedWeight,
            selectedBulkUnits,
            shippingAddress,
            discountCode,
            buyerEmail,
            fiatMethod,
            paymentMethod: subscriptionFrequency
              ? "stripe"
              : paymentMethod || "lightning",
            mintUrl,
            cashuToken,
            subscriptionFrequency,
          }),
        });
        const data = await orderRes.json();
        data._meta = {
          responseTimeMs: Date.now() - startTime,
          dataSource: "live",
        };
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(data, null, 2) },
          ],
          isError: !data.success && !data.status,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to create order",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: {
                  responseTimeMs: Date.now() - startTime,
                  dataSource: "live",
                },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  // Buyer-side x402 tooling (pay any HTTP 402 lnbtc challenge, including
  // this marketplace's own, from the stored Cashu wallet).
  registerCheckout(server, apiKey, token);
  registerX402Tools(reg, apiKey);

  reg(
    "get_order_status",
    "Check the status of an existing order. Buyers can read their purchases. Sales require a seller key with order access. Requires a shopping or seller API key.",
    {
      orderId: z.string().describe("The order ID to check"),
    },
    async ({ orderId }) => {
      const startTime = Date.now();
      if (!canUseBuyerReadTools(apiKey)) return permissionError();

      try {
        const orderRes = await fetch(
          `${baseUrl}/api/mcp/create-order?orderId=${encodeURIComponent(orderId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await orderRes.json();
        data._meta = {
          responseTimeMs: Date.now() - startTime,
          dataSource: "live",
          resultCount: 1,
        };
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(data, null, 2) },
          ],
          isError: !data.success,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to get order status",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: {
                  responseTimeMs: Date.now() - startTime,
                  dataSource: "live",
                },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  reg(
    "list_orders",
    "List your orders. Requires a shopping or seller API key.",
    {
      // Bounded like the REST list route (handleListOrders in
      // create-order.ts): an unbounded LIMIT lets one call scan/serialize the
      // whole mcp_orders table, and a negative offset is meaningless input.
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Maximum number of orders to return (default 50, max 100)"),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Offset for pagination (default 0)"),
    },
    async ({ limit, offset }) => {
      const startTime = Date.now();
      if (!canUseBuyerReadTools(apiKey)) return permissionError();

      try {
        const l = limit || 50;
        const o = offset || 0;
        const orderRes = await fetch(
          `${baseUrl}/api/mcp/create-order?limit=${l}&offset=${o}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await orderRes.json();
        data._meta = {
          responseTimeMs: Date.now() - startTime,
          dataSource: "live",
          resultCount: data.orders?.length || 0,
        };
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(data, null, 2) },
          ],
          isError: !data.success,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to list orders",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: {
                  responseTimeMs: Date.now() - startTime,
                  dataSource: "live",
                },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  reg(
    "verify_payment",
    "Verify the payment status of a Lightning invoice for an order. Use after paying a Lightning invoice to confirm the order. Requires a shopping or seller API key.",
    {
      orderId: z.string().describe("The order ID to verify payment for"),
    },
    async ({ orderId }) => {
      const startTime = Date.now();
      if (!canUsePurchaseTools(apiKey)) return permissionError();

      try {
        const verifyRes = await fetch(`${baseUrl}/api/mcp/verify-payment`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ orderId }),
        });
        const data = await verifyRes.json();
        data._meta = {
          responseTimeMs: Date.now() - startTime,
          dataSource: "live",
        };
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(data, null, 2) },
          ],
          isError: !data.success,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to verify payment",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: {
                  responseTimeMs: Date.now() - startTime,
                  dataSource: "live",
                },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  reg(
    "get_payment_methods",
    "Get available payment methods for a specific seller. Lists Bitcoin options, connected Stripe and manual fiat options with seller discounts. Checkout validates eligibility.",
    {
      sellerPubkey: z.string().describe("The seller's public key (hex)"),
    },
    async ({ sellerPubkey }) => {
      const startTime = Date.now();

      try {
        const { fetchAllProfilesFromDb, getStripeConnectAccount } =
          await import("@/utils/db/db-service");
        const profiles = await fetchAllProfilesFromDb();
        const { pickLatestSellerProfileEvent } =
          await import("@/mcp/tools/read-tools");
        const profile = pickLatestSellerProfileEvent(profiles, sellerPubkey);

        if (!profile) {
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  error: "Vendor not found",
                  _meta: {
                    responseTimeMs: Date.now() - startTime,
                    dataSource: "cached_db",
                  },
                }),
              },
            ],
            isError: true,
          };
        }

        let content: any = {};
        try {
          content = JSON.parse(profile.content);
        } catch {
          // Distinguish "parse failed" from "no discounts": on malformed
          // profile content we log and fall back to defaults (lud16/discounts
          // null) rather than silently reporting wrong payment metadata.
          console.warn(
            "MCP get_payment_methods: failed to parse profile content; " +
              "returning default payment metadata (lud16/discounts null)"
          );
        }

        const methods: any[] = [];

        methods.push({
          method: "lightning",
          available: true,
          description: "Pay with a Bitcoin Lightning invoice",
          lud16: content.lud16 || null,
        });

        methods.push({
          method: "cashu",
          available: true,
          description: "Pay with Cashu ecash tokens",
        });

        const stripe = await getStripeConnectAccount(sellerPubkey);
        if (stripe?.charges_enabled)
          methods.push({
            method: "stripe",
            available: true,
            description: "Confirm payment through Stripe",
          });
        if (Array.isArray(content.fiat_options) && content.fiat_options.length)
          methods.push({
            method: "fiat",
            available: true,
            options: content.fiat_options,
            description: "Pay the seller externally",
          });
        const discounts = content.paymentMethodDiscounts;
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  sellerPubkey,
                  sellerName: content.name || content.display_name || null,
                  paymentMethods: methods,
                  discounts:
                    discounts && Object.keys(discounts).length
                      ? discounts
                      : null,
                  _meta: {
                    responseTimeMs: Date.now() - startTime,
                    dataSource: "cached_db",
                    resultCount: methods.length,
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to get payment methods",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: {
                  responseTimeMs: Date.now() - startTime,
                  dataSource: "cached_db",
                },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );
  reg(
    "get_notifications",
    "Check for new activity: unread message count, recent orders as buyer, and recent orders as seller. Use this to detect new inquiries, order updates, and address changes that need attention.",
    {
      includeOrders: z
        .boolean()
        .optional()
        .describe("Include recent order summaries (default true)"),
      orderLimit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe(
          "Max number of recent orders to return (default 10, max 100)"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseBuyerReadTools(apiKey)) return permissionError();

      try {
        const { getUnreadMessageCount } = await import("@/utils/db/db-service");
        const { listMcpOrders, listMcpOrdersAsSeller, formatOrderForResponse } =
          await import("@/mcp/tools/purchase-tools");

        const unreadCount = await getUnreadMessageCount(apiKey.pubkey);

        const result: Record<string, any> = {
          unreadMessages: unreadCount,
        };

        if (params.includeOrders !== false) {
          const limit = params.orderLimit || 10;
          const buyerOrders = await listMcpOrders(apiKey.pubkey, limit);

          result.ordersAsBuyer = {
            total: buyerOrders.length,
            recent: buyerOrders.map(formatOrderForResponse),
          };

          const pendingBuyerOrders = buyerOrders.filter(
            (o) =>
              o.payment_status === "pending" || o.order_status === "pending"
          );

          result.actionRequired = {
            pendingPayments: pendingBuyerOrders.length,
            unreadMessages: unreadCount,
          };

          // Seller-side order data contains buyer PII (emails, shipping
          // addresses) — shopping keys must never receive it.
          if (canUseSellerReadTools(apiKey)) {
            const sellerOrders = await listMcpOrdersAsSeller(
              apiKey.pubkey,
              limit
            );

            result.ordersAsSeller = {
              total: sellerOrders.length,
              recent: sellerOrders.map(formatOrderForResponse),
            };

            const pendingSellerOrders = sellerOrders.filter(
              (o) =>
                o.order_status === "pending" || o.order_status === "confirmed"
            );

            result.actionRequired.ordersToFulfill = pendingSellerOrders.length;
          }
        }

        result._meta = {
          responseTimeMs: Date.now() - startTime,
          dataSource: "cached_db",
        };

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to get notifications",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: { responseTimeMs: Date.now() - startTime },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  reg(
    "get_shipping_label_status",
    "List your orders with shipping-label status: for each order, whether an outbound Shippo label has been purchased (with tracking + label URL when it has). Covers orders from agent/MCP checkout (the same orders list_seller_orders shows). Seller-scoped: only your own orders. Requires a seller API key.",
    {
      order_id: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe("Check a single order ID; omit to list recent orders"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Max number of orders to return (default 50, max 100)"),
      offset: z
        .number()
        .int()
        .min(0)
        .max(1_000_000)
        .optional()
        .describe("Offset for pagination (default 0)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerReadTools(apiKey)) return permissionError("seller");

      try {
        const { listSellerOrderLabelStatuses } =
          await import("@/utils/db/shipping-service");
        const rows = await listSellerOrderLabelStatuses(apiKey.pubkey, {
          orderId: params.order_id,
          limit: params.limit || 50,
          offset: params.offset || 0,
        });

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  orders: rows.map((row) => ({
                    orderId: row.order_id,
                    productTitle: row.product_title,
                    quantity: row.quantity,
                    paymentStatus: row.payment_status,
                    orderStatus: row.order_status,
                    createdAt: row.created_at,
                    hasShippingAddress: row.has_shipping_address,
                    labelStatus: row.label_id ? "purchased" : "not_purchased",
                    label: row.label_id
                      ? {
                          trackingCode: row.tracking_code,
                          trackingUrl: row.tracking_url,
                          labelUrl: row.label_url,
                          carrier: row.carrier,
                          service: row.service,
                          rateUsd: row.rate_usd,
                          purchasedAt: row.purchased_at,
                        }
                      : null,
                  })),
                  total: rows.length,
                  _meta: {
                    responseTimeMs: Date.now() - startTime,
                    dataSource: "db",
                    resultCount: rows.length,
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to get shipping label status",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: { responseTimeMs: Date.now() - startTime },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  reg(
    "list_seller_orders",
    "List orders where you are the seller. Shows incoming purchases from buyers with payment status, order status, quantities, and shipping addresses.",
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Max number of orders to return (default 50, max 100)"),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Offset for pagination (default 0)"),
      status: z
        .enum([
          "pending",
          "confirmed",
          "shipped",
          "delivered",
          "completed",
          "cancelled",
        ])
        .optional()
        .describe(
          "Filter by order status: pending, confirmed, shipped, delivered (also accepts completed), cancelled"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerReadTools(apiKey)) return permissionError("seller");

      try {
        const { listMcpOrdersAsSeller, formatOrderForResponse } =
          await import("@/mcp/tools/purchase-tools");

        const orders = await listMcpOrdersAsSeller(
          apiKey.pubkey,
          params.limit || 50,
          params.offset || 0,
          params.status
        );
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  orders: orders.map((order) => ({
                    ...formatOrderForResponse(order),
                    buyerPubkey: order.buyer_pubkey,
                  })),
                  total: orders.length,
                  _meta: {
                    responseTimeMs: Date.now() - startTime,
                    dataSource: "cached_db",
                    resultCount: orders.length,
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to list seller orders",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: { responseTimeMs: Date.now() - startTime },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );

  reg(
    "get_email_analytics",
    "Get performance analytics for all of your email flows (a Herd/Pro feature), including one-time sends. Returns per-flow and per-email totals: emails sent, unique opens and open rate, unique clicks and click-through rate, the most-clicked links, and conversion rate (orders attributed to the email). Seller-scoped: only your own flows are returned. Requires a seller API key.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerReadTools(apiKey)) return permissionError("seller");

      try {
        const { getEmailFlowStatsForSeller } =
          await import("@/utils/db/db-service");
        const flows = await getEmailFlowStatsForSeller(apiKey.pubkey);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  flows,
                  total: flows.length,
                  _meta: {
                    responseTimeMs: Date.now() - startTime,
                    dataSource: "cached_db",
                    resultCount: flows.length,
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to load email analytics",
                details:
                  error instanceof Error ? error.message : "Unknown error",
                _meta: { responseTimeMs: Date.now() - startTime },
              }),
            },
          ],
          isError: true,
        };
      }
    }
  );
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const requestStart = Date.now();

  if (!(await applyRateLimit(req, res, "mcp-protocol:ip", RATE_LIMIT))) {
    recordRequest(Date.now() - requestStart, false);
    return;
  }

  await ensureTables();

  // Authentication is OPTIONAL for the protocol handshake: an agent must be
  // able to initialize a session, list tools/resources, and call the public
  // read tools without a key — /.well-known/mcp.json advertises exactly that.
  // A presented-but-invalid key still hard-fails, and purchase/write tools
  // are only registered on sessions bound to a valid key.
  const token = extractBearerToken(req);
  let apiKey: ApiKeyRecord | null = null;
  if (token) {
    apiKey = await validateApiKey(token);
    if (!apiKey) {
      recordRequest(Date.now() - requestStart, false);
      res.setHeader(
        "WWW-Authenticate",
        `Bearer resource_metadata="${mcpProtectedResourceMetadataUrl(req.headers.host, req.url)}", scope="buyer:read buyer:checkout"`
      );
      return res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Invalid or revoked API key" },
        id: null,
      });
    }

    if (
      apiKey.oauth_resource &&
      !tokenAudienceAllowsRequest(apiKey.oauth_resource, req.headers.host)
    ) {
      recordRequest(Date.now() - requestStart, false);
      res.setHeader(
        "WWW-Authenticate",
        `Bearer error="invalid_token", resource_metadata="${mcpProtectedResourceMetadataUrl(req.headers.host, req.url)}"`
      );
      return res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Access token was not issued for this MCP resource",
        },
        id: null,
      });
    }

    // Seller-keyed MCP usage is Pro-only: reject seller keys whose owner is
    // no longer entitled so access tracks the membership lifecycle even for
    // keys minted while the seller was on Pro. Shopping keys are free for
    // every pubkey and skip this check entirely.
    if (
      apiKey.audience !== "shopping" &&
      !(await isApiKeyOwnerProEntitled(apiKey))
    ) {
      recordRequest(Date.now() - requestStart, false);
      return res.status(403).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: MCP_PRO_REQUIRED_MESSAGE },
        id: null,
      });
    }

    if (
      !(await applyRateLimit(
        req,
        res,
        "mcp-protocol:key",
        PER_KEY_LIMIT,
        String(apiKey.id)
      ))
    ) {
      recordRequest(Date.now() - requestStart, false);
      return;
    }
  }

  res.setHeader("X-Response-Time-Start", requestStart.toString());

  const originalEnd = res.end.bind(res);
  (res as any).end = function (...args: any[]) {
    const durationMs = Date.now() - requestStart;
    res.setHeader("X-Response-Time", `${durationMs}ms`);
    recordRequest(durationMs, res.statusCode < 400, req.body?.method);
    return originalEnd(...args);
  };

  if (req.method === "POST") {
    // Naive agent clients (and readiness scanners) often POST initialize with
    // Accept: application/json, *\/*, or no Accept at all; the SDK transport
    // hard-fails those with 406 before the handshake starts. Default to the
    // full Streamable-HTTP accept set — spec-compliant clients that send both
    // types pass through unchanged.
    applyMcpAcceptHeader(req);

    // Vercel isolates do not share the in-memory session map. Stateless
    // Streamable HTTP (no session id) lets any instance handle the next call.
    if (process.env.VERCEL) {
      const transport = new StreamableHTTPServerTransport({
        enableJsonResponse: true,
        sessionIdGenerator: undefined,
      });
      const server = createMcpServer(
        {
          ...(apiKey
            ? {
                apiKeyId: apiKey.id,
                pubkey: apiKey.pubkey,
                audience: apiKey.audience,
              }
            : {}),
          clientIp: getRequestIp(req),
        },
        { profile: profileFromRequestUrl(req.url) }
      );
      registerCalendar(server, apiKey ?? undefined);
      if (apiKey && token) {
        registerPurchaseTools(server, apiKey, token);
        if (canUseSellerWriteTools(apiKey)) {
          registerWriteTools(server, apiKey);
        }
      }
      await server.connect(transport);
      await transport.handleRequest(req as any, res as any, req.body);
      return;
    }

    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      if (evictIfExpired(sessionId, session)) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session expired" },
          id: null,
        });
      }
      if ((session.apiKey?.id ?? null) !== (apiKey?.id ?? null))
        return rejectSessionMismatch(res);
      if (session.profile !== profileFromRequestUrl(req.url)) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session not found" },
          id: null,
        });
      }
      session.lastActivityAt = Date.now();
      await session.transport.handleRequest(req as any, res as any, req.body);
      return;
    }

    const body = req.body;
    const isInitialize =
      body && !Array.isArray(body) && body.method === "initialize";

    // Some clients send a bare initialize with no params; fill in the
    // protocol-mandated shape rather than failing the handshake on a
    // technicality.
    if (
      isInitialize &&
      (typeof body.params !== "object" || body.params === null)
    ) {
      body.params = {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "unknown", version: "0" },
      };
    }

    if (isInitialize || !sessionId) {
      // Keyless initialize is public, so admission is rate-limited AND
      // concurrency-capped per IP (keyed sessions are already bounded by the
      // per-key limit and the Pro gate). The pending slot is reserved
      // SYNCHRONOUSLY, before any await, so parallel initializes from one IP
      // can't all observe a sub-cap count; it is released on every failure
      // path and swapped for the real session id in onsessioninitialized.
      // Responses written here pass through the res.end metrics wrapper.
      let anonIp: string | undefined;
      let pendingSlotId: string | undefined;
      if (!apiKey && isInitialize) {
        anonIp = getRequestIp(req);
        pendingSlotId = `pending:${randomUUID()}`;
        const ids = anonSessionIdsByIp.get(anonIp) ?? new Set<string>();
        ids.add(pendingSlotId);
        anonSessionIdsByIp.set(anonIp, ids);
      }
      const releasePendingSlot = () => {
        if (!anonIp || !pendingSlotId) return;
        const ids = anonSessionIdsByIp.get(anonIp);
        if (ids) {
          ids.delete(pendingSlotId);
          if (ids.size === 0) anonSessionIdsByIp.delete(anonIp);
        }
        pendingSlotId = undefined;
      };
      if (anonIp && pendingSlotId) {
        if (anonSessionIdsByIp.get(anonIp)!.size > MAX_UNAUTH_SESSIONS_PER_IP) {
          releasePendingSlot();
          // REST error shape, matching applyRateLimit's 429 contract
          // (components.responses.RateLimited in openapi.json).
          res.setHeader("Retry-After", "60");
          return res.status(429).json({
            error:
              "Too many active unauthenticated sessions. Reuse an existing mcp-session-id or wait for one to expire.",
            code: "rate_limited",
            retryAfterSeconds: 60,
          });
        }
        if (
          !(await applyRateLimit(
            req,
            res,
            "mcp-protocol:anon-init",
            UNAUTH_INIT_LIMIT
          ))
        ) {
          releasePendingSlot();
          return;
        }
      }
      const transport = new StreamableHTTPServerTransport({
        // Respond with plain JSON (not an SSE envelope) for request/response
        // patterns so naive agents/scanners can JSON.parse the handshake —
        // normalizeMcpAcceptHeader handles the SDK's both-types Accept
        // validation; this handles the response side. Spec-compliant SSE
        // clients are unaffected (the server MAY choose JSON).
        enableJsonResponse: true,
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sid) => {
          const now = Date.now();
          sessions.set(sid, {
            transport,
            apiKey,
            createdAt: now,
            lastActivityAt: now,
            profile: profileFromRequestUrl(req.url),
            ...(anonIp ? { anonIp } : {}),
          });
          if (anonIp) {
            const ids = anonSessionIdsByIp.get(anonIp) ?? new Set<string>();
            // Swap the pending reservation for the real session id.
            if (pendingSlotId) ids.delete(pendingSlotId);
            ids.add(sid);
            anonSessionIdsByIp.set(anonIp, ids);
          }
        },
      });

      // Unauthenticated sessions (no Bearer key) get the public read tools,
      // docs resources/prompts, and report_issue; purchase/write tools
      // require a valid key.
      const server = createMcpServer(
        {
          ...(apiKey
            ? {
                apiKeyId: apiKey.id,
                pubkey: apiKey.pubkey,
                audience: apiKey.audience,
              }
            : {}),
          clientIp: getRequestIp(req),
        },
        { profile: profileFromRequestUrl(req.url) }
      );
      registerCalendar(server, apiKey ?? undefined);
      if (apiKey && token) {
        registerPurchaseTools(server, apiKey, token);
        if (canUseSellerWriteTools(apiKey)) {
          registerWriteTools(server, apiKey);
        }
      }

      try {
        await server.connect(transport);
        await transport.handleRequest(req as any, res as any, req.body);
      } catch (err) {
        // Initialization never completed — release the reserved slot so a
        // failed handshake can't permanently count against the IP's cap.
        releasePendingSlot();
        throw err;
      }
      return;
    }

    return res.status(400).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Bad Request: No valid session ID provided",
      },
      id: null,
    });
  }

  if (req.method === "GET") {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      if (evictIfExpired(sessionId, session)) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session expired" },
          id: null,
        });
      }
      if ((session.apiKey?.id ?? null) !== (apiKey?.id ?? null))
        return rejectSessionMismatch(res);
      if (session.profile !== profileFromRequestUrl(req.url)) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session not found" },
          id: null,
        });
      }
      session.lastActivityAt = Date.now();
      await session.transport.handleRequest(req as any, res as any);
      return;
    }
    // Streamable HTTP spec: a GET without a valid session is not a usable
    // standalone SSE stream, so the spec-blessed answer is 405 — not a 400
    // that readyness scanners misread as a failed protocol handshake.
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message:
          "Method Not Allowed: standalone GET SSE streams are not supported without a valid Mcp-Session-Id. POST an initialize request to open a session.",
      },
      id: null,
    });
  }

  if (req.method === "DELETE") {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      if (evictIfExpired(sessionId, session)) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session expired" },
          id: null,
        });
      }
      if ((session.apiKey?.id ?? null) !== (apiKey?.id ?? null))
        return rejectSessionMismatch(res);
      if (session.profile !== profileFromRequestUrl(req.url)) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session not found" },
          id: null,
        });
      }
      await session.transport.handleRequest(req as any, res as any);
      dropSession(sessionId);
      return;
    }
    return res.status(404).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Session not found" },
      id: null,
    });
  }

  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed" },
    id: null,
  });
}
