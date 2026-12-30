import type { EventTemplate } from "nostr-tools";
import type { SellerActionAuthTag } from "@self-sown/nostr";
import { createSellerActionAuthEventTemplate } from "@self-sown/nostr";

export async function signedFarmMapFetch(
  signer: { sign: (event: EventTemplate) => Promise<unknown> },
  pubkey: string,
  action: SellerActionAuthTag,
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: Record<string, unknown>,
  fields?: Record<string, string>
): Promise<Response> {
  const signedEvent = await signer.sign(
    createSellerActionAuthEventTemplate(pubkey, action, {
      method,
      path,
      fields,
    })
  );
  const url =
    method === "GET"
      ? `${path}?signedEvent=${encodeURIComponent(JSON.stringify(signedEvent))}`
      : path;
  return fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body:
      method === "GET"
        ? undefined
        : JSON.stringify({ ...(body ?? {}), pubkey, signedEvent }),
  });
}
