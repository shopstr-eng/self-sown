import {
  MCP_ICON_400,
  MCP_ICON_512,
  MCP_REGISTRY_NAME,
  MCP_REPOSITORY_URL,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_ENDPOINT,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
  MCP_SERVER_WEBSITE,
} from "./registry-identity";

/** Static MCP Server Card. Schema: ext-server-card schema.json (v1). */
export function buildServerCard() {
  return {
    $schema:
      "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: MCP_REGISTRY_NAME,
    title: MCP_SERVER_TITLE,
    description: MCP_SERVER_DESCRIPTION,
    version: MCP_SERVER_VERSION,
    websiteUrl: MCP_SERVER_WEBSITE,
    repository: {
      url: MCP_REPOSITORY_URL,
      source: "github",
    },
    icons: [
      {
        src: MCP_ICON_512,
        mimeType: "image/png",
        sizes: ["512x512"],
      },
      {
        src: MCP_ICON_400,
        mimeType: "image/png",
        sizes: ["400x400"],
      },
    ],
    remotes: [
      {
        type: "streamable-http",
        url: MCP_SERVER_ENDPOINT,
      },
    ],
  };
}
