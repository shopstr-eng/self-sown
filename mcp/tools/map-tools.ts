import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { parseMapSearchInput, searchMap } from "@/utils/map/producer-map";
import { registerTool } from "./register-tool";
import type { ToolContext } from "../audit-log";

export const searchMapSchema = {
  location: z
    .string()
    .max(200)
    .optional()
    .describe(
      "Place name matching the public marketplace location label (for example Washington or United Kingdom), a City, ST pair, or lat,lng"
    ),
  lat: z.number().finite().min(-90).max(90).optional().describe("Latitude"),
  lng: z.number().finite().min(-180).max(180).optional().describe("Longitude"),
  radiusMiles: z
    .number()
    .finite()
    .positive()
    .max(5000)
    .optional()
    .describe("Radius in miles from the resolved place or lat/lng"),
  category: z
    .string()
    .max(100)
    .optional()
    .describe("Marketplace category, same values as /marketplace"),
  query: z
    .string()
    .max(200)
    .optional()
    .describe("Keyword search across listing title and summary"),
  pickup: z
    .boolean()
    .optional()
    .describe("Only producers with at least one pickup listing"),
  delivery: z
    .boolean()
    .optional()
    .describe("Only producers with at least one delivery or shipping listing"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Maximum producers to return"),
};

function jsonResult(data: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    isError,
  };
}

export function registerMapTools(server: McpServer, context?: ToolContext) {
  registerTool(
    server,
    "search_map",
    "Search the public producer map the same way /map does: location or lat/lng, radius, category, keyword, pickup and delivery. Returns name, public location, distance, categories, and stall URL. Locations stay at the same coarse public labels the marketplace shows. Public; no API key required.",
    searchMapSchema,
    async (args) => {
      try {
        return jsonResult(await searchMap(parseMapSearchInput(args)));
      } catch (error) {
        return jsonResult(
          {
            error: error instanceof Error ? error.message : "Map search failed",
          },
          true
        );
      }
    },
    context
  );
}
