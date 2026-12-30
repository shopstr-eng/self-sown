/** @jest-environment node */

import type { NextApiRequest, NextApiResponse } from "next";

jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

const handler = require("@/pages/api/map/my-pin").default;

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

describe("/api/map/my-pin", () => {
  it("rejects unsigned reads", async () => {
    const req = {
      method: "GET",
      query: {},
      headers: {},
      body: {},
    } as NextApiRequest;
    const res = mockRes();
    await handler(req, res);
    expect(res.statusCode).toBe(401);
  });
});
