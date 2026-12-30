import { createMcpServer } from "../server";

describe("createMcpServer", () => {
  it("advertises the Self-sown server identity to MCP clients", () => {
    const server = createMcpServer();
    const info = (server.server as unknown as { _serverInfo: { name: string } })
      ._serverInfo;
    expect(info.name).toBe("self-sown");
  });

  it("tells connecting agents to read MCP docs resources and prompts", () => {
    const server = createMcpServer();
    const instructions = (
      server.server as unknown as { _instructions?: string }
    )._instructions;
    expect(instructions).toContain("resources/list");
    expect(instructions).toContain("prompts/list");
    expect(instructions).toContain("report_issue");
  });
});
