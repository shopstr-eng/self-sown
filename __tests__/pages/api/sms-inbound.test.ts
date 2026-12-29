/** @jest-environment node */

import { createHmac } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";

jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(async () => true),
}));

const record = jest.fn(
  async (_phone: string, _body: string) => "stop" as const
);
jest.mock("@/utils/sms/sms-service", () => ({
  recordCarrierSmsKeyword: (phone: string, body: string) => record(phone, body),
}));

function signedRequest(body: Record<string, string>, token: string) {
  const url = "https://self-sown.com/api/sms/inbound";
  const payload =
    url +
    Object.keys(body)
      .sort()
      .map((key) => key + body[key])
      .join("");
  return {
    method: "POST",
    url: "/api/sms/inbound",
    headers: {
      host: "self-sown.com",
      "x-forwarded-proto": "https",
      "x-twilio-signature": createHmac("sha1", token)
        .update(payload)
        .digest("base64"),
    },
    body,
  } as unknown as NextApiRequest;
}

function mockResponse() {
  const res = {
    statusCode: 200,
    body: "",
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(key: string, value: string) {
      this.headers[key] = value;
    },
    json(value: unknown) {
      this.body = JSON.stringify(value);
      return this;
    },
    send(value: string) {
      this.body = value;
      return this;
    },
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    body: string;
  };
}

test("inbound SMS webhook rejects an invalid Twilio signature", async () => {
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  process.env.TWILIO_WEBHOOK_URL = "https://self-sown.com/api/sms/inbound";
  const { default: handler } = await import("@/pages/api/sms/inbound");
  const req = signedRequest(
    { From: "+15035550100", Body: "STOP" },
    "wrong-token"
  );
  const res = mockResponse();
  await handler(req, res);
  expect(res.statusCode).toBe(403);
  expect(record).not.toHaveBeenCalled();
});

test("inbound SMS webhook records a signed STOP", async () => {
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  process.env.TWILIO_WEBHOOK_URL = "https://self-sown.com/api/sms/inbound";
  const { default: handler } = await import("@/pages/api/sms/inbound");
  const req = signedRequest(
    { From: "+15035550100", Body: "STOP" },
    "test-token"
  );
  const res = mockResponse();
  await handler(req, res);
  expect(res.statusCode).toBe(200);
  expect(record).toHaveBeenCalledWith("+15035550100", "STOP");
});
