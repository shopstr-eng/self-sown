/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import handler from "@/pages/api/auth/request-recovery";
import { sendRecoveryEmail } from "@/utils/email/email-service";

const queryMock = jest.fn();
const connectMock = jest.fn();
const endMock = jest.fn();

jest.mock("pg", () => ({
  Client: jest.fn(() => ({
    connect: connectMock,
    query: queryMock,
    end: endMock,
  })),
}));
jest.mock("@/utils/email/email-service", () => ({
  sendRecoveryEmail: jest.fn(),
}));
jest.mock("@/utils/auth/rate-limit", () => ({
  recoveryRequestLimiter: jest.fn().mockResolvedValue(true),
}));

function makeRes() {
  const result = { statusCode: 0, body: {} as Record<string, unknown> };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      result.body = body;
      return this;
    },
    setHeader: jest.fn(),
  };
  return { result, res };
}

async function request(headers: Record<string, string>) {
  const { result, res } = makeRes();
  await handler(
    {
      method: "POST",
      body: { email: "person@example.invalid" },
      headers,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return result;
}

const originalNextAuthUrl = process.env.NEXTAUTH_URL;
const originalBaseUrl = process.env.NEXT_PUBLIC_BASE_URL;

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.NEXTAUTH_URL;
  process.env.NEXT_PUBLIC_BASE_URL = "https://self-sown.example";
  queryMock.mockImplementation((sql: string) => {
    if (sql.includes("SELECT pubkey FROM account_recovery")) {
      return Promise.resolve({ rows: [{ pubkey: "a".repeat(64) }] });
    }
    return Promise.resolve({ rows: [] });
  });
  jest.mocked(sendRecoveryEmail).mockResolvedValue(true);
});

afterAll(() => {
  if (originalNextAuthUrl === undefined) delete process.env.NEXTAUTH_URL;
  else process.env.NEXTAUTH_URL = originalNextAuthUrl;
  if (originalBaseUrl === undefined) delete process.env.NEXT_PUBLIC_BASE_URL;
  else process.env.NEXT_PUBLIC_BASE_URL = originalBaseUrl;
});

describe("recovery email origin", () => {
  it("uses the project fallback origin when both auth and base URLs are unset", async () => {
    delete process.env.NEXT_PUBLIC_BASE_URL;
    const response = await request({
      host: "attacker.example",
      "x-forwarded-proto": "http",
    });

    expect(response.statusCode).toBe(200);
    const sentLink = jest.mocked(sendRecoveryEmail).mock.calls[0]?.[1];
    expect(sentLink).toBeDefined();
    expect(new URL(sentLink!).origin).toBe("https://self-sown.com");
  });

  it("ignores forged host and forwarding headers while preserving the recovery route", async () => {
    const response = await request({
      host: "attacker.example",
      "x-forwarded-host": "also-attacker.example",
      "x-forwarded-proto": "http",
    });

    expect(response.statusCode).toBe(200);
    expect(sendRecoveryEmail).toHaveBeenCalledTimes(1);
    const sentLink = jest.mocked(sendRecoveryEmail).mock.calls[0]?.[1];
    expect(sentLink).toBeDefined();
    const link = new URL(sentLink!);
    expect(link.origin).toBe("https://self-sown.example");
    expect(link.pathname).toBe("/auth/recover");
    expect(link.searchParams.get("token")).toMatch(/^[a-z0-9]{64}$/);
  });

  it("keeps a configured NextAuth origin and ignores a custom-domain request host", async () => {
    process.env.NEXTAUTH_URL = "https://accounts.example/";
    const response = await request({
      host: "seller-custom-domain.example",
      "x-ss-custom-domain-host": "seller-custom-domain.example",
      "x-forwarded-proto": "https",
    });

    expect(response.statusCode).toBe(200);
    const sentLink = jest.mocked(sendRecoveryEmail).mock.calls[0]?.[1];
    expect(sentLink).toBeDefined();
    expect(new URL(sentLink!).origin).toBe("https://accounts.example");
    expect(sentLink).toContain("/auth/recover?token=");
  });

  it.each([
    "javascript:alert(1)",
    "https://trusted.example/path",
    "https://user:pass@trusted.example",
    "http://trusted.example",
  ])("fails closed for invalid configured origin %s", async (origin) => {
    process.env.NEXTAUTH_URL = origin;
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await request({
        host: "attacker.example",
        "x-forwarded-proto": "https",
      });

      expect(response.statusCode).toBe(500);
      expect(sendRecoveryEmail).not.toHaveBeenCalled();
      expect(connectMock).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("fails closed when the project site URL is invalid", async () => {
    delete process.env.NEXTAUTH_URL;
    process.env.NEXT_PUBLIC_BASE_URL = "not a URL";
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await request({
        host: "attacker.example",
        "x-forwarded-proto": "https",
      });

      expect(response.statusCode).toBe(500);
      expect(sendRecoveryEmail).not.toHaveBeenCalled();
      expect(connectMock).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});
