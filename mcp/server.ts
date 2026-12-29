import { registerCatalog } from "./tools/ucp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerReadTools } from "./tools/read-tools";
import { registerPricingTools } from "./tools/pricing-tools";
import { registerResources } from "./resources";
import { ToolContext } from "./audit-log";

export function createMcpServer(context?: ToolContext): McpServer {
  const server = new McpServer(
    {
      name: "self-sown",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    }
  );

  registerReadTools(server, context);
  registerPricingTools(server, context);
  registerCatalog(server, context);
  registerResources(server);

  return server;
}
