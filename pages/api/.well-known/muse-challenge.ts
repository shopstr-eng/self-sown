import type { NextApiRequest, NextApiResponse } from "next";

// Meta Muse MCP connector domain-control challenge.
// Public URL: GET /.well-known/muse-challenge/<token> (no extension).
// The body must be exactly `muse-challenge=<token>` as text/plain — no HTML
// or JSON wrapper, no trailing newline. Tokens come from MUSE_CHALLENGE_TOKENS
// (comma-separated) plus the published fallback so verification still works
// when the env var is unset. Unknown tokens 404.

export const MUSE_CHALLENGE_FALLBACK_TOKEN =
  "5543e7709dcd0feb248d2e8ce471a938b628a6985188668e9c506f0f7c89a7c9";

export function museChallengeTokens(
  envValue: string | undefined = process.env.MUSE_CHALLENGE_TOKENS
): Set<string> {
  const tokens = new Set<string>([MUSE_CHALLENGE_FALLBACK_TOKEN]);
  for (const part of (envValue ?? "").split(",")) {
    const token = part.trim();
    if (token) tokens.add(token);
  }
  return tokens;
}

function requestToken(raw: string | string[] | undefined): string | null {
  if (typeof raw === "string" && raw.length > 0) return raw;
  return null;
}

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end();
  }

  const token = requestToken(req.query.token);
  if (!token || !museChallengeTokens().has(token)) {
    return res.status(404).end();
  }

  const body = `muse-challenge=${token}`;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(body, "utf8"));
  if (req.method === "HEAD") return res.status(200).end();
  return res.status(200).end(body);
}
