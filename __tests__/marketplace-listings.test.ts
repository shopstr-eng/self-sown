/** @jest-environment node */
import { readFileSync } from "fs";
import { join } from "path";
import {
  MCP_REGISTRY_NAME,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_VERSION,
} from "@/mcp/registry-identity";
import {
  OPENAI_MCP_AUTH,
  OPENAI_MCP_AUTH_AFTER_OAUTH,
} from "@/mcp/openai-auth";
import { buildServerCard } from "@/mcp/server-card";
import catalogHandler from "@/pages/api/.well-known/ai-catalog.json";
import registryAuth from "@/pages/api/.well-known/mcp-registry-auth";
import openaiChallenge from "@/pages/api/.well-known/openai-apps-challenge";
import googleChallenge from "@/pages/api/.well-known/google-connected-apps";
import serverCardHandler from "@/pages/api/mcp/server-card";

function read(rel: string) {
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function pngSize(rel: string) {
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
  const buf = readFileSync(join(process.cwd(), rel));
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(key: string, value: string) {
      this.headers[key] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    send(body: unknown) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

describe("marketplace listing files", () => {
  it("keeps the plugin skill identical to public/skill.md", () => {
    expect(read("skills/self-sown/SKILL.md")).toBe(read("public/skill.md"));
  });

  it("pins server.json to the registry identity and remote endpoint", () => {
    const server = JSON.parse(read("server.json"));
    expect(server.$schema).toBe(
      "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json"
    );
    expect(server.name).toBe(MCP_REGISTRY_NAME);
    expect(server.version).toBe(MCP_SERVER_VERSION);
    expect(server.description).toBe(MCP_SERVER_DESCRIPTION);
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.websiteUrl).toBe("https://self-sown.com");
    expect(server.repository.url).toBe(
      "https://github.com/shopstr-eng/self-sown"
    );
    expect(server.packages).toBeUndefined();
    expect(server.remotes).toEqual([
      {
        type: "streamable-http",
        url: "https://self-sown.com/api/mcp",
      },
    ]);
    expect(server.icons[0].src).toContain("self-sown-icon-512.png");
  });

  it("declares the remote server for Agent Plugins, Gemini CLI, and the server card", () => {
    const plugin = JSON.parse(read("plugin.json"));
    expect(plugin.$schema).toBe(
      "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json"
    );
    expect(plugin.name).toBe("self-sown");

    const mcp = JSON.parse(read("mcp.json"));
    expect(mcp.mcpServers["self-sown"]).toMatchObject({
      type: "streamable-http",
      url: "https://self-sown.com/api/mcp/openai",
      extensions: { "com.openai": { auth: OPENAI_MCP_AUTH } },
    });
    expect(OPENAI_MCP_AUTH.type).toBe("mixed");
    expect(OPENAI_MCP_AUTH_AFTER_OAUTH).toBe("mixed");
    expect(mcp.mcpServers["self-sown"].extensions["com.openai"].auth).toEqual(
      OPENAI_MCP_AUTH
    );
    expect(plugin.description).not.toMatch(/pricing|free trial|discount/i);

    const gemini = JSON.parse(read("gemini-extension.json"));
    expect(gemini.contextFileName).toBe("GEMINI.md");
    expect(gemini.mcpServers["self-sown"].httpUrl).toBe(
      "https://self-sown.com/api/mcp"
    );
    expect(read("GEMINI.md")).toContain("https://self-sown.com/skill.md");

    const card = buildServerCard();
    expect(card.name).toBe(MCP_REGISTRY_NAME);
    expect(card.version).toBe(MCP_SERVER_VERSION);
    expect(card.remotes?.[0]?.url).toBe("https://self-sown.com/api/mcp");
  });

  it("exports 512 and 400 PNG icons", () => {
    expect(pngSize("public/self-sown-icon-512.png")).toEqual({
      width: 512,
      height: 512,
    });
    expect(pngSize("public/self-sown-icon-400.png")).toEqual({
      width: 400,
      height: 400,
    });
  });

  it("serves the AI catalog and server card", () => {
    const catalog = mockRes();
    catalogHandler({ method: "GET" } as any, catalog as any);
    expect(catalog.statusCode).toBe(200);
    expect(catalog.headers["Content-Type"]).toBe("application/ai-catalog+json");
    expect((catalog.body as any).specVersion).toBe("1.0");
    expect((catalog.body as any).entries[0].type).toBe(
      "application/mcp-server-card+json"
    );

    const card = mockRes();
    serverCardHandler({ method: "GET" } as any, card as any);
    expect(card.statusCode).toBe(200);
    expect(card.headers["Content-Type"]).toBe(
      "application/mcp-server-card+json"
    );
  });
});

describe("domain verification routes", () => {
  const keys = [
    "MCP_REGISTRY_AUTH",
    "OPENAI_APPS_CHALLENGE",
    "GOOGLE_CONNECTED_APPS_VERIFICATION",
  ] as const;

  afterEach(() => {
    for (const key of keys) delete process.env[key];
  });

  it("returns 404 when the token env vars are unset", () => {
    for (const handler of [registryAuth, openaiChallenge, googleChallenge]) {
      const res = mockRes();
      handler(
        { method: "GET", headers: { host: "self-sown.com" } } as any,
        res as any
      );
      expect(res.statusCode).toBe(404);
    }
  });

  it("serves configured tokens on the marketplace host", () => {
    process.env.MCP_REGISTRY_AUTH = "v=MCPv1; k=ed25519; p=abc";
    process.env.OPENAI_APPS_CHALLENGE = "openai-token";
    process.env.GOOGLE_CONNECTED_APPS_VERIFICATION = "google-token";

    const registry = mockRes();
    registryAuth(
      { method: "GET", headers: { host: "self-sown.com" } } as any,
      registry as any
    );
    expect(registry.statusCode).toBe(200);
    expect(registry.body).toBe("v=MCPv1; k=ed25519; p=abc");

    const openai = mockRes();
    openaiChallenge(
      { method: "GET", headers: { host: "self-sown.com" } } as any,
      openai as any
    );
    expect(openai.body).toBe("openai-token");

    const google = mockRes();
    googleChallenge(
      { method: "GET", headers: { host: "self-sown.com" } } as any,
      google as any
    );
    expect(google.body).toEqual({ verification_tokens: ["google-token"] });
  });
});
