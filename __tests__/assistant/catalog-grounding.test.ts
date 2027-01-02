/** @jest-environment node */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerReadTools } from "@/mcp/tools/read-tools";
import { McpLoopbackClient } from "@/utils/assistant/mcp-client";
import { runBuyerAssistant, runSellerAssistant } from "@/utils/assistant/agent";
import { getLlmClient } from "@/utils/assistant/llm";
import {
  fetchAllProductsPageFromDb,
  fetchLatestProductByIdFromDb,
  fetchProductsByPubkeyPageFromDb,
  getAuthedSellerPubkeys,
} from "@/utils/db/db-service";

jest.mock("@/utils/assistant/llm", () => ({
  getLlmClient: jest.fn(),
  llmModel: () => "test-model",
}));
jest.mock("@/utils/db/db-service", () => ({
  fetchAllProductsPageFromDb: jest.fn(),
  fetchLatestProductByIdFromDb: jest.fn(),
  fetchProductsByPubkeyPageFromDb: jest.fn(),
  getAuthedSellerPubkeys: jest.fn(),
}));
const seller = "a".repeat(64),
  other = "b".repeat(64);
const listing = (
  title: string,
  pubkey = seller,
  price = "10",
  currency = "USD"
) => ({
  kind: 30402,
  pubkey,
  id: title,
  created_at: 1,
  content: "",
  sig: "",
  tags: [
    ["title", title],
    ["t", title],
    ["t", "SelfSown"],
    ["price", price, currency],
    ["image", "https://example.com/image.jpg"],
  ],
});
const client = new Client({ name: "sprout", version: "1" });
const server = new McpServer({ name: "test", version: "1" });
const create = jest.fn();
beforeAll(async () => {
  registerReadTools(server, { pubkey: other });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  // Exercise the actual loopback request metadata through the SDK.
  jest.spyOn(global, "fetch").mockImplementation(async (_, init) => {
    const { method, params } = JSON.parse(String(init?.body));
    const result =
      method === "tools/list"
        ? await client.listTools()
        : await client.callTool(params);
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  });
});
afterAll(async () => {
  jest.restoreAllMocks();
  await client.close();
  await server.close();
});
beforeEach(() => {
  jest.mocked(getLlmClient).mockResolvedValue({
    chat: { completions: { create } },
  } as never);
  create.mockReset().mockResolvedValue({
    choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
  });
  jest.mocked(getAuthedSellerPubkeys).mockResolvedValue([seller]);
  const hidden = listing("hidden");
  hidden.tags.push(["l", "warning", "content-warning"]);
  const missing = listing("no picture");
  missing.tags.pop();
  jest
    .mocked(fetchAllProductsPageFromDb)
    .mockImplementation(async (_, offset) =>
      offset
        ? {
            events: [
              listing("honey"),
              listing("bread", other),
              hidden,
              missing,
              listing("cheap", seller, "0.50"),
              listing("no currency", seller, "5", ""),
            ],
            nextOffset: null,
          }
        : { events: [], nextOffset: 500 }
    );
  jest.mocked(fetchProductsByPubkeyPageFromDb).mockResolvedValue({
    events: [listing("bread", other), listing("honey")],
    nextOffset: null,
  });
  jest
    .mocked(fetchLatestProductByIdFromDb)
    .mockImplementation(async (id: string) => {
      if (id === "bread") return listing("bread", other) as never;
      if (id === "honey") return listing("honey") as never;
      return null;
    });
});
const messages = [{ role: "user" as const, content: "What is sold here?" }];
it("grounds a first answer in grid-visible products even without a model lookup", async () => {
  const mcp = new McpLoopbackClient();
  await runBuyerAssistant({ mcp, messages, stallPubkey: null, shopName: null });
  const sample = JSON.parse(create.mock.calls[0][0].messages.at(-1).content);
  expect(sample.products.map((p: { title: string }) => p.title)).toEqual([
    "honey",
  ]);
  expect(
    JSON.parse((await mcp.callTool("get_categories", {})).text).categories
  ).toEqual([{ name: "honey", count: 1 }]);
  expect(
    (await mcp.callTool("get_product_details", { productId: "bread" })).isError
  ).toBe(true);
  jest
    .mocked(getAuthedSellerPubkeys)
    .mockRejectedValueOnce(new Error("offline"));
  expect((await mcp.callTool("search_products", {})).isError).toBe(true);
});
it("separates stall categories, seller inventory and explicit marketplace searches", async () => {
  const shop = new McpLoopbackClient(undefined, other);
  expect(
    JSON.parse((await shop.callTool("get_categories", {})).text).categories
  ).toEqual([{ name: "bread", count: 1 }]);
  const mcp = new McpLoopbackClient("fixture", "owner");
  await runSellerAssistant({ mcp, messages, pubkey: other, canWrite: false });
  const sample = JSON.parse(create.mock.calls[0][0].messages.at(-1).content);
  expect(sample.products.map((p: { title: string }) => p.title)).toEqual([
    "bread",
  ]);
  expect(
    JSON.parse((await mcp.callTool("search_marketplace", {})).text).products[0]
      .title
  ).toBe("honey");
});
