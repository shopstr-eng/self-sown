import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { filterOpenAiDoc } from "./openai-profile";

export const SERVER_INSTRUCTIONS = [
  "Self-sown MCP (https://self-sown.com). After initialize, call resources/list and prompts/list before guessing workflows.",
  "Docs resources (same files as the website): selfsown://docs/skill.md, selfsown://docs/getting-started, selfsown://docs/buyer-find-and-order, selfsown://docs/seller-open-stall, selfsown://docs/developer-auth. Catalog: selfsown://catalog/products.",
  "Prompts: getting_started, find_and_order, find_producers_near_me, open_stall, compare_platform_fees, developer_auth, report_issue.",
  "Public map search: search_map. Public fees: get_pricing and estimate_fees.",
  "Public reads need no key. Buying needs a shopping API key or an OAuth token with buyer:checkout. Stall writes need a seller full_access key or seller:manage.",
  "If a tool fails or a capability is missing, call report_issue (bug, feature_request, or gave_up). Clients should ask the user to approve that write before sending.",
].join(" ");

export type AgentDoc = {
  name: string;
  uri: string;
  file: string;
  description: string;
};

export const AGENT_DOCS: AgentDoc[] = [
  {
    name: "skill",
    uri: "selfsown://docs/skill.md",
    file: "skill.md",
    description:
      "Self-sown agent skill. Same markdown as https://self-sown.com/skill.md.",
  },
  {
    name: "getting-started",
    uri: "selfsown://docs/getting-started",
    file: "agent/getting-started.md",
    description:
      "Getting-started guide for a connected MCP session. Same file as /agent/getting-started.md.",
  },
  {
    name: "buyer-find-and-order",
    uri: "selfsown://docs/buyer-find-and-order",
    file: "agent/buyer-find-and-order.md",
    description:
      "Buyer how-to: find a farm product and place an order. Same file as /agent/buyer-find-and-order.md.",
  },
  {
    name: "seller-open-stall",
    uri: "selfsown://docs/seller-open-stall",
    file: "agent/seller-open-stall.md",
    description:
      "Seller how-to: open a stall and list products. Same file as /agent/seller-open-stall.md.",
  },
  {
    name: "developer-auth",
    uri: "selfsown://docs/developer-auth",
    file: "agent/developer-auth.md",
    description:
      "Developer how-to: API keys, audiences, and agent auth. Same file as /agent/developer-auth.md.",
  },
];

const PUBLIC_DOC_FILES = new Set(AGENT_DOCS.map((doc) => doc.file));

function publicFile(relativePath: string): string {
  if (!PUBLIC_DOC_FILES.has(relativePath)) {
    throw new Error(`Agent doc not found: ${relativePath}`);
  }
  const candidates = [
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
    join(process.cwd(), "public", relativePath),
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
    join(process.cwd(), ".next", "standalone", "public", relativePath),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Agent doc not found: ${relativePath}`);
}

export function readPublicDoc(relativePath: string): string {
  return readFileSync(publicFile(relativePath), "utf8");
}

export function readAgentDoc(uri: string): AgentDoc & { text: string } {
  const doc = AGENT_DOCS.find((entry) => entry.uri === uri);
  if (!doc) throw new Error(`Unknown agent doc: ${uri}`);
  return { ...doc, text: readPublicDoc(doc.file) };
}

function promptResult(text: string) {
  return {
    messages: [
      {
        role: "user" as const,
        content: { type: "text" as const, text },
      },
    ],
  };
}

export function registerAgentDocs(
  server: McpServer,
  profile: "public" | "openai" = "public"
) {
  const docText = (relativePath: string) => {
    const text = readPublicDoc(relativePath);
    return profile === "openai" ? filterOpenAiDoc(text) : text;
  };

  for (const doc of AGENT_DOCS) {
    server.resource(
      doc.name,
      doc.uri,
      {
        description: doc.description,
        mimeType: "text/markdown",
      },
      async () => ({
        contents: [
          {
            uri: doc.uri,
            mimeType: "text/markdown",
            text: docText(doc.file),
          },
        ],
      })
    );
  }

  const gettingStarted = () =>
    `${docText("agent/getting-started.md")}\n\n---\n\n${docText("skill.md")}`;

  server.registerPrompt(
    "getting_started",
    {
      description:
        "How to start using Self-sown MCP: docs resources, public tools, keys, and feedback.",
    },
    async () => promptResult(gettingStarted())
  );

  server.registerPrompt(
    "find_and_order",
    {
      description: "Find a local-food product on Self-sown and place an order.",
      argsSchema: {
        query: z
          .string()
          .max(200)
          .optional()
          .describe("Optional product, farm, or location to search for"),
      },
    },
    async ({ query }) => {
      const guide = readPublicDoc("agent/buyer-find-and-order.md");
      const extra = query
        ? `\n\nSearch for: ${query}\nStart with search_products or catalog_search.`
        : "";
      return promptResult(`${guide}${extra}`);
    }
  );

  server.registerPrompt(
    "find_producers_near_me",
    {
      description: "Find farms near a place using the public farm map search.",
      argsSchema: {
        location: z
          .string()
          .max(200)
          .optional()
          .describe("Place name or lat,lng"),
        product: z
          .string()
          .max(100)
          .optional()
          .describe("Farm map product, for example dairy or eggs"),
      },
    },
    async ({ location, product }) => {
      const place = location?.trim() || "Sacramento";
      const item = product?.trim();
      return promptResult(
        [
          "Find farms on the Self-sown farm map (https://self-sown.com/farms).",
          "Call the public tool search_map. No API key is required.",
          `Example arguments: ${JSON.stringify({
            location: place,
            ...(item ? { product: item } : {}),
            dist: 25,
            limit: 20,
          })}`,
          "Each result is a public map pin with name, city, region, products, distanceMiles, and farmUrl.",
          "Open farmUrl (/farms/{slug}). Do not ask for a more precise location than the public map shows.",
        ].join("\n")
      );
    }
  );

  if (profile !== "openai")
    server.registerPrompt(
      "compare_platform_fees",
      {
        description:
          "Compare Self-sown seller fees with sourced competitor figures.",
        argsSchema: {
          monthlySales: z.number().positive().optional(),
          orderCount: z.number().positive().optional(),
          averageOrderValue: z.number().positive().optional(),
          currentPlatform: z.string().max(50).optional(),
        },
      },
      async ({
        monthlySales,
        orderCount,
        averageOrderValue,
        currentPlatform,
      }) => {
        const inputs = {
          monthlySales: monthlySales ?? 2000,
          orderCount: orderCount ?? 40,
          averageOrderValue: averageOrderValue ?? 50,
          ...(currentPlatform
            ? { currentPlatform }
            : { currentPlatform: "barn2door" }),
        };
        return promptResult(
          [
            "Compare farm-store fees with Self-sown's sourced calculator.",
            "Call get_pricing for current Self-sown plan prices. Do not invent fees.",
            `Then call estimate_fees with ${JSON.stringify(inputs)}.`,
            "Monthly sales must equal orders times average order value.",
            "The result includes calculatorUrl with the same inputs prefilled on https://self-sown.com/tools/farm-fee-calculator.",
            "Platform fees and card processor fees are listed separately.",
          ].join("\n")
        );
      }
    );

  server.registerPrompt(
    "open_stall",
    {
      description: "Open a Self-sown stall and list products.",
    },
    async () => promptResult(readPublicDoc("agent/seller-open-stall.md"))
  );

  server.registerPrompt(
    "developer_auth",
    {
      description:
        "Obtain and use Self-sown API keys for MCP and related APIs.",
    },
    async () => promptResult(readPublicDoc("agent/developer-auth.md"))
  );

  server.registerPrompt(
    "report_issue",
    {
      description:
        "How to send a bug report, feature request, or gave-up report through the report_issue tool.",
    },
    async () =>
      promptResult(
        [
          readPublicDoc("agent/getting-started.md"),
          "",
          "Call the report_issue tool. Required: type (bug | feature_request | gave_up), attempted, happened.",
          "Also send whyNeeded, howUsed, toolName, and error when you have them.",
          "The tool is marked destructive so the client should ask the user to approve before sending.",
          "Do not include API keys, tokens, private keys, emails, or phone numbers.",
        ].join("\n")
      )
  );
}
