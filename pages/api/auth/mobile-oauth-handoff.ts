import type { NextApiRequest, NextApiResponse } from "next";
import { createHash } from "crypto";
import { applyRateLimit } from "@/utils/rate-limit";
import { consumeOAuthHandoff } from "@/utils/auth/oauth-handoff";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed" });
  if (
    !(await applyRateLimit(req, res, "mobile-oauth-handoff", {
      limit: 15,
      windowMs: 60_000,
    }))
  )
    return;
  const { code, verifier } = req.body ?? {};
  if (
    typeof code !== "string" ||
    !/^[a-f0-9]{64}$/.test(code) ||
    typeof verifier !== "string" ||
    !/^[a-f0-9]{64}$/.test(verifier)
  ) {
    return res.status(400).json({ error: "Invalid sign-in response" });
  }
  try {
    const challenge = createHash("sha256").update(verifier).digest("hex");
    const payload = await consumeOAuthHandoff(code, challenge);
    if (!payload)
      return res
        .status(401)
        .json({ error: "Sign-in expired. Please sign in again." });
    const { mobileChallenge: _challenge, ...account } = payload;
    return res.status(200).json(account);
  } catch {
    return res
      .status(500)
      .json({ error: "Could not finish sign-in. Please try again." });
  }
}
