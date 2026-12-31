import { registerCatalog } from "./tools/ucp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerReadTools } from "./tools/read-tools";
import { registerPricingTools } from "./tools/pricing-tools";
import { registerMapTools } from "./tools/map-tools";
import { registerResources } from "./resources";
import { ToolContext } from "./audit-log";
import { registerAgentDocs, SERVER_INSTRUCTIONS } from "./agent-docs";
import { registerFeedbackTool } from "./tools/feedback";
import { MCP_SERVER_VERSION } from "./registry-identity";
import {
  filterOpenAiDoc,
  type McpProfile,
} from "./openai-profile";

export function createMcpServer(
  context?: ToolContext,
  options?: { profile?: McpProfile }
): McpServer {
  const profile = options?.profile ?? "public";
  const instructions =
    profile === "openai"
      ? filterOpenAiDoc(SERVER_INSTRUCTIONS)
      : SERVER_INSTRUCTIONS;
  const server = new McpServer(
    {
      name: "self-sown",
      version: MCP_SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
      instructions,
    }
  );

  registerReadTools(server, context);
  if (profile !== "openai") registerPricingTools(server, context);
  registerMapTools(server, context);
  registerCatalog(server, context);
  registerResources(server);
  registerAgentDocs(server, profile);
  registerFeedbackTool(server, context);

  return server;
}
