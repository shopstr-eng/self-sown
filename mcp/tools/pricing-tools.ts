import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  COMPETITOR_IDS,
  estimateFees,
  getPricing,
} from "@/utils/fees/farm-fees";
import { registerTool } from "./register-tool";
import type { ToolContext } from "../audit-log";

export const getPricingSchema = {};

export const estimateFeesSchema = {
  monthlySales: z
    .number()
    .finite()
    .positive()
    .max(10_000_000)
    .describe("Seller monthly sales in US dollars"),
  orderCount: z
    .number()
    .finite()
    .positive()
    .max(1_000_000)
    .describe("Number of orders in that month"),
  averageOrderValue: z
    .number()
    .finite()
    .positive()
    .max(100_000)
    .describe("Average order value in US dollars"),
  currentPlatform: z
    .enum(["self-sown", ...COMPETITOR_IDS])
    .optional()
    .describe(
      "Optional sourced platform id: self-sown, barn2door, local-line, grazecart, shopify, homegrown, grownby, locally-grown, square, hotplate, big-cartel, etsy"
    ),
};

function jsonResult(data: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    isError,
  };
}

export function registerPricingTools(server: McpServer, context?: ToolContext) {
  registerTool(
    server,
    "get_pricing",
    "Return current Self-sown seller plan names, prices, included features, the last-updated date, and the farm fee calculator URL. Public; no API key required.",
    getPricingSchema,
    async () => jsonResult(getPricing()),
    context
  );

  registerTool(
    server,
    "estimate_fees",
    "Compute seller costs for Self-sown and, when currentPlatform is set, one sourced comparison platform, from monthly sales, order count, and average order value. Returns platform and processor amounts separately, source URLs, checked dates, ranges where published pricing is a range, and a calculator URL with the same inputs. Public; no API key required.",
    estimateFeesSchema,
    async (args) => {
      try {
        return jsonResult(
          estimateFees({
            monthlySales: args.monthlySales,
            orderCount: args.orderCount,
            averageOrderValue: args.averageOrderValue,
            currentPlatform: args.currentPlatform,
          })
        );
      } catch (error) {
        return jsonResult(
          {
            error:
              error instanceof Error ? error.message : "Invalid fee inputs",
          },
          true
        );
      }
    },
    context
  );
}
