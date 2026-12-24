import CryptoJS from "crypto-js";
import { SimplePool, type Event, type EventTemplate } from "nostr-tools";
import type {
  DeletionReceipt,
  DeletionScope,
  DeletionRelayResult,
} from "@self-sown/domain";

export function createDeletionClient(options: {
  baseUrl: string;
  sign: (event: EventTemplate) => Promise<Event>;
  expectedPubkey?: string;
  relays: string[];
  fetchImpl?: typeof fetch;
}) {
  const endpoint = `${options.baseUrl.replace(/\/+$/, "")}/api/privacy/deletion`;
  async function sign(template: EventTemplate) {
    const event = await options.sign(template);
    if (options.expectedPubkey && event.pubkey !== options.expectedPubkey)
      throw new Error(
        "Your signer is using a different Nostr identity. Sign out and sign back in before requesting deletion."
      );
    return event;
  }
  async function call(
    body: Record<string, unknown>
  ): Promise<DeletionReceipt & { signedEvents?: Event[] }> {
    const payload = JSON.stringify(body);
    const proof = await sign({
      kind: 27235,
      content: "",
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ["u", endpoint],
        ["method", "POST"],
        ["payload", CryptoJS.SHA256(payload).toString(CryptoJS.enc.Hex)],
      ],
    });
    const authorization = CryptoJS.enc.Base64.stringify(
      CryptoJS.enc.Utf8.parse(JSON.stringify(proof))
    );
    const response = await (options.fetchImpl ?? fetch)(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Nostr ${authorization}`,
      },
      body: payload,
    });
    const data = (await response.json()) as DeletionReceipt & {
      signedEvents?: Event[];
      error?: string;
    };
    if (!response.ok)
      throw new Error(
        data.error || "The deletion request could not be processed."
      );
    return data;
  }
  async function sendRelays(receipt: DeletionReceipt, events: Event[]) {
    const pool = new SimplePool();
    const results: DeletionRelayResult[] = new Array(receipt.relays.length);
    const deadline = Date.now() + 30000;
    let nextRelay = 0;
    try {
      // Bound sockets and time spent in a mobile foreground action. Unattempted
      // batches remain explicitly pending and can be retried from the saved ID.
      await Promise.all(
        Array.from({ length: Math.min(4, receipt.relays.length) }, async () => {
          while (nextRelay < receipt.relays.length) {
            const index = nextRelay++;
            const relay = receipt.relays[index]!;
            const previous = receipt.relayResults.find(
              (result) => result.relay === relay
            );
            const acknowledged = new Set(
              previous?.acceptedEventIds ??
                (previous?.accepted === events.length
                  ? events.map((event) => event.id)
                  : [])
            );
            let failed = 0;
            for (const event of events) {
              if (acknowledged.has(event.id)) continue;
              const remaining = deadline - Date.now();
              if (remaining <= 0) break;
              let timer: ReturnType<typeof setTimeout> | undefined;
              try {
                await Promise.race([
                  Promise.all(pool.publish([relay], event)),
                  new Promise<never>((_, reject) => {
                    timer = setTimeout(
                      () =>
                        reject(
                          new Error("Relay did not acknowledge deletion.")
                        ),
                      Math.min(10000, remaining)
                    );
                  }),
                ]);
                acknowledged.add(event.id);
              } catch {
                failed++;
              } finally {
                if (timer) clearTimeout(timer);
              }
            }
            const accepted = acknowledged.size;
            const pending = events.length - accepted - failed;
            results[index] = {
              relay,
              accepted,
              failed,
              ...(pending ? { pending } : {}),
              ...(accepted ? { acceptedEventIds: [...acknowledged] } : {}),
            };
          }
        })
      );
    } finally {
      pool.close(receipt.relays);
    }
    return call({ operation: "relay-status", requestId: receipt.id, results });
  }
  return {
    prepare: (scope: DeletionScope, requestId: string = crypto.randomUUID()) =>
      call({
        operation: "prepare",
        requestId,
        ...scope,
        relays: options.relays,
      }),
    status: (requestId: string) => call({ operation: "status", requestId }),
    execute: async (receipt: DeletionReceipt) => {
      if (receipt.blockers.length) throw new Error(receipt.blockers.join(" "));
      // All signatures must succeed before any credentials/cache are removed.
      const signedEvents: Event[] = [];
      for (const template of receipt.templates)
        signedEvents.push(
          await sign({
            ...template,
            tags: template.tags.map((tag) => [...tag]),
          })
        );
      const removed = await call({
        operation: "execute",
        requestId: receipt.id,
        confirmed: true,
        signedEvents,
      });
      return sendRelays(removed, removed.signedEvents ?? signedEvents);
    },
    retryRelays: async (requestId: string) => {
      const receipt = await call({ operation: "status", requestId });
      if (receipt.status === "prepared")
        throw new Error("Confirm local deletion first.");
      return sendRelays(receipt, receipt.signedEvents ?? []);
    },
  };
}
