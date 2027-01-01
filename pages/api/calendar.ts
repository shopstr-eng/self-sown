import type { NextApiRequest, NextApiResponse } from "next";
import { ZodError } from "zod";
import { act, ownerActions } from "@/utils/calendar/actions";
import { CalendarError } from "@/utils/calendar/model";
import { processReminders } from "@/utils/calendar/store";
import { verifyAndConsumeSignedRequestProof } from "@/utils/mcp/request-proof-server";
import { ensureTablesInitialized } from "@/utils/db/db-service";
import {
  initializeApiKeysTable,
  authenticateRequest,
  getAgentSigner,
} from "@/utils/mcp/auth";
import { getRequestIp } from "@/utils/rate-limit";
import { authorizeFlowJob } from "@/utils/cron-auth";
export const config = { api: { bodyParser: { sizeLimit: "512kb" } } };
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === "GET") {
    if (!authorizeFlowJob(req)) return res.status(405).end();
    return res.json(await processReminders());
  }
  if (req.method !== "POST") return res.status(405).end();
  try {
    if (
      process.env.FLOW_PROCESSOR_SECRET &&
      req.headers["x-flow-processor-secret"] ===
        process.env.FLOW_PROCESSOR_SECRET
    )
      return res.json(await processReminders());
    const { input, signedEvent } = req.body || {};
    let owner, sign;
    if (ownerActions.includes(input?.action)) {
      await ensureTablesInitialized();
      if (req.headers.authorization) {
        await initializeApiKeysTable();
        const key = await authenticateRequest(req, res, "full_access");
        if (!key) return;
        owner = key.pubkey;
        if (input.action === "publish") {
          const agent = await getAgentSigner(key);
          if (agent?.pubkey === owner)
            sign = agent.signer.sign.bind(agent.signer);
        }
      } else {
        const result = await verifyAndConsumeSignedRequestProof(signedEvent, {
          action: "calendar",
          method: "POST",
          path: "/api/calendar",
          pubkey: input.seller,
          fields: { payload: JSON.stringify(input) },
        });
        if (!result.ok)
          return res.status(result.status).json({ error: result.error });
        owner = signedEvent.pubkey;
      }
    }
    return res.json(await act(input, owner, getRequestIp(req), sign));
  } catch (e) {
    return res
      .status(e instanceof CalendarError || e instanceof ZodError ? 400 : 500)
      .json({
        error:
          e instanceof CalendarError
            ? e.message
            : e instanceof ZodError
              ? "Check calendar input: " + e.issues[0]?.path.join(".")
              : "Calendar unavailable. Check dates and retry.",
      });
  }
}
