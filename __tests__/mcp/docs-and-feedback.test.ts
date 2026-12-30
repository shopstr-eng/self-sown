/** @jest-environment node */

import { readFileSync } from "fs";
import { join } from "path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "@/mcp/server";
import { SERVER_INSTRUCTIONS } from "@/mcp/agent-docs";

const insertAgentFeedback = jest.fn(async (_input: unknown) => ({ id: 42 }));
jest.mock("@/utils/mcp/agent-feedback", () => {
  const actual = jest.requireActual("@/utils/mcp/agent-feedback");
  return {
    ...actual,
    insertAgentFeedback: (input: unknown) => insertAgentFeedback(input),
  };
});

const checkRateLimit = jest.fn(
  async (_bucket: unknown, _key: unknown, _options: unknown) => ({
    ok: true,
    limit: 10,
    remaining: 9,
    resetAt: Date.now() + 60_000,
  })
);
jest.mock("@/utils/rate-limit", () => ({
  checkRateLimit: (bucket: unknown, key: unknown, options: unknown) =>
    checkRateLimit(bucket, key, options),
}));

async function connectClient() {
  const server = createMcpServer({ clientIp: "203.0.113.9" });
  const client = new Client({ name: "docs-test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  return { client, server };
}

describe("MCP docs, prompts, and feedback", () => {
  it("returns initialize instructions that point at resources and prompts", async () => {
    const { client, server } = await connectClient();
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    expect(client.getInstructions()).toContain("resources/list");
    expect(client.getInstructions()).toContain("prompts/list");
    expect(client.getInstructions()).toContain("report_issue");
    await client.close();
    await server.close();
  });

  it("lists skill and how-to resources generated from the public files", async () => {
    const { client, server } = await connectClient();
    const { resources } = await client.listResources();
    const uris = resources.map((resource) => resource.uri).sort();
    expect(uris).toEqual(
      expect.arrayContaining([
        "selfsown://catalog/products",
        "selfsown://docs/skill.md",
        "selfsown://docs/getting-started",
        "selfsown://docs/buyer-find-and-order",
        "selfsown://docs/seller-open-stall",
        "selfsown://docs/developer-auth",
      ])
    );

    const skill = await client.readResource({
      uri: "selfsown://docs/skill.md",
    });
    const skillText =
      skill.contents[0] && "text" in skill.contents[0]
        ? skill.contents[0].text
        : "";
    expect(skillText).toBe(
      readFileSync(join(process.cwd(), "public/skill.md"), "utf8")
    );
    expect(skillText).toContain("version: 2.4.0");

    const buyer = await client.readResource({
      uri: "selfsown://docs/buyer-find-and-order",
    });
    const buyerText =
      buyer.contents[0] && "text" in buyer.contents[0]
        ? buyer.contents[0].text
        : "";
    expect(buyerText).toBe(
      readFileSync(
        join(process.cwd(), "public/agent/buyer-find-and-order.md"),
        "utf8"
      )
    );

    await client.close();
    await server.close();
  });

  it("lists workflow prompts and returns the matching guide", async () => {
    const { client, server } = await connectClient();
    const { prompts } = await client.listPrompts();
    expect(prompts.map((prompt) => prompt.name).sort()).toEqual([
      "compare_platform_fees",
      "developer_auth",
      "find_and_order",
      "find_producers_near_me",
      "getting_started",
      "open_stall",
      "report_issue",
    ]);

    const prompt = await client.getPrompt({
      name: "find_and_order",
      arguments: { query: "eggs" },
    });
    const text =
      prompt.messages[0]?.content.type === "text"
        ? prompt.messages[0].content.text
        : "";
    expect(text).toContain("Buyer: find and order from a farm");
    expect(text).toContain("Search for: eggs");

    await client.close();
    await server.close();
  });

  it("exposes report_issue as a destructive write and stores a stripped report", async () => {
    insertAgentFeedback.mockClear();
    const { client, server } = await connectClient();
    const { tools } = await client.listTools();
    const tool = tools.find((entry) => entry.name === "report_issue");
    expect(tool).toBeDefined();
    expect(tool?.annotations?.destructiveHint).toBe(true);
    expect(tool?.annotations?.readOnlyHint).toBe(false);
    expect(tool?.description).toMatch(/approve/i);

    const result = await client.callTool({
      name: "report_issue",
      arguments: {
        type: "gave_up",
        attempted: "Tried create_order with key ss_" + "a".repeat(64),
        happened: "Payment failed for buyer@example.com",
        whyNeeded: "Need a clearer invoice error",
        howUsed: "Retry checkout after the invoice appears",
        toolName: "create_order",
        error: "402",
      },
    });
    expect(result.isError).toBeFalsy();
    expect(insertAgentFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "gave_up",
        toolName: "create_order",
        attempted: expect.stringContaining("ss_"),
      })
    );

    await client.close();
    await server.close();
  });

  it("rate-limits report_issue", async () => {
    checkRateLimit.mockResolvedValueOnce({
      ok: false,
      limit: 10,
      remaining: 0,
      resetAt: Date.now() + 30_000,
    });
    insertAgentFeedback.mockClear();
    const { client, server } = await connectClient();
    const result = await client.callTool({
      name: "report_issue",
      arguments: {
        type: "bug",
        attempted: "Called search_products",
        happened: "Timed out",
      },
    });
    expect(result.isError).toBe(true);
    expect(insertAgentFeedback).not.toHaveBeenCalled();
    await client.close();
    await server.close();
  });
});
