/** @jest-environment node */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "@/mcp/server";
import { registerCalendar } from "@/mcp/tools/calendar";
import { registerWriteTools } from "@/mcp/tools/write-tools";
import { registerPurchaseTools } from "@/pages/api/mcp/index";
import type { ApiKeyRecord } from "@/utils/mcp/auth";

const seller = {
  id: 3,
  pubkey: "a".repeat(64),
  permissions: "full_access",
  audience: "seller",
} as ApiKeyRecord;
const client = new Client({ name: "contract", version: "1" });
beforeAll(async () => {
  const server = createMcpServer();
  registerCalendar(server, seller);
  registerPurchaseTools(server, seller, "fixture");
  registerWriteTools(server, seller);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
});
afterAll(async () => {
  await client.close();
});
it("pins every live operation, top-level parameter and required flag used by terminal clients", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(
    expect.arrayContaining([
      "catalog_search",
      "checkout_create",
      "create_order",
      "checkout_retry",
      "create_product_listing",
      "set_shop_profile",
      "list_seller_orders",
      "list_messages",
      "stall_calendar",
    ])
  );
  expect(
    tools
      .map(
        ({ name, inputSchema: s }) =>
          name +
          ": " +
          Object.keys(s.properties ?? {})
            .sort()
            .map((k) => k + (s.required?.includes(k) ? "!" : ""))
            .join(" ")
      )
      .sort()
  ).toMatchSnapshot();
});
it("does not describe the free storefront root product option as Pro-only", async () => {
  const { tools } = await client.listTools();
  const field = tools.find(({ name }) => name === "set_shop_profile")
    ?.inputSchema.properties?.storefrontLandingPageMode;

  expect(field).toBeDefined();
  expect(JSON.stringify(field)).not.toMatch(/Pro feature/i);
});
it.each(["checkout_create", "create_order"])(
  "forwards all supported selectors and manual payment fields: %s",
  async (name) => {
    const args = {
      productId: "event",
      quantity: 5,
      selectedBulkUnits: 3,
      selectedVolume: "L",
      selectedSize: "s",
      selectedWeight: "lb",
      discountCode: "code",
      buyerEmail: "guest@example.org",
      paymentMethod: "fiat",
      fiatMethod: "cash",
    };
    const fetcher = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(Response.json({ status: "payment_required" }));
    try {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).not.toBe(true);
      expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual(
        args
      );
    } finally {
      fetcher.mockRestore();
    }
  }
);
it("rejects invalid checkout input before contacting the service", async () => {
  const f = jest.spyOn(global, "fetch");
  try {
    for (const args of [
      { productId: "p", quantity: 0 },
      { productId: "p", paymentMethod: "invalid" },
    ])
      expect(
        (await client.callTool({ name: "checkout_create", arguments: args }))
          .isError
      ).toBe(true);
    expect(f).not.toHaveBeenCalled();
  } finally {
    f.mockRestore();
  }
});
