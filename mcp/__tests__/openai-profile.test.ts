/** @jest-environment node */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "@/mcp/server";
import {
  OPENAI_EXCLUDED_TOOLS,
  OPENAI_MCP_URL,
  filterOpenAiDoc,
  profileFromRequestUrl,
} from "@/mcp/openai-profile";
import { estimateFees } from "@/utils/fees/farm-fees";
import { readFileSync } from "fs";
import { join } from "path";

async function listTools(profile: "public" | "openai") {
  const server = createMcpServer(undefined, { profile });
  const client = new Client({ name: "openai-profile", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  const { tools } = await client.listTools();
  const { prompts } = await client.listPrompts();
  const skill = await client.readResource({ uri: "selfsown://docs/skill.md" });
  const skillText =
    skill.contents[0] && "text" in skill.contents[0]
      ? skill.contents[0].text
      : "";
  await client.close();
  await server.close();
  return {
    names: tools.map((tool) => tool.name),
    prompts: prompts.map((prompt) => prompt.name),
    skillText,
    instructions: client.getInstructions() ?? "",
  };
}

describe("OpenAI MCP profile", () => {
  it("keeps fee tools on the public server and drops them from the OpenAI profile", async () => {
    const publicSurface = await listTools("public");
    expect(publicSurface.names).toEqual(
      expect.arrayContaining([...OPENAI_EXCLUDED_TOOLS])
    );
    expect(publicSurface.prompts).toContain("compare_platform_fees");
    expect(publicSurface.skillText).toContain("get_pricing");

    const openai = await listTools("openai");
    for (const name of OPENAI_EXCLUDED_TOOLS) {
      expect(openai.names).not.toContain(name);
    }
    expect(openai.names).toContain("search_map");
    expect(openai.prompts).not.toContain("compare_platform_fees");
    expect(openai.skillText).not.toMatch(
      /get_pricing|estimate_fees|Herd|Wrangler/
    );
    expect(openai.instructions).not.toMatch(/get_pricing|estimate_fees/);
  });

  it("shows why estimate_fees cannot stay on the OpenAI surface unchanged", () => {
    const estimate = estimateFees({
      monthlySales: 2000,
      orderCount: 40,
      averageOrderValue: 50,
    });
    const payload = JSON.stringify(estimate);
    expect(payload).toMatch(/Herd|Wrangler/);
    expect(payload).toContain("self-sown.com/pricing");
    expect(estimate.selfSown.some((plan) => plan.annual.platformCents)).toBe(
      true
    );
  });

  it("points only the OpenAI manifest at the filtered endpoint", () => {
    const mcp = JSON.parse(
      readFileSync(join(process.cwd(), "mcp.json"), "utf8")
    );
    expect(mcp.mcpServers["self-sown"].url).toBe(OPENAI_MCP_URL);
    const server = JSON.parse(
      readFileSync(join(process.cwd(), "server.json"), "utf8")
    );
    expect(server.remotes[0].url).toBe("https://self-sown.com/api/mcp");
    const gemini = JSON.parse(
      readFileSync(join(process.cwd(), "gemini-extension.json"), "utf8")
    );
    expect(gemini.mcpServers["self-sown"].httpUrl).toBe(
      "https://self-sown.com/api/mcp"
    );
    expect(profileFromRequestUrl("/api/mcp/openai")).toBe("openai");
    expect(profileFromRequestUrl("/api/mcp")).toBe("public");
  });

  it("removes fee-tool instructions from OpenAI docs", () => {
    const filtered = filterOpenAiDoc(
      "Public map and fee tools: `search_map`, `get_pricing`, `estimate_fees`.\n\n### Quote seller fees\nCall `get_pricing`.\n\n### Place an order\n"
    );
    expect(filtered).toContain("Public map tool: `search_map`.");
    expect(filtered).not.toContain("get_pricing");
    expect(filtered).toContain("### Place an order");
  });
});
