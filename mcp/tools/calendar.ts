import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { act, request, ownerActions } from "@/utils/calendar/actions";
import { CalendarError } from "@/utils/calendar/model";
import {
  type ApiKeyRecord,
  canUsePurchaseTools,
  canUseSellerWriteTools,
  getAgentSigner,
} from "@/utils/mcp/auth";
import { registerTool } from "./register-tool";
export function registerCalendar(server: McpServer, key?: ApiKeyRecord) {
  registerTool(
    server,
    "stall_calendar",
    "list seller events (seller hex); code, book, manage, change or cancel a reservation using a private random 32-byte hex token. Pass slot key and from (Unix seconds), ordered answers and optional verified contact, consent and offsets in minutes. rsvp requires explicit public signed 31925. Seller full access: dashboard, save whole series + design with version, cancelBooking by id, publish pending NIP-52 with signer or signed batch. Never publish guest information.",
    request.shape,
    async (input) => {
      try {
        const owner =
          key && canUseSellerWriteTools(key) ? key.pubkey : undefined;
        const agent =
          key && owner && input.action === "publish"
            ? await getAgentSigner(key)
            : null;
        if (
          ((!key || !canUsePurchaseTools(key)) && input.action !== "list") ||
          (ownerActions.includes(input.action) && !owner)
        )
          throw new CalendarError("Insufficient calendar permission.");
        const result = await act(
          input,
          owner,
          `mcp:${key?.id ?? "public"}`,
          agent && agent.pubkey === owner
            ? agent.signer.sign.bind(agent.signer)
            : undefined
        );
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
        };
      } catch (e) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text:
                e instanceof CalendarError
                  ? e.message
                  : "Calendar request failed.",
            },
          ],
        };
      }
    }
  );
}
