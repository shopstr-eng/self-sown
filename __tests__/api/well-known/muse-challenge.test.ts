/** @jest-environment node */

// Muse MCP connector domain-control file. Meta fetches
// GET /.well-known/muse-challenge/<token> and requires HTTP 200, a
// text/plain body of exactly `muse-challenge=<token>`, and no wrapper.

import handler, {
  MUSE_CHALLENGE_FALLBACK_TOKEN,
} from "@/pages/api/.well-known/muse-challenge";

const FALLBACK_BODY = `muse-challenge=${MUSE_CHALLENGE_FALLBACK_TOKEN}`;

function makeReq(token: string | string[] | undefined, method: string = "GET") {
  return { method, query: token === undefined ? {} : { token } } as any;
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {} as Record<string, string | number>,
    body: undefined as string | undefined,
    ended: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(key: string, value: string | number) {
      this.headers[key] = value;
      return this;
    },
    end(chunk?: string) {
      this.body = chunk;
      this.ended = true;
      return this;
    },
  } as any;
}

const ORIGINAL_TOKENS = process.env.MUSE_CHALLENGE_TOKENS;

beforeEach(() => {
  delete process.env.MUSE_CHALLENGE_TOKENS;
});

afterEach(() => {
  if (ORIGINAL_TOKENS === undefined) delete process.env.MUSE_CHALLENGE_TOKENS;
  else process.env.MUSE_CHALLENGE_TOKENS = ORIGINAL_TOKENS;
});

describe("GET /.well-known/muse-challenge/<token>", () => {
  it("returns 200, text/plain, and the exact challenge body for the published token", () => {
    const res = makeRes();
    handler(makeReq(MUSE_CHALLENGE_FALLBACK_TOKEN), res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["Content-Type"]).toBe("text/plain; charset=utf-8");
    expect(res.body).toBe(FALLBACK_BODY);
    expect(res.body.endsWith("\n")).toBe(false);
  });

  it("returns 404 for an unknown token", () => {
    const res = makeRes();
    handler(makeReq("not-a-published-muse-token"), res);
    expect(res.statusCode).toBe(404);
    expect(res.body).toBeUndefined();
  });

  it("accepts extra tokens from MUSE_CHALLENGE_TOKENS", () => {
    process.env.MUSE_CHALLENGE_TOKENS = " extra-token , another ";
    const res = makeRes();
    handler(makeReq("extra-token"), res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["Content-Type"]).toBe("text/plain; charset=utf-8");
    expect(res.body).toBe("muse-challenge=extra-token");
  });
});
