/** @jest-environment node */

import type { NextApiRequest, NextApiResponse } from "next";

jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

const listAgentFeedback = jest.fn(async (_limit: unknown) => [
  { id: 1, report_type: "bug", tool_name: "create_order" },
]);
const digestAgentFeedback = jest.fn(async (_days: unknown) => ({
  since: "2026-12-22T00:00:00.000Z",
  total: 1,
  byType: [{ type: "bug", count: 1 }],
  byTool: [{ tool: "create_order", count: 1 }],
  byTypeAndTool: [{ type: "bug", tool: "create_order", count: 1 }],
}));
jest.mock("@/utils/mcp/agent-feedback", () => ({
  listAgentFeedback: (limit: unknown) => listAgentFeedback(limit),
  digestAgentFeedback: (days: unknown) => digestAgentFeedback(days),
}));

const handler = require("@/pages/api/admin/agent-feedback").default;

function mockRes() {
  const res: Partial<NextApiResponse> & {
    body?: unknown;
    statusCode?: number;
  } = {};
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res as NextApiResponse;
  }) as NextApiResponse["status"];
  res.json = jest.fn((body: unknown) => {
    res.body = body;
    return res as NextApiResponse;
  }) as NextApiResponse["json"];
  return res as NextApiResponse & { body?: unknown; statusCode?: number };
}

describe("/api/admin/agent-feedback", () => {
  const ORIGINAL_SECRET = process.env.ADMIN_API_SECRET;

  beforeEach(() => {
    process.env.ADMIN_API_SECRET = "test-secret";
    listAgentFeedback.mockClear();
    digestAgentFeedback.mockClear();
  });

  afterAll(() => {
    if (ORIGINAL_SECRET === undefined) delete process.env.ADMIN_API_SECRET;
    else process.env.ADMIN_API_SECRET = ORIGINAL_SECRET;
  });

  it("rejects unauthenticated listing", async () => {
    const res = mockRes();
    await handler(
      { method: "GET", headers: {}, query: {} } as NextApiRequest,
      res
    );
    expect(res.statusCode).toBe(401);
    expect(listAgentFeedback).not.toHaveBeenCalled();
  });

  it("lists reports and the grouped digest for an admin secret", async () => {
    const res = mockRes();
    await handler(
      {
        method: "GET",
        headers: { "x-admin-secret": "test-secret" },
        query: { limit: "20", days: "7" },
      } as unknown as NextApiRequest,
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        digest: expect.objectContaining({ total: 1 }),
        reports: expect.any(Array),
      })
    );
  });
});
