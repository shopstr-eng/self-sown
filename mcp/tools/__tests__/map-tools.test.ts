/** @jest-environment node */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "@/mcp/server";
import { registerMapTools } from "@/mcp/tools/map-tools";

jest.mock("@/utils/map/producer-map", () => {
  const actual = jest.requireActual("@/utils/map/producer-map");
  return {
    ...actual,
    searchMap: jest.fn(async (input: unknown) => ({
      query: input,
      producers: [
        {
          name: "Jumping Chicken Farm",
          location: "Washington",
          distanceMiles: 0,
          categories: ["Milk"],
          stallUrl: "https://self-sown.com/stall/jumping-chicken",
        },
      ],
      total: 1,
      mapUrl: "https://self-sown.com/map?location=Washington",
    })),
  };
});

describe("public map MCP tools", () => {
  it("registers search_map on the public server", async () => {
    const server = createMcpServer();
    const client = new Client({ name: "test", version: "0.0.1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const { tools } = await client.listTools();
    const search = tools.find((tool) => tool.name === "search_map");
    expect(search).toBeDefined();
    expect(search?.inputSchema.properties).toEqual(
      expect.objectContaining({
        location: expect.any(Object),
        lat: expect.any(Object),
        lng: expect.any(Object),
        radiusMiles: expect.any(Object),
        category: expect.any(Object),
        pickup: expect.any(Object),
        delivery: expect.any(Object),
      })
    );
    await client.close();
  });

  it("returns producer map results from the shared query", async () => {
    const server = new McpServer({ name: "test", version: "0.0.1" });
    registerMapTools(server);
    const client = new Client({ name: "test", version: "0.0.1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const result = await client.callTool({
      name: "search_map",
      arguments: { location: "Washington", category: "Milk" },
    });
    const body = JSON.parse(
      (result.content as Array<{ text: string }>)[0]!.text
    );
    expect(body.producers[0].stallUrl).toContain("/stall/");
    expect(body.producers[0].location).toBe("Washington");
    await client.close();
  });
});
