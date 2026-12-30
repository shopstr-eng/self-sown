import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FARM_MAP_PRODUCTS } from "@self-sown/domain";
import { checkRateLimit } from "@/utils/rate-limit";
import { searchFarmMapForAgents } from "@/utils/farm-map/agent-search";
import { registerTool } from "./register-tool";
import type { ToolContext } from "../audit-log";

export const searchMapSchema = {
  q: z
    .string()
    .max(200)
    .optional()
    .describe("Search farms or products, same as the /farms search box"),
  product: z
    .string()
    .max(100)
    .optional()
    .describe(`Comma-separated products: ${FARM_MAP_PRODUCTS.join(", ")}`),
  raw: z.boolean().optional().describe("Only raw milk listings"),
  regen: z.boolean().optional().describe("Only regenerative listings"),
  selfsown: z.boolean().optional().describe("Only claimed Self-sown sellers"),
  location: z
    .string()
    .max(200)
    .optional()
    .describe("Place name or lat,lng. Geocoded with the farm map geocoder"),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  dist: z
    .number()
    .refine((value) => [10, 25, 50, 100].includes(value))
    .optional()
    .describe(
      "Radius in miles: 10, 25, 50, or 100. Defaults to 25 when a location is set"
    ),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().max(20).optional(),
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
    "Search the public farm map at /farms. Same filters as the website: q, product, raw, regen, selfsown, location or lat/lng, and dist 10/25/50/100. Returns the same public pins, with farmUrl pointing at /farms/{slug}. Hidden and removed listings stay hidden. Coordinates are the public map coordinates. Public and read-only; no API key required.",
    searchMapSchema,
    async (args) => {
      try {
        const rate = await checkRateLimit(
          "farm-map-listings",
          context?.clientIp || "unknown",
          { limit: 120, windowMs: 60_000 }
        );
        if (!rate.ok) {
          return jsonResult(
            { error: "Farm map search is rate limited." },
            true
          );
        }
        return jsonResult(await searchFarmMapForAgents(args));
      } catch (error) {
        return jsonResult(
          {
            error:
              error instanceof Error ? error.message : "Farm map search failed",
          },
          true
        );
      }
    },
    context,
    { readOnlyHint: true }
  );
}
