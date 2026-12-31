/** @jest-environment node */

jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

import handler from "@/pages/api/.well-known/oauth-protected-resource/api/mcp/index";
import openaiHandler from "@/pages/api/.well-known/oauth-protected-resource/api/mcp/openai";
import type { NextApiRequest, NextApiResponse } from "next";

function invoke(route: typeof handler = handler, host = "self-sown.com") {
  const out = { status: 0, body: null as any };
  const res = {
    setHeader() {},
    status(code: number) {
      out.status = code;
      return this;
    },
    json(payload: any) {
      out.body = payload;
      return this;
    },
  };
  return route(
    { method: "GET", headers: { host } } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  ).then(() => out);
}

describe("MCP protected resource metadata", () => {
  it("names the MCP resource and OAuth scopes", async () => {
    const out = await invoke();
    expect(out.status).toBe(200);
    expect(out.body.resource).toBe("https://self-sown.com/api/mcp");
    expect(out.body.scopes_supported).toEqual([
      "buyer:read",
      "buyer:checkout",
      "seller:read",
      "seller:manage",
      "shopping",
      "seller",
    ]);
    expect(out.body.authorization_servers).toEqual(["https://self-sown.com"]);
  });

  it("names the OpenAI MCP resource and the same OAuth scopes", async () => {
    const out = await invoke(openaiHandler);
    expect(out.status).toBe(200);
    expect(out.body.resource).toBe("https://self-sown.com/api/mcp/openai");
    expect(out.body.scopes_supported).toEqual([
      "buyer:read",
      "buyer:checkout",
      "seller:read",
      "seller:manage",
      "shopping",
      "seller",
    ]);
    expect(out.body.authorization_servers).toEqual(["https://self-sown.com"]);
  });
});
