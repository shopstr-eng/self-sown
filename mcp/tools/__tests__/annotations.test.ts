/** @jest-environment node */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "@/mcp/server";
import { registerCalendar } from "@/mcp/tools/calendar";
import { registerWriteTools } from "@/mcp/tools/write-tools";
import { TOOL_ANNOTATIONS } from "@/mcp/tools/annotations";
import { registerPurchaseTools } from "@/pages/api/mcp/index";
import type { ApiKeyRecord } from "@/utils/mcp/auth";

const seller = {
  id: 3,
  pubkey: "a".repeat(64),
  permissions: "full_access",
  audience: "seller",
} as ApiKeyRecord;

async function listAllTools() {
  const server = createMcpServer();
  registerCalendar(server, seller);
  registerPurchaseTools(server, seller, "fixture");
  registerWriteTools(server, seller);
  const client = new Client({ name: "annotations", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  const { tools } = await client.listTools();
  await client.close();
  await server.close();
  return tools;
}

describe("MCP tool annotations", () => {
  it("gives every registered tool a title and explicit hints", async () => {
    const tools = await listAllTools();
    expect(tools.length).toBeGreaterThan(20);
    const missing = tools.filter((tool) => {
      const hints = tool.annotations;
      return (
        !tool.title ||
        !hints?.title ||
        typeof hints.readOnlyHint !== "boolean" ||
        typeof hints.destructiveHint !== "boolean" ||
        typeof hints.openWorldHint !== "boolean"
      );
    });
    expect(missing.map((tool) => tool.name)).toEqual([]);
    expect(Object.keys(TOOL_ANNOTATIONS).sort()).toEqual(
      tools.map((tool) => tool.name).sort()
    );
  });

  it("marks public reads, membership, calendar, and report_issue honestly", async () => {
    const tools = await listAllTools();
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

    for (const name of [
      "search_map",
      "search_products",
      "catalog_search",
      "get_pricing",
      "estimate_fees",
    ]) {
      expect(byName[name]?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      });
    }

    expect(byName.get_membership_status?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(byName.stall_calendar?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
    expect(byName.report_issue?.annotations).toMatchObject({
      title: "Report an issue",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    });
    expect(byName.create_order?.annotations?.destructiveHint).toBe(true);
    expect(byName.update_product_listing?.annotations?.destructiveHint).toBe(
      true
    );
  });
});
