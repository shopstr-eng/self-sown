import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  MAX_ORDER_QUANTITY,
  MAX_SELECTED_BULK_UNITS,
} from "@/utils/ucp/order-limits";
import { canUsePurchaseTools, type ApiKeyRecord } from "@/utils/mcp/auth";
import type { ToolContext } from "../audit-log";
import { registerTool } from "./register-tool";
import { getInternalBaseUrl } from "@/utils/deployment-url";

const field = z.string().trim().min(1).max(256);
const paging = {
  offset: z.int().nonnegative().optional(),
  cursor: z.string().min(1).max(16384).optional(),
};
const session = { sessionId: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/) };
const payment = {
  paymentMethod: z.enum(["stripe", "lightning", "cashu", "fiat"]).optional(),
  buyerEmail: z.email().max(254).optional(),
  fiatMethod: field.optional(),
  discountCode: field.optional(),
  mintUrl: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .optional(),
  cashuToken: z.string().min(1).max(500000).optional(),
  shippingAddress: z.record(z.string().max(64), z.string().max(512)).optional(),
};
function message(data: unknown, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(data) }], isError };
}
// Fixed internal routes only. Route auth, session ownership and payment state
// stay authoritative; never replay a failed POST or forward across redirects.
async function forward(
  path: string,
  params: Record<string, unknown>,
  token?: string,
  post = false
) {
  const url = new URL(`/api/ucp/${path}`, getInternalBaseUrl());
  if (!post)
    for (const [k, v] of Object.entries(params))
      if (v !== undefined) url.searchParams.set(k, String(v));
  try {
    const response = await fetch(url.href, {
      method: post ? "POST" : "GET",
      redirect: "error",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(post ? { "Content-Type": "application/json" } : {}),
      },
      body: post ? JSON.stringify(params) : undefined,
    });
    return message(await response.json(), !response.ok);
  } catch {
    return message(
      { error: "UCP request failed. Check session state before retrying." },
      true
    );
  }
}
export function registerCatalog(server: McpServer, context?: ToolContext) {
  registerTool(
    server,
    "catalog_search",
    "Search the UCP catalog including availability and variant identifiers. Reuse filters with the returned cursor.",
    {
      q: field.optional(),
      category: field.optional(),
      seller: field.optional(),
      location: field.optional(),
      availability: z.enum(["in_stock", "out_of_stock"]).optional(),
      limit: z.int().min(1).max(200).optional(),
      ...paging,
    },
    (args) => forward("catalog/search", args),
    context
  );
  registerTool(
    server,
    "catalog_lookup",
    "Get a UCP item with variants by event id, or seller pubkey with slug or d tag.",
    {
      id: field.optional(),
      pubkey: field.optional(),
      slug: field.optional(),
      d: field.optional(),
    },
    (args) =>
      args.id || (args.pubkey && (args.d || args.slug))
        ? forward("catalog/lookup", args)
        : message({ error: "Provide id or pubkey with slug or d." }, true),
    context
  );
}
export function registerCheckout(
  server: McpServer,
  key: ApiKeyRecord,
  token: string
) {
  const root = "checkout/sessions";
  const context = {
    apiKeyId: key.id,
    pubkey: key.pubkey,
    audience: key.audience,
  };
  function add(
    name: string,
    description: string,
    schema: z.ZodRawShape,
    post = false,
    suffix = ""
  ) {
    registerTool(
      server,
      "checkout_" + name,
      description,
      schema,
      ({ sessionId, ...args }) => {
        if (!canUsePurchaseTools(key))
          return message({ error: "Purchase access required." }, true);
        return forward(
          root + (sessionId ? "/" + sessionId + suffix : ""),
          args,
          token,
          post
        );
      },
      context
    );
  }
  add(
    "create",
    "Create a UCP checkout. Default Stripe; follow returned payment instructions and obtain buyer approval before payment.",
    {
      ...payment,
      productId: field,
      variantId: z.string().min(1).max(4096).optional(),
      quantity: z.int().min(1).max(MAX_ORDER_QUANTITY).optional(),
      selectedSize: field.optional(),
      selectedWeight: field.optional(),
      selectedVolume: field.optional(),
      selectedBulkUnits: z.int().min(1).max(MAX_SELECTED_BULK_UNITS).optional(),
      subscriptionFrequency: field.optional(),
    },
    true
  );
  add("list", "List checkout sessions for the current key.", {
    ...paging,
    limit: z.int().min(1).max(100).optional(),
  });
  add("status", "Inspect an owned checkout session.", session);
  add(
    "retry",
    "Retry an escalated checkout using the original key. Supply needed contact, address and payment details again.",
    { ...session, ...payment },
    true,
    "/retry"
  );
  add(
    "complete",
    "Verify and complete an owned session after payment.",
    session,
    true,
    "/complete"
  );
}
