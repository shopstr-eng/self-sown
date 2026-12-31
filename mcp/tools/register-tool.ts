import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { ToolCb, ToolContext, wrapWithAudit } from "../audit-log";
import { annotationsFor } from "./annotations";

export function registerTool(
  server: McpServer,
  name: string,
  description: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inputSchema: Record<string, any>,
  cb: ToolCb,
  context?: ToolContext,
  annotations?: ToolAnnotations
) {
  const resolved = { ...annotationsFor(name), ...annotations };
  return server.registerTool(
    name,
    {
      title: resolved.title,
      description,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: inputSchema as any,
      annotations: resolved,
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    wrapWithAudit(name, cb, context) as any
  );
}
