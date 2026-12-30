import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTool } from "./register-tool";
import type { ToolContext } from "../audit-log";
import { checkRateLimit } from "@/utils/rate-limit";
import {
  FEEDBACK_TYPES,
  insertAgentFeedback,
} from "@/utils/mcp/agent-feedback";

const REPORT_LIMIT = { limit: 10, windowMs: 60 * 60 * 1000 };

export function registerFeedbackTool(server: McpServer, context?: ToolContext) {
  registerTool(
    server,
    "report_issue",
    "Write tool: send a bug report, feature request, or gave-up report to Self-sown. Marked destructive so clients ask the user to approve before sending. Describe what you attempted, what happened, why it is needed, and how it would be used, plus the tool name and error when you have them. Do not include API keys, tokens, private keys, emails, or phone numbers; the server strips likely secrets before storing. Rate-limited.",
    {
      type: z.enum(FEEDBACK_TYPES).describe("bug, feature_request, or gave_up"),
      attempted: z
        .string()
        .min(1)
        .max(4000)
        .describe("What the agent tried to do"),
      happened: z.string().min(1).max(4000).describe("What actually happened"),
      whyNeeded: z
        .string()
        .max(4000)
        .optional()
        .describe("Why this capability or fix is needed"),
      howUsed: z
        .string()
        .max(4000)
        .optional()
        .describe("How the missing or fixed behavior would be used"),
      toolName: z
        .string()
        .max(200)
        .optional()
        .describe("MCP tool name involved, if any"),
      error: z
        .string()
        .max(4000)
        .optional()
        .describe("Error text or code, if any"),
    },
    async (args) => {
      const ip = context?.clientIp || "unknown";
      const ipRate = await checkRateLimit(
        "mcp-report-issue:ip",
        ip,
        REPORT_LIMIT
      );
      if (!ipRate.ok) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Rate limited",
                retryAfterSeconds: Math.max(
                  1,
                  Math.ceil((ipRate.resetAt - Date.now()) / 1000)
                ),
              }),
            },
          ],
          isError: true,
        };
      }
      if (context?.apiKeyId) {
        const keyRate = await checkRateLimit(
          "mcp-report-issue:key",
          String(context.apiKeyId),
          REPORT_LIMIT
        );
        if (!keyRate.ok) {
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  error: "Rate limited",
                  retryAfterSeconds: Math.max(
                    1,
                    Math.ceil((keyRate.resetAt - Date.now()) / 1000)
                  ),
                }),
              },
            ],
            isError: true,
          };
        }
      }

      try {
        const stored = await insertAgentFeedback({
          type: args.type,
          attempted: args.attempted,
          happened: args.happened,
          whyNeeded: args.whyNeeded,
          howUsed: args.howUsed,
          toolName: args.toolName,
          error: args.error,
          apiKeyId: context?.apiKeyId ?? null,
        });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                ok: true,
                id: stored.id,
                stored: true,
              }),
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "Failed to store report",
                details:
                  error instanceof Error ? error.message : "Unknown error",
              }),
            },
          ],
          isError: true,
        };
      }
    },
    context,
    {
      title: "Report an issue",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    }
  );
}
