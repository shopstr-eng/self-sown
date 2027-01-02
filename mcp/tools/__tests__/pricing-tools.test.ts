/** @jest-environment node */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPricingTools } from "@/mcp/tools/pricing-tools";
import { createMcpServer } from "@/mcp/server";

async function clientFor(register: (server: McpServer) => void) {
  const server = new McpServer({ name: "test", version: "0.0.1" });
  register(server);
  const client = new Client({ name: "test", version: "0.0.1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  return client;
}

describe("public pricing MCP tools", () => {
  it("registers get_pricing and estimate_fees on the public server", async () => {
    const server = createMcpServer();
    const client = new Client({ name: "test", version: "0.0.1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining(["get_pricing", "estimate_fees"])
    );
    const estimate = tools.find((tool) => tool.name === "estimate_fees")!;
    expect(estimate.inputSchema.required).toEqual(
      expect.arrayContaining([
        "monthlySales",
        "orderCount",
        "averageOrderValue",
      ])
    );
    expect(estimate.inputSchema.properties).toHaveProperty("currentPlatform");
    const pricing = tools.find((tool) => tool.name === "get_pricing")!;
    expect(pricing.inputSchema.properties ?? {}).toEqual({});
    expect(pricing.description).toMatch(/plan names, prices/);
    expect(pricing.description).not.toMatch(/0%|best|official/i);
    expect(estimate.description).not.toMatch(/best|cheaper|save money/i);
    await client.close();
  });

  it("returns sourced pricing and a deterministic estimate", async () => {
    const client = await clientFor((server) => registerPricingTools(server));
    const pricing = await client.callTool({
      name: "get_pricing",
      arguments: {},
    });
    const pricingBody = JSON.parse(
      (pricing.content as Array<{ text: string }>)[0]!.text
    );
    expect(pricingBody.platformFee.percent).toBe(0);
    expect(pricingBody.lastUpdated).toBe("2027-01-01");
    expect(pricingBody.plans.map((plan: { id: string }) => plan.id)).toEqual([
      "free",
      "herd-monthly",
      "herd-annual",
      "wrangler",
    ]);
    expect(pricingBody.calculatorUrl).toContain("/tools/farm-fee-calculator");

    const estimate = await client.callTool({
      name: "estimate_fees",
      arguments: {
        monthlySales: 2000,
        orderCount: 40,
        averageOrderValue: 50,
        currentPlatform: "barn2door",
      },
    });
    const body = JSON.parse(
      (estimate.content as Array<{ text: string }>)[0]!.text
    );
    expect(body.selfSown[0].monthly.platformCents).toBe(0);
    expect(body.currentPlatform.id).toBe("barn2door");
    expect(body.calculatorUrl).toContain("monthlySales=2000");
    expect(body.calculatorUrl).toContain("currentPlatform=barn2door");
    expect(body.competitors[0].sources[0].href).toMatch(/^https:\/\//);
    expect(body.competitors[0].checked).toBe("2027-01-01");
    expect(
      body.competitors.find((row: { id: string }) => row.id === "barn2door")
        .monthlyPlatformRange
    ).toEqual({ minCents: 9900, maxCents: 29900 });
    await client.close();
  });

  it("rejects out-of-range estimate_fees inputs before computing", async () => {
    const client = await clientFor((server) => registerPricingTools(server));
    await expect(
      client.callTool({
        name: "estimate_fees",
        arguments: {
          monthlySales: -1,
          orderCount: 40,
          averageOrderValue: 50,
        },
      })
    ).resolves.toEqual(expect.objectContaining({ isError: true }));
    await client.close();
  });
});
