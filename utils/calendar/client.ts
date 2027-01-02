import type { EventTemplate } from "nostr-tools";
import type { Call } from "./model";
export function calendarClient(
  seller: string,
  sign?: (event: EventTemplate) => Promise<unknown>,
  base = ""
): Call {
  return async (action, data = {}) => {
    const input: Record<string, unknown> = { ...data, seller, action };
    let signedEvent;
    if (action === "publish" || action === "rsvp") {
      if (!sign || !Array.isArray(data.templates))
        throw Error("Sign in to publish.");
      const signed = [];
      for (const t of data.templates) {
        if (
          !(action === "publish" ? [31922, 31923, 31924, 5] : [31925]).includes(
            t.kind
          )
        )
          throw Error("Invalid calendar event.");
        if (
          t.kind === 5 &&
          !t.tags.every(([name, value]: string[]) =>
            name === "k"
              ? ["31922", "31923", "31924"].includes(value ?? "")
              : name === "a" &&
                // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- The dynamic pattern is escaped or built from a validated constant.
                new RegExp(
                  `^3192[234]:${seller.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(ss-|self-sown$)`
                ).test(value ?? "")
          )
        )
          throw Error("Invalid calendar deletion.");
        signed.push(
          await sign({
            ...t,
            created_at: Math.max(t.created_at, Math.floor(Date.now() / 1000)),
          })
        );
      }
      input.signed = signed;
      delete input.templates;
    }
    if (
      ["dashboard", "preview", "save", "cancelBooking", "publish"].includes(
        action
      )
    ) {
      if (!sign) throw Error("Sign in to manage your calendar.");
      signedEvent = await sign({
        kind: 27235,
        created_at: Math.floor(Date.now() / 1000),
        content: "",
        tags: [
          ["action", "calendar"],
          ["method", "POST"],
          ["path", "/api/calendar"],
          ["pubkey", seller],
          ["payload", JSON.stringify(input)],
          ["nonce", Math.random().toString(36)],
        ],
      });
    }
    const res = await fetch(base + "/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input, signedEvent }),
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error || "Calendar unavailable");
    return result;
  };
}
