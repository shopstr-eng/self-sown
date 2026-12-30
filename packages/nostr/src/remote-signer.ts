import {
  finalizeEvent,
  nip04,
  nip19,
  nip44,
  verifyEvent,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import { BunkerSigner } from "nostr-tools/nip46";
import type { SellerSession } from "@self-sown/domain";

const signers = new Map<string, BunkerSigner>();
let onAuth: ((url: string) => void) | undefined;
export function setSellerBunkerAuthHandler(handler: (url: string) => void) {
  onAuth = handler;
}
export function closeSellerBunkerConnections() {
  for (const signer of signers.values()) void signer.close().catch(() => {});
  signers.clear();
}
async function bounded<T>(signer: BunkerSigner, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          void signer.close().catch(() => {});
          for (const [key, value] of signers)
            if (value === signer) signers.delete(key);
          reject(
            new Error(
              "Nostr signer did not respond. Approve the request in your signer and try again."
            )
          );
        }, 60_000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function secret(nsec: string): Uint8Array {
  const key = nip19.decode(nsec);
  if (key.type !== "nsec") throw new Error("Invalid signer key.");
  return key.data;
}
export function getSellerBunkerSigner(session: SellerSession): BunkerSigner {
  const config = session.bunker;
  if (
    session.authMethod !== "bunker" ||
    !config ||
    !/^[a-f0-9]{64}$/.test(config.pubkey) ||
    !config.relays.length ||
    config.relays.length > 10 ||
    config.relays.some((relay) => {
      try {
        return new URL(relay).protocol !== "wss:";
      } catch {
        return true;
      }
    })
  )
    throw new Error("Invalid remote signer session.");
  const key = `${config.pubkey}:${config.relays.join(",")}:${config.clientNsec}`;
  let signer = signers.get(key);
  if (!signer) {
    signer = BunkerSigner.fromBunker(
      secret(config.clientNsec),
      {
        pubkey: config.pubkey,
        relays: config.relays,
        secret: config.secret ?? null,
      },
      {
        onauth: (url) => {
          try {
            if (new URL(url).protocol === "https:") onAuth?.(url);
          } catch {
            /* Invalid signer URL. */
          }
        },
      }
    );
    signers.set(key, signer);
  }
  return signer;
}
export async function connectSellerBunker(
  session: SellerSession
): Promise<string> {
  const signer = getSellerBunkerSigner(session);
  await bounded(
    signer,
    signer.connect({ name: "Self-sown", url: "https://self-sown.com" })
  );
  return bounded(signer, signer.getPublicKey());
}
export async function signSellerEvent(
  session: SellerSession,
  template: EventTemplate
): Promise<Event> {
  if (session.authMethod !== "bunker")
    return finalizeEvent(template, secret(session.nsec));
  const signer = getSellerBunkerSigner(session);
  const event = await bounded(signer, signer.signEvent(template));
  if (
    event.pubkey !== session.pubkey ||
    !verifyEvent(event) ||
    event.kind !== template.kind ||
    event.created_at !== template.created_at ||
    event.content !== template.content ||
    JSON.stringify(event.tags) !== JSON.stringify(template.tags)
  ) {
    throw new Error(
      "The remote signer returned an invalid or substituted event."
    );
  }
  return event;
}
export async function sellerEncrypt(
  session: SellerSession,
  pubkey: string,
  content: string,
  version: "nip04" | "nip44"
): Promise<string> {
  if (session.authMethod === "bunker") {
    const signer = getSellerBunkerSigner(session);
    return bounded(
      signer,
      version === "nip44"
        ? signer.nip44Encrypt(pubkey, content)
        : signer.nip04Encrypt(pubkey, content)
    );
  }
  return version === "nip44"
    ? nip44.encrypt(
        content,
        nip44.getConversationKey(secret(session.nsec), pubkey)
      )
    : nip04.encrypt(secret(session.nsec), pubkey, content);
}
export async function sellerDecrypt(
  session: SellerSession,
  pubkey: string,
  content: string
): Promise<string> {
  if (session.authMethod === "bunker") {
    const signer = getSellerBunkerSigner(session);
    return bounded(signer, signer.nip44Decrypt(pubkey, content));
  }
  return nip44.decrypt(
    content,
    nip44.getConversationKey(secret(session.nsec), pubkey)
  );
}
