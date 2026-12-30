/** @jest-environment node */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "@/mcp/server";
import { registerMapTools } from "@/mcp/tools/map-tools";

jest.mock("@/utils/farm-map/agent-search", () => ({
  searchFarmMapForAgents: jest.fn(async () => ({
    listings: [
      {
        name: "Willow Creek Dairy",
        slug: "willow-creek-dairy",
        city: "Sacramento",
        region: "CA",
        products: ["dairy", "eggs"],
        farmUrl: "https://self-sown.com/farms/willow-creek-dairy",
        lat: 38.5816,
        lng: -121.4944,
      },
    ],
    total: 1,
    nextCursor: null,
    mapUrl: "https://self-sown.com/farms?product=dairy",
  })),
}));

jest.mock("@/utils/rate-limit", () => ({
  checkRateLimit: jest.fn(async () => ({
    ok: true,
    limit: 120,
    remaining: 119,
    resetAt: Date.now() + 60_000,
  })),
}));

describe("public farm map MCP tools", () => {
  it("registers search_map on the public server", async () => {
    const server = createMcpServer();
    const client = new Client({ name: "test", version: "0.0.1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const { tools } = await client.listTools();
    const search = tools.find((tool) => tool.name === "search_map");
    expect(search).toBeDefined();
    expect(search?.annotations?.readOnlyHint).toBe(true);
    expect(search?.inputSchema.properties).toEqual(
      expect.objectContaining({
        q: expect.any(Object),
        product: expect.any(Object),
        raw: expect.any(Object),
        regen: expect.any(Object),
        selfsown: expect.any(Object),
        location: expect.any(Object),
        dist: expect.any(Object),
      })
    );
    await client.close();
  });

  it("returns farm map results with /farms links", async () => {
    const server = new McpServer({ name: "test", version: "0.0.1" });
    registerMapTools(server);
    const client = new Client({ name: "test", version: "0.0.1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const result = await client.callTool({
      name: "search_map",
      arguments: { product: "dairy" },
    });
    const body = JSON.parse(
      (result.content as Array<{ text: string }>)[0]!.text
    );
    expect(body.listings[0].farmUrl).toContain("/farms/willow-creek-dairy");
    expect(body.listings[0].address).toBeUndefined();
    expect(body.listings[0].phone).toBeUndefined();
    await client.close();
  });
});
