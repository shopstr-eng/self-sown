import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SellerSession } from "@self-sown/domain";
import {
  publishSignedEvent,
  cacheSignedEvent,
  sellerDecrypt,
  sellerEncrypt,
  signSellerEvent,
} from "@self-sown/nostr";
import { nip19, SimplePool, verifyEvent, type Event } from "nostr-tools";
import {
  buildReport,
  requirePubkey,
  setMuteListAccount,
  updateBlockedAccounts,
  type ReportReason,
} from "./content-safety";
import { getApiBaseUrl } from "./api-base-url";

export const safetyQueryKey = (pubkey: string) =>
  ["content-safety", pubkey] as const;
export const safetyStorageKey = (pubkey: string) =>
  `self-sown:blocked-accounts:${requirePubkey(pubkey)}`;
const mutations = new Map<string, Promise<unknown>>();

async function withReceiptDeadline<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "No confirmation arrived in time. The event may still reach relays; try again later."
              )
            ),
          12000
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Serialize read/modify/write operations per account without locking other users.
async function serialize<T>(
  owner: string,
  operation: () => Promise<T>
): Promise<T> {
  const previous = mutations.get(owner) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  mutations.set(owner, current);
  try {
    return await current;
  } finally {
    if (mutations.get(owner) === current) mutations.delete(owner);
  }
}

export async function loadBlockedAccounts(owner: string): Promise<string[]> {
  const raw = await AsyncStorage.getItem(safetyStorageKey(owner));
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((key) => typeof key !== "string"))
    throw new Error("The saved block list could not be read.");
  return [...new Set(parsed.map((key) => requirePubkey(key as string)))];
}

export function setAccountBlocked(
  owner: string,
  target: string,
  blocked: boolean
) {
  return serialize(owner, async () => {
    const accounts = updateBlockedAccounts(
      await loadBlockedAccounts(owner),
      owner,
      target,
      blocked
    );
    await AsyncStorage.setItem(
      safetyStorageKey(owner),
      JSON.stringify(accounts)
    );
    return accounts;
  });
}

export function decodeSafetyPubkey(value: string): string {
  const text = value.trim().replace(/^nostr:/i, "");
  if (/^[a-f0-9]{64}$/i.test(text)) return requirePubkey(text);
  const decoded = nip19.decode(text);
  if (decoded.type !== "npub" && decoded.type !== "nprofile")
    throw new Error(
      "Use an npub, nprofile, or hexadecimal public key. Never paste a private key."
    );
  return requirePubkey(
    decoded.type === "npub" ? decoded.data : decoded.data.pubkey
  );
}

export async function reportPublicContent(
  session: SellerSession,
  target: { pubkey: string; eventId?: string },
  reason: ReportReason
) {
  const event = await signSellerEvent(
    session,
    buildReport({
      owner: session.pubkey,
      ...target,
      reason,
    })
  );
  await withReceiptDeadline(publishSignedEvent(session, event));
  try {
    await withReceiptDeadline(cacheSignedEvent(getApiBaseUrl(), event));
    return { event, cached: true };
  } catch {
    // Relay acceptance and Self-sown receipt are different outcomes.
    return { event, cached: false };
  }
}

function relaysFor(session: SellerSession) {
  const relays = [...new Set([...session.relays, ...session.writeRelays])];
  if (!relays.length)
    throw new Error("Configure your Nostr relays before syncing.");
  return relays;
}

async function fetchMuteList(session: SellerSession): Promise<Event | null> {
  const relays = relaysFor(session);
  const pool = new SimplePool();
  try {
    // Require EOSE from every configured relay. An offline read must never
    // masquerade as an empty list and overwrite existing mute entries.
    const batches = await Promise.all(
      relays.map(
        (url) =>
          new Promise<Event[]>((resolve, reject) => {
            const events: Event[] = [];
            let subscription: ReturnType<typeof pool.subscribeMany> | undefined;
            let finished = false;
            const finish = (error?: Error) => {
              if (finished) return;
              finished = true;
              clearTimeout(timer);
              subscription?.close();
              if (error) reject(error);
              else resolve(events);
            };
            const timer = setTimeout(
              () =>
                finish(
                  new Error(
                    "A relay did not finish loading your mute list. Nothing was overwritten; try again later."
                  )
                ),
              8000
            );
            subscription = pool.subscribeMany(
              [url],
              { kinds: [10000], authors: [session.pubkey], limit: 1 },
              {
                onevent(event) {
                  if (
                    event.kind === 10000 &&
                    event.pubkey === session.pubkey &&
                    verifyEvent(event)
                  ) {
                    if (event.created_at > Math.floor(Date.now() / 1000) + 60) {
                      finish(
                        new Error(
                          "Your mute list has a future timestamp. Nothing was overwritten; correct the originating client's clock before syncing."
                        )
                      );
                    } else {
                      events.push(event);
                    }
                  }
                },
                oneose: () => finish(),
                onclose: () =>
                  finish(
                    new Error(
                      "A relay could not be read. Your existing mute list was not overwritten."
                    )
                  ),
              }
            );
          })
      )
    );
    return (
      batches
        .flat()
        .sort(
          (a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id)
        )[0] ?? null
    );
  } finally {
    pool.close(relays);
  }
}

async function privateMuteTags(session: SellerSession, event: Event | null) {
  if (!event?.content) return [] as string[][];
  if (event.content.includes("?iv="))
    throw new Error(
      "This mute list uses legacy NIP-04 encryption. Migrate it in a compatible client before syncing here; nothing was overwritten."
    );
  const decoded: unknown = JSON.parse(
    await sellerDecrypt(session, session.pubkey, event.content)
  );
  if (
    !Array.isArray(decoded) ||
    decoded.some(
      (tag) =>
        !Array.isArray(tag) || tag.some((value) => typeof value !== "string")
    )
  )
    throw new Error(
      "Your encrypted mute list could not be read. Nothing was overwritten."
    );
  return decoded as string[][];
}

function accountTags(tags: string[][], owner: string): string[] {
  return tags.flatMap((tag) =>
    tag[0] === "p" &&
    /^[a-f0-9]{64}$/i.test(tag[1] ?? "") &&
    tag[1]?.toLowerCase() !== owner
      ? [tag[1]!.toLowerCase()]
      : []
  );
}

export function importBlockedAccounts(session: SellerSession) {
  return serialize(session.pubkey, async () => {
    const event = await fetchMuteList(session);
    const privateTags = await privateMuteTags(session, event);
    const accounts = [
      ...new Set([
        ...(await loadBlockedAccounts(session.pubkey)),
        ...accountTags(
          [...(event?.tags ?? []), ...privateTags],
          session.pubkey
        ),
      ]),
    ];
    try {
      await AsyncStorage.setItem(
        safetyStorageKey(session.pubkey),
        JSON.stringify(accounts)
      );
    } catch {
      throw new Error(
        "This device could not save the imported block list. No relay data was changed."
      );
    }
    return accounts;
  });
}

export function syncAccountBlock(
  session: SellerSession,
  target: string,
  blocked: boolean
) {
  return serialize(session.pubkey, async () => {
    updateBlockedAccounts([], session.pubkey, target, blocked);
    const current = await fetchMuteList(session);
    const privateTags = await privateMuteTags(session, current);
    const next = setMuteListAccount(
      current?.tags ?? [],
      privateTags,
      target,
      blocked
    );
    const event = await signSellerEvent(session, {
      kind: 10000,
      created_at: Math.max(
        Math.floor(Date.now() / 1000),
        (current?.created_at ?? 0) + 1
      ),
      tags: next.publicTags,
      content: await sellerEncrypt(
        session,
        session.pubkey,
        JSON.stringify(next.privateTags),
        "nip44"
      ),
    });
    await withReceiptDeadline(publishSignedEvent(session, event));
    const all = accountTags(
      [...next.publicTags, ...next.privateTags],
      session.pubkey
    );
    const merged = [
      ...new Set([...(await loadBlockedAccounts(session.pubkey)), ...all]),
    ];
    const accounts = updateBlockedAccounts(
      merged,
      session.pubkey,
      target,
      blocked
    );
    try {
      await AsyncStorage.setItem(
        safetyStorageKey(session.pubkey),
        JSON.stringify(accounts)
      );
    } catch {
      throw new Error(
        "The mute list reached a relay, but this device could not save its block list. Retry syncing before relying on local blocking."
      );
    }
    return accounts;
  });
}
