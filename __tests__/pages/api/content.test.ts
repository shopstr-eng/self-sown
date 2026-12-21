/** @jest-environment node */
import { Readable } from "stream";
import type { NextApiRequest, NextApiResponse } from "next";
import assessHandler from "@/pages/api/content/assess";
import uploadHandler from "@/pages/api/content/upload";
import {
  assessPublicEvent,
  assessPublicUpload,
} from "@/utils/server/content-moderation";
import { checkRateLimit } from "@/utils/rate-limit";

jest.mock("@/utils/server/content-moderation", () => ({
  assessPublicEvent: jest.fn(),
  assessPublicUpload: jest.fn(),
  MAX_CONTENT_BYTES: 1024,
}));
jest.mock("@/utils/rate-limit", () => ({
  checkRateLimit: jest.fn(async () => ({ ok: true })),
  getRequestIp: () => "test-ip",
}));

function response() {
  const res = {
    code: 200,
    body: undefined as unknown,
    setHeader: jest.fn(),
    status(code: number) {
      this.code = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    end: jest.fn(),
  };
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  (checkRateLimit as jest.Mock).mockResolvedValue({ ok: true });
});

test("returns explicit allow/withhold decisions for public reads", async () => {
  (assessPublicEvent as jest.Mock)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  const res = response();
  await assessHandler(
    {
      method: "POST",
      body: { events: [{ kind: 30402 }, { kind: 30023 }] },
    } as NextApiRequest,
    res as unknown as NextApiResponse
  );
  expect(res.body).toEqual({ allowed: [true, false] });
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
});

test("rejects oversized event batches and rate exhaustion without classifier work", async () => {
  const res = response();
  await assessHandler(
    {
      method: "POST",
      body: { events: Array(11).fill({ kind: 30402 }) },
    } as NextApiRequest,
    res as unknown as NextApiResponse
  );
  expect(res.code).toBe(400);
  (checkRateLimit as jest.Mock).mockResolvedValue({ ok: false });
  await assessHandler(
    { method: "POST", body: { events: [{ kind: 30402 }] } } as NextApiRequest,
    res as unknown as NextApiResponse
  );
  expect(res.code).toBe(429);
  expect(assessPublicEvent).not.toHaveBeenCalled();
});

function uploadRequest(bytes: Buffer, type = "image/png") {
  const req = Readable.from([bytes]) as unknown as NextApiRequest;
  req.method = "POST";
  req.headers = { "content-type": type };
  return req;
}

test.each([true, false])(
  "uploads return explicit policy outcome: %s",
  async (allowed) => {
    (assessPublicUpload as jest.Mock).mockResolvedValue(allowed);
    const res = response();
    const bytes = Buffer.from("image bytes");
    await uploadHandler(
      uploadRequest(bytes),
      res as unknown as NextApiResponse
    );
    expect(assessPublicUpload).toHaveBeenCalledWith(bytes, "image/png");
    expect(res.code).toBe(allowed ? 200 : 422);
    if (!allowed)
      expect(res.body).toMatchObject({
        error: expect.stringContaining("Re-export"),
      });
    expect(res.body).toEqual(expect.objectContaining({ allowed }));
  }
);

test("rejects oversized and unsupported uploads before classification", async () => {
  const res = response();
  await uploadHandler(
    uploadRequest(Buffer.alloc(1025)),
    res as unknown as NextApiResponse
  );
  expect(res.code).toBe(413);
  await uploadHandler(
    uploadRequest(Buffer.from("video"), "video/mp4"),
    res as unknown as NextApiResponse
  );
  expect(res.code).toBe(415);
  expect(assessPublicUpload).not.toHaveBeenCalled();
});

test("upload classifier errors never become approval", async () => {
  (assessPublicUpload as jest.Mock).mockRejectedValue(new Error("unavailable"));
  const res = response();
  await uploadHandler(
    uploadRequest(Buffer.from("image")),
    res as unknown as NextApiResponse
  );
  expect(res.code).toBe(503);
  expect(res.body).toEqual(expect.objectContaining({ allowed: false }));
});
