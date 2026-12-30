import type { NextApiRequest, NextApiResponse } from "next";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import { verifyNip98Request } from "@/utils/nostr/nip98-auth";
import { applyRateLimit } from "@/utils/rate-limit";
import {
  DeletionError,
  processDeletionOperation,
} from "@/utils/privacy/deletion";

export const config = { api: { bodyParser: { sizeLimit: "8mb" } } };
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed." });
  if (
    !(await applyRateLimit(req, res, "privacy-deletion:ip", {
      limit: 30,
      windowMs: 60000,
    }))
  )
    return;
  const auth = await verifyNip98Request(req, "POST", req.body);
  if (!auth.ok) return res.status(401).json({ error: auth.error });
  if (
    !(await applyRateLimit(
      req,
      res,
      "privacy-deletion:owner",
      { limit: 20, windowMs: 60000 },
      auth.pubkey
    ))
  )
    return;
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
    return res.status(400).json({ error: "A deletion operation is required." });
  if (
    req.body.operation === "prepare" &&
    !(await applyRateLimit(
      req,
      res,
      "privacy-deletion:previews",
      { limit: 12, windowMs: 3600000 },
      auth.pubkey
    ))
  )
    return;
  try {
    await ensureTablesInitialized();
    return res
      .status(200)
      .json(await processDeletionOperation(getDbPool(), auth.pubkey, req.body));
  } catch (error) {
    if (error instanceof DeletionError)
      return res.status(error.status).json({ error: error.message });
    if (
      error instanceof Error &&
      /Choose|Invalid deletion|Invalid data/.test(error.message)
    )
      return res.status(400).json({ error: error.message });
    const code =
      error && typeof error === "object" && "code" in error
        ? error.code
        : undefined;
    console.error(
      "Privacy deletion could not be confirmed. Check the saved request status.",
      {
        operation: ["prepare", "execute", "status", "relay-status"].includes(
          req.body.operation
        )
          ? req.body.operation
          : "unknown",
        code:
          typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)
            ? code
            : "unknown",
      }
    );
    return res.status(503).json({
      error:
        "The request could not be confirmed. Check its saved status or retry the same request; database deletion is atomic.",
    });
  }
}
