import {
  requirePublicContent,
  requirePublicUpload,
} from "@/utils/content-policy";
import {
  EventTemplate,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  getEventHash,
  nip19,
  nip44,
} from "nostr-tools";
import { v4 as uuidv4 } from "uuid";
import CryptoJS from "crypto-js";
import {
  Community,
  CommunityRelays,
  NostrEvent,
  ProductFormValues,
  SavedAddress,
} from "@/utils/types/types";
import { ProductData } from "@/utils/parsers/product-parser-functions";
import { normalizeMarketplaceDiscoveryTag } from "@/utils/parsers/product-tag-helpers";
import { Proof } from "@cashu/cashu-ts";
import { NostrSigner } from "@/utils/nostr/signers/nostr-signer";
import { NostrManager } from "@/utils/nostr/nostr-manager";
import {
  cacheEventToDatabase,
  deleteEventsFromDatabase,
} from "@/utils/db/db-client";
import {
  buildDeleteCachedEventsProof,
  buildSignedHttpRequestProofTemplate,
} from "@/utils/nostr/request-auth";
import { newPromiseWithTimeout } from "@/utils/timeout";
import { getLocalStorageJson } from "@/utils/safe-json";
import { SITE_URL } from "@/utils/site-url";
import {
  BLOG_POST_KIND,
  buildBlogPostTags,
  DEFAULT_SELLER_RELAYS,
  BLASTR_RELAY,
  withProductPageConfig,
  type BlogPostDraft,
  type StorefrontProductPageConfig,
} from "@self-sown/domain";
import {
  encryptNIP46SignerCredentials,
  type NIP46SignerCredentials,
} from "@/utils/nostr/nip46-encryption";

export const REPORT_TYPES = [
  "nudity",
  "malware",
  "profanity",
  "illegal",
  "spam",
  "impersonation",
  "other",
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

function containsRelay(relays: string[], relay: string): boolean {
  return relays.some((r) => r.includes(relay));
}

function generateRandomTimestamp(): number {
  const now = Math.floor(Date.now() / 1000);
  const twoDaysInMilliseconds = 172800;
  const randomSeconds = Math.floor(Math.random() * (twoDaysInMilliseconds + 1));
  const randomTimestamp = now - randomSeconds;
  return randomTimestamp;
}

export async function generateKeys(): Promise<{ nsec: string; npub: string }> {
  const sk = generateSecretKey();
  const nsec = nip19.nsecEncode(sk);

  const pk = getPublicKey(sk);
  const npub = nip19.npubEncode(pk);

  return { nsec, npub };
}

export async function deleteEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  event_ids_to_delete: string[],
  deletedKind?: number
) {
  const deletionEvent = createNostrDeleteEvent(
    event_ids_to_delete,
    "Self-sown deletion request",
    deletedKind
  );

  await finalizeAndSendNostrEvent(signer, nostr, deletionEvent);

  // Delete from database via API
  const pubkey = await signer.getPubKey();
  const signedRequestProof = await signer.sign(
    buildSignedHttpRequestProofTemplate(
      buildDeleteCachedEventsProof({
        pubkey,
        eventIds: event_ids_to_delete,
      })
    )
  );

  deleteEventsFromDatabase(event_ids_to_delete, signedRequestProof).catch(
    (error) => console.error("Failed to delete events from database:", error)
  );
}

/**
 * Sign + cache + publish a NIP-23 (kind:30023) blog post. The draft's `dTag`
 * is the stable addressable id — reuse it to edit (publish a newer version that
 * replaces the old one) or generate a fresh one (uuid) for a new post. The
 * markdown body is carried on `content`; tags are built by the shared domain
 * helper, which http(s)-validates the image + optional link-out URL.
 */
export async function createNostrBlogPost(
  nostr: NostrManager,
  signer: NostrSigner,
  draft: BlogPostDraft,
  options: FinalizeAndSendOptions = {}
) {
  if (!signer) throw new Error("Login required");
  if (!nostr) throw new Error("Nostr writer required");

  const created_at = Math.floor(Date.now() / 1000);
  const tags = buildBlogPostTags(draft, created_at);

  const event: EventTemplate = {
    kind: BLOG_POST_KIND,
    created_at,
    tags,
    content: typeof draft.content === "string" ? draft.content : "",
  };

  return finalizeAndSendNostrEvent(signer, nostr, event, options);
}

/**
 * Sign a NIP-23 (kind:30023) blog post WITHOUT publishing it to relays or
 * caching it. Used for drafts and scheduled posts: the signed event is held in
 * our server store and only broadcast at publish / scheduled-publish time. Pass
 * `createdAt` to stamp the event at a future scheduled time so it sorts ahead of
 * any current version once published; defaults to now (for plain drafts).
 */
export async function signNostrBlogPost(
  signer: NostrSigner,
  draft: BlogPostDraft,
  createdAt?: number
): Promise<NostrEvent> {
  if (!signer) throw new Error("Login required");

  const created_at =
    typeof createdAt === "number" && Number.isFinite(createdAt)
      ? Math.floor(createdAt)
      : Math.floor(Date.now() / 1000);
  const tags = buildBlogPostTags(draft, created_at);

  const event: EventTemplate = {
    kind: BLOG_POST_KIND,
    created_at,
    tags,
    content: typeof draft.content === "string" ? draft.content : "",
  };

  return (await signer.sign(event)) as NostrEvent;
}

export function createNostrDeleteEvent(
  event_ids: string[],
  content: string,
  deletedKind?: number
): EventTemplate {
  const msg: EventTemplate = {
    kind: 5,
    content: content,
    tags: [
      ...event_ids.map((id) => ["e", id]),
      ...(deletedKind !== undefined ? [["k", deletedKind.toString()]] : []),
    ],
    created_at: Math.floor(Date.now() / 1000),
  };

  return msg;
}

interface BunkerTokenParams {
  remotePubkey: string;
  relays: string[];
  secret?: string;
}

export function parseBunkerToken(token: string): BunkerTokenParams | null {
  try {
    if (!token.startsWith("bunker://")) {
      return null;
    }

    // Extract the basic parts using URL
    const url = new URL(token.replace("bunker://", "https://"));

    // Get pubkey (hostname in URL)
    const remotePubkey = url.hostname;

    // Get relays from query params (can have multiple relay params)
    const relays = url.searchParams.getAll("relay");

    // Get optional secret
    const secret = url.searchParams.get("secret") || undefined;

    return {
      remotePubkey,
      relays,
      secret,
    };
  } catch (error) {
    console.error("Failed to parse bunker token:", error);
    return null;
  }
}

export async function createNostrProfileEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  stringifiedContent: string
) {
  const profileContent: EventTemplate = {
    created_at: Math.floor(Date.now() / 1000),
    content: stringifiedContent,
    kind: 0,
    tags: [],
  };
  // finalizeAndSendNostrEvent already caches the signed event to the database
  // before returning. With waitForRelayPublish: false the save resolves as soon
  // as it's signed + cached, so the user isn't blocked on slow relays.
  return finalizeAndSendNostrEvent(signer, nostr, profileContent, {
    waitForRelayPublish: false,
  });
}

export async function PostListing(
  values: ProductFormValues,
  signer: NostrSigner,
  isLoggedIn: boolean,
  nostr: NostrManager
) {
  const { relays } = getLocalStorageData();

  if (!signer || !isLoggedIn) throw new Error("Login required");
  const userPubkey = await signer.getPubKey();

  if (!nostr) throw new Error("Nostr writer required");

  const summary = values.find(([key]) => key === "summary")?.[1] || "";

  const created_at = Math.floor(Date.now() / 1000);
  const updatedValues = [...values, ["published_at", String(created_at)]];

  const event: EventTemplate = {
    created_at: created_at,
    kind: 30402,
    tags: updatedValues,
    content: summary,
  };

  const handlerDTag = uuidv4();

  const origin =
    window && typeof window !== undefined ? window.location.origin : SITE_URL;

  const handlerEvent: EventTemplate = {
    kind: 31990,
    tags: [
      ["d", handlerDTag],
      ["k", "30402"],
      ["web", `${origin}/marketplace/<bech-32>`, "npub"],
      ["web", `${origin}/listing/<bech-32>`, "naddr"],
    ],
    content: "",
    created_at: Math.floor(Date.now() / 1000),
  };

  const recEvent: EventTemplate = {
    kind: 31989,
    tags: [
      ["d", "30402"],
      ["a", "31990:" + userPubkey! + ":" + handlerDTag!, relays[0]!, "web"],
    ],
    content: "",
    created_at: Math.floor(Date.now() / 1000),
  };

  // Publish the primary listing event and await it so we can return the
  // signed event to the caller. The recommendation (NIP-89 kind 31989) and
  // handler (kind 31990) events are non-critical metadata used for app
  // discovery — fire them in the background so a slow / unreachable relay
  // can't keep the publish UI spinning.
  const signedEvent = await finalizeAndSendNostrEvent(signer, nostr, event);

  void finalizeAndSendNostrEvent(signer, nostr, recEvent).catch((err) =>
    console.warn("Failed to publish recommendation event:", err)
  );
  void finalizeAndSendNostrEvent(signer, nostr, handlerEvent).catch((err) =>
    console.warn("Failed to publish handler event:", err)
  );

  return signedEvent;
}

export async function republishProductWithPageConfig(
  rawEvent: NostrEvent,
  pageConfig: unknown,
  signer: NostrSigner,
  nostr: NostrManager
) {
  if (!signer) throw new Error("Signer required");
  if (!nostr) throw new Error("Nostr writer required");

  // Replacement events must carry the canonical discovery tag, not the
  // legacy MilkMarket one a pre-rebrand listing may still have. The
  // page_config strip/append is the shared domain helper the mobile
  // republish uses too.
  const tags = withProductPageConfig(
    normalizeMarketplaceDiscoveryTag(
      rawEvent.tags.filter((t) => t[0] !== "published_at")
    ),
    pageConfig as StorefrontProductPageConfig | null
  );
  const created_at = Math.floor(Date.now() / 1000);
  tags.push(["published_at", String(created_at)]);

  const event: EventTemplate = {
    created_at,
    kind: 30402,
    tags,
    content: rawEvent.content || "",
  };

  return finalizeAndSendNostrEvent(signer, nostr, event);
}

/**
 * Build the NIP-99 ["parcel", weight, length?, width?, height?] tag from a set
 * of package measurements. Weight is required and must be a positive number;
 * the optional dimensions are emitted only when positive, and trailing empty
 * dimensions are trimmed so we never write zero-padded values. Returns null
 * when there is no usable weight (so the caller can omit the tag entirely).
 *
 * This is the single source of truth for parcel-tag shape so the product
 * editor and the "apply template to listings" flow stay byte-compatible with
 * what checkout/shipping-rate code reads back.
 */
export function buildParcelTag(parcel: {
  weightOz: number | string | null | undefined;
  lengthIn?: number | string | null;
  widthIn?: number | string | null;
  heightIn?: number | string | null;
}): [string, ...string[]] | null {
  const toPositive = (v: number | string | null | undefined): number => {
    if (v === null || v === undefined || v === "") return NaN;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : NaN;
  };
  const weight = toPositive(parcel.weightOz);
  if (!Number.isFinite(weight)) return null;
  const len = toPositive(parcel.lengthIn);
  const wid = toPositive(parcel.widthIn);
  const hei = toPositive(parcel.heightIn);
  const tag: string[] = ["parcel", String(weight)];
  tag.push(Number.isFinite(len) ? String(len) : "");
  tag.push(Number.isFinite(wid) ? String(wid) : "");
  tag.push(Number.isFinite(hei) ? String(hei) : "");
  while (tag.length > 2 && tag[tag.length - 1] === "") {
    tag.pop();
  }
  return tag as [string, ...string[]];
}

/**
 * Re-publish an existing product listing (kind 30402) with a new parcel tag,
 * preserving every other tag (including the replaceable `d` tag and
 * `ship_from_zip` origin) so the listing is UPDATED, not forked. Used by the
 * Settings → Shipping "apply parcel template to listings" flow.
 *
 * Optionally stamps a `ship_from_zip` origin from the seller's shipping
 * defaults, but ONLY when the listing doesn't already carry one — an explicit
 * per-listing origin always wins. Live USPS rates at checkout need both a
 * parcel weight AND an origin ZIP, so applying a template without an origin
 * would still fall back to the fixed rate; stamping the default closes that gap.
 */
export async function republishProductWithParcel(
  rawEvent: NostrEvent,
  parcel: {
    weightOz: number | string | null | undefined;
    lengthIn?: number | string | null;
    widthIn?: number | string | null;
    heightIn?: number | string | null;
  },
  signer: NostrSigner,
  nostr: NostrManager,
  origin?: {
    shipFromZip?: string | null;
    shipFromCountry?: string | null;
  }
) {
  if (!signer) throw new Error("Signer required");
  if (!nostr) throw new Error("Nostr writer required");

  const parcelTag = buildParcelTag(parcel);
  if (!parcelTag) throw new Error("Parcel template needs a valid weight");

  // Replacement events must carry the canonical discovery tag, not the
  // legacy MilkMarket one a pre-rebrand listing may still have.
  const tags = normalizeMarketplaceDiscoveryTag(
    rawEvent.tags.filter((t) => t[0] !== "parcel" && t[0] !== "published_at")
  );
  tags.push(parcelTag);

  // Stamp the seller's default origin only when the listing lacks its own.
  const hasOwnOrigin = tags.some(
    (t) => t[0] === "ship_from_zip" && !!t[1] && t[1].trim() !== ""
  );
  const defaultZip = origin?.shipFromZip?.trim();
  if (!hasOwnOrigin && defaultZip) {
    const defaultCountry =
      origin?.shipFromCountry?.trim().toUpperCase() || "US";
    tags.push(["ship_from_zip", defaultZip, defaultCountry]);
  }

  const created_at = Math.floor(Date.now() / 1000);
  tags.push(["published_at", String(created_at)]);

  const event: EventTemplate = {
    created_at,
    kind: 30402,
    tags,
    content: rawEvent.content || "",
  };

  return finalizeAndSendNostrEvent(signer, nostr, event);
}

export async function createNostrShopEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  stringifiedContent: string
): Promise<boolean> {
  const userPubkey = await signer?.getPubKey?.();
  const shopContent: EventTemplate = {
    created_at: Math.floor(Date.now() / 1000),
    content: stringifiedContent,
    kind: 30019,
    tags: [["d", userPubkey]],
  };
  let published = false;
  const signedEvent = await finalizeAndSendNostrEvent(
    signer,
    nostr,
    shopContent,
    { onRelayPublish: (ok) => (published = ok) }
  );

  // Cache shop profile event to database
  const saved = signedEvent ? await cacheEventToDatabase(signedEvent) : false;
  // True only when the database accepted the event and publishing didn't fail.
  return saved && published;
}

interface GiftWrappedMessageEvent {
  id: string;
  pubkey: string;
  created_at: number;
  content: string;
  kind: number;
  tags: string[][];
}

export async function constructGiftWrappedEvent(
  senderPubkey: string,
  recipientPubkey: string,
  message: string,
  subject: string,
  options: {
    kind?: number;
    orderId?: string;
    type?: number;
    paymentType?: string;
    paymentReference?: string;
    paymentProof?: string;
    orderAmount?: number;
    orderCurrency?: string;
    status?: string;
    productData?: ProductData;
    quantity?: number;
    productAddress?: string;
    tracking?: string;
    carrier?: string;
    eta?: number;
    isOrder?: boolean;
    contact?: string;
    address?: string;
    pickup?: string;
    buyerPubkey?: string;
    buyerEmail?: string;
    isGuest?: boolean;
    donationAmount?: number;
    donationPercentage?: number;
    salesTax?: number;
    salesTaxCurrency?: string;
    selectedSize?: string;
    selectedVolume?: string;
    selectedWeight?: string;
    selectedVariant?: string;
    variantLabel?: string;
    selectedBulkOption?: number;
    subscriptionInfo?: {
      enabled: boolean;
      frequency: string;
      stripeSubscriptionId?: string;
    };
  } = {}
): Promise<GiftWrappedMessageEvent> {
  const { relays } = getLocalStorageData();
  const {
    kind,
    orderId,
    type,
    paymentType,
    paymentReference,
    paymentProof,
    orderAmount,
    orderCurrency,
    status,
    productData,
    quantity,
    productAddress,
    tracking,
    carrier,
    eta,
    isOrder,
    contact,
    address,
    pickup,
    buyerPubkey,
    buyerEmail,
    isGuest,
    donationAmount,
    donationPercentage,
    salesTax,
    salesTaxCurrency,
    selectedSize,
    selectedVolume,
    selectedWeight,
    selectedVariant,
    variantLabel,
    selectedBulkOption,
    subscriptionInfo,
  } = options;

  const tags = [
    ["p", recipientPubkey, relays[0]!],
    ["subject", subject],
  ];

  // Add order-specific tags
  if (isOrder) {
    tags.push(["order", orderId ? orderId : uuidv4()]);

    if (buyerPubkey) tags.push(["b", buyerPubkey]);
    if (isGuest) tags.push(["buyer_type", "guest"]);
    if (buyerEmail) tags.push(["buyer_email", buyerEmail]);
    if (type) tags.push(["type", type.toString()]);
    if (orderAmount) tags.push(["amount", orderAmount.toString()]);
    if (orderCurrency) tags.push(["currency", orderCurrency]);
    // Add payment tag with format: ["payment", paymentType, paymentReference, paymentProof?]
    // For order-payment: ["payment", type, destination/token]
    // For order-receipt: ["payment", type, reference, proof]
    if (paymentType && paymentReference) {
      if (paymentProof) {
        tags.push(["payment", paymentType, paymentReference, paymentProof]);
      } else {
        tags.push(["payment", paymentType, paymentReference]);
      }
    }
    if (status) tags.push(["status", status]);
    if (tracking) tags.push(["tracking", tracking]);
    if (carrier) tags.push(["carrier", carrier]);
    if (eta) tags.push(["eta", eta.toString()]);
    if (contact) tags.push(["contact", contact]);
    if (address) tags.push(["address", address]);
    if (pickup) tags.push(["pickup", pickup]);
    if (selectedSize) tags.push(["size", selectedSize]);
    if (selectedVolume) tags.push(["volume", selectedVolume]);
    if (selectedWeight) tags.push(["weight", selectedWeight]);
    if (selectedVariant) tags.push(["variant", selectedVariant]);
    if (selectedVariant && variantLabel)
      tags.push(["variant_label", variantLabel]);
    if (selectedBulkOption) tags.push(["bulk", selectedBulkOption.toString()]);
    if (
      donationAmount &&
      donationAmount > 0 &&
      donationPercentage !== undefined
    ) {
      tags.push([
        "donation_amount",
        donationAmount.toString(),
        donationPercentage.toString(),
      ]);
    }
    // Sales tax collected on the order (display-only line, kept separate from
    // the `amount` tag which stays items + discounted shipping).
    if (salesTax && salesTax > 0) {
      tags.push(["tax", salesTax.toString(), salesTaxCurrency || ""]);
    }
    if (subscriptionInfo && subscriptionInfo.enabled) {
      tags.push([
        "subscription",
        "yes",
        subscriptionInfo.frequency,
        subscriptionInfo.stripeSubscriptionId || "",
      ]);
    }

    // Handle product information for orders
    if (productData || productAddress) {
      tags.push([
        "item",
        productData
          ? `30402:${productData.pubkey}:${productData.d}`
          : productAddress!,
        quantity ? quantity.toString() : "1",
      ]);
    }
  } else {
    // Handle regular message product references
    if (productData) {
      tags.push([
        "a",
        `30402:${productData.pubkey}:${productData.d}`,
        relays[0]!,
      ]);
    } else if (productAddress) {
      tags.push(["a", productAddress, relays[0]!]);
    }
  }

  const bareEvent = {
    pubkey: senderPubkey,
    created_at: Math.floor(Date.now() / 1000),
    content: message,
    kind: kind ? kind : 14,
    tags,
  };

  // To generate a predictable ID before signing (as required by NIP-17 gift wrap structure),
  // we create a temporary full event object and hash it using the official NIP-01 method.
  const eventToHash: NostrEvent = {
    ...bareEvent,
    id: "", // dummy value for hashing
    sig: "", // dummy value for hashing
  };
  const eventId = getEventHash(eventToHash);
  return {
    id: eventId,
    ...bareEvent,
  } as GiftWrappedMessageEvent;
}

export async function constructMessageSeal(
  signer: NostrSigner,
  messageEvent: GiftWrappedMessageEvent,
  senderPubkey: string,
  recipientPubkey: string,
  randomPrivkey?: Uint8Array
): Promise<NostrEvent> {
  const stringifiedEvent = JSON.stringify(messageEvent);
  let encryptedContent;
  if (randomPrivkey) {
    const conversationKey = nip44.getConversationKey(
      randomPrivkey,
      recipientPubkey
    );
    encryptedContent = nip44.encrypt(stringifiedEvent, conversationKey);
  } else {
    encryptedContent = await signer.encrypt(recipientPubkey, stringifiedEvent);
  }

  const sealEvent = {
    pubkey: senderPubkey,
    created_at: generateRandomTimestamp(),
    content: encryptedContent,
    kind: 13,
    tags: [],
  };
  let signedEvent;
  if (randomPrivkey) {
    signedEvent = finalizeEvent(sealEvent, randomPrivkey);
  } else {
    signedEvent = await signer.sign(sealEvent);
  }
  return signedEvent;
}

export async function constructMessageGiftWrap(
  sealEvent: NostrEvent,
  randomPubkey: string,
  randomPrivkey: Uint8Array,
  recipientPubkey: string
): Promise<NostrEvent> {
  const { relays } = getLocalStorageData();
  const stringifiedEvent = JSON.stringify(sealEvent);
  const conversationKey = nip44.getConversationKey(
    randomPrivkey,
    recipientPubkey
  );
  const encryptedEvent = nip44.encrypt(stringifiedEvent, conversationKey);
  const giftWrapEvent = {
    pubkey: randomPubkey,
    created_at: generateRandomTimestamp(),
    content: encryptedEvent,
    kind: 1059,
    tags: [["p", recipientPubkey, relays[0]!]],
  };
  const signedEvent = finalizeEvent(giftWrapEvent, randomPrivkey);
  return signedEvent;
}

// Best-effort lookup of the relays a recipient READS from (NIP-65 kind 10002),
// queried over the buyer's own relays/blastr. Bounded so a slow relay can't
// stall checkout; returns [] on any failure.
async function fetchRecipientReadRelays(
  nostr: NostrManager,
  recipientPubkey: string,
  baseRelays: string[]
): Promise<string[]> {
  try {
    // Always include default relays (NIP-65 indexers like purplepag.es /
    // relay.noswhere.com) for the lookup so discovery works even if the buyer's
    // localStorage relays were customized — and is independent of our server.
    const lookupRelays = Array.from(
      new Set([...baseRelays, ...getDefaultRelays()])
    );
    const events = await newPromiseWithTimeout<NostrEvent[]>(
      async (resolve, reject) => {
        try {
          const res = await nostr.fetch(
            [{ kinds: [10002], authors: [recipientPubkey] }],
            {},
            lookupRelays
          );
          resolve(res);
        } catch (err) {
          reject(err as Error);
        }
      },
      { timeout: 4000 }
    );
    const out: string[] = [];
    for (const ev of events) {
      for (const tag of ev.tags) {
        // Unmarked ("r", url) = read+write; ("r", url, "read") = read-only.
        if (tag[0] === "r" && tag[1] && (!tag[2] || tag[2] === "read")) {
          out.push(tag[1]);
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function sendGiftWrappedMessageEvent(
  nostr: NostrManager,
  giftWrappedMessageEvent: NostrEvent,
  signer?: NostrSigner,
  options?: { deliverToRecipientRelays?: boolean }
) {
  const { relays, writeRelays } = getLocalStorageData();
  const allWriteRelays = withBlastr([...writeRelays, ...relays]);

  // Cache the gift-wrapped event to database first and wait for confirmation
  await cacheEventToDatabase(giftWrappedMessageEvent);

  // After DB confirmation, attempt to publish to relays with timeout
  try {
    await newPromiseWithTimeout(
      async (resolve, reject) => {
        try {
          await nostr.publish(giftWrappedMessageEvent, allWriteRelays);
          resolve(undefined);
        } catch (err) {
          reject(err as Error);
        }
      },
      { timeout: 21000 } // 21 second timeout
    );
  } catch (error) {
    // Timeout or relay publish error - track for retry
    console.warn(
      "Relay publish timed out or failed for gift-wrapped message, but event is saved to database:",
      error
    );
    const { trackFailedRelayPublish } = await import("@/utils/db/db-client");
    await trackFailedRelayPublish(
      giftWrappedMessageEvent.id,
      giftWrappedMessageEvent,
      allWriteRelays,
      signer
    ).catch(console.error);
  }

  // For order messages the buyer's relays are often not the seller's relays
  // (e.g. a guest checking out on a custom domain), so the seller's dashboard —
  // which reads from the seller's own relays — never sees the order. Deliver it
  // to the recipient's relays via two independent paths. Both are fire-and-
  // forget so they never add latency to, or change the success of, checkout.
  if (options?.deliverToRecipientRelays) {
    const recipient = giftWrappedMessageEvent.tags.find(
      (t) => t[0] === "p"
    )?.[1];

    // Fallback path (works even if our server is down): publish straight to the
    // recipient's relays from the browser, so the dashboard can read it off the
    // relays via its PWA subscription.
    if (recipient) {
      void (async () => {
        try {
          const recipientRelays = await fetchRecipientReadRelays(
            nostr,
            recipient,
            allWriteRelays
          );
          if (recipientRelays.length > 0) {
            await nostr.publish(giftWrappedMessageEvent, recipientRelays);
          }
        } catch (err) {
          console.warn("Recipient-relay publish failed (non-fatal):", err);
        }
      })();
    }

    // Primary path: have the server publish to the recipient's relays,
    // independent of buyer origin/login.
    void import("@/utils/db/db-client")
      .then(({ deliverOrderEventsServerSide }) =>
        deliverOrderEventsServerSide([giftWrappedMessageEvent])
      )
      .catch((err) =>
        console.warn("Server-side order delivery failed (non-fatal):", err)
      );
  }
}

export async function publishReviewEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  content: string,
  eventTags: string[][]
) {
  try {
    const reviewEvent: EventTemplate = {
      created_at: Math.floor(Date.now() / 1000),
      content: content,
      kind: 31555,
      tags: eventTags,
    };
    const signedEvent = await finalizeAndSendNostrEvent(
      signer,
      nostr,
      reviewEvent
    );

    // Cache review event to database
    if (signedEvent) {
      await cacheEventToDatabase(signedEvent).catch((error) =>
        console.error("Failed to cache review event to database:", error)
      );
    }
  } catch (error) {
    console.error(error);
    throw error;
  }
}

export async function publishReportEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  {
    content,
    reportType,
    reportedPubkey,
    reportedEventId,
  }: {
    content: string;
    reportType: ReportType;
    reportedPubkey: string;
    reportedEventId?: string;
  }
) {
  try {
    const reportTags = reportedEventId
      ? [
          ["e", reportedEventId, reportType],
          ["p", reportedPubkey],
        ]
      : [["p", reportedPubkey, reportType]];

    const reportEvent: EventTemplate = {
      created_at: Math.floor(Date.now() / 1000),
      content,
      kind: 1984,
      tags: reportTags,
    };

    const signedEvent = await finalizeAndSendNostrEvent(
      signer,
      nostr,
      reportEvent
    );

    if (signedEvent) {
      await cacheEventToDatabase(signedEvent).catch((error) =>
        console.error("Failed to cache report event to database:", error)
      );
    }

    return signedEvent;
  } catch (error) {
    console.error(error);
    throw error;
  }
}

export async function publishReviewReply(
  nostr: NostrManager,
  signer: NostrSigner,
  content: string,
  reviewEventId: string,
  reviewEventPubkey: string,
  reviewEventKind: number = 31555
) {
  try {
    const { relays } = getLocalStorageData();
    const relayHint: string = relays.length > 0 ? relays[0]! : "";

    const commentEvent: EventTemplate = {
      created_at: Math.floor(Date.now() / 1000),
      content: content,
      kind: 1111,
      tags: [
        ["E", reviewEventId, relayHint, reviewEventPubkey],
        ["K", reviewEventKind.toString()],
        ["P", reviewEventPubkey, relayHint],
        ["e", reviewEventId, relayHint, reviewEventPubkey],
        ["k", reviewEventKind.toString()],
        ["p", reviewEventPubkey, relayHint],
      ],
    };
    const signedEvent = await finalizeAndSendNostrEvent(
      signer,
      nostr,
      commentEvent
    );

    if (signedEvent) {
      await cacheEventToDatabase(signedEvent).catch((error) =>
        console.error("Failed to cache comment event to database:", error)
      );
    }

    return signedEvent;
  } catch (error) {
    console.error(error);
    throw error;
  }
}

export async function createNostrRelayEvent(
  nostr: NostrManager,
  signer: NostrSigner
) {
  const relayList = getLocalStorageData().relays;
  const readRelayList = getLocalStorageData().readRelays;
  const writeRelayList = getLocalStorageData().writeRelays;
  const relayTags = [];
  for (const relay of relayList) {
    relayTags.push(["r", relay]);
  }
  if (readRelayList.length != 0) {
    for (const relay of readRelayList) {
      const relayTag = ["r", relay, "read"];
      relayTags.push(relayTag);
    }
  }
  if (writeRelayList.length != 0) {
    for (const relay of writeRelayList) {
      const relayTag = ["r", relay, "write"];
      relayTags.push(relayTag);
    }
  }
  const relayEvent: EventTemplate = {
    kind: 10002, // NIP-65 - Relay List Metadata
    content: "",
    tags: relayTags,
    created_at: Math.floor(Date.now() / 1000),
  };

  await finalizeAndSendNostrEvent(signer, nostr, relayEvent);
  return relayEvent;
}

export async function publishRelayEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  relays: string[]
) {
  const relayTags = relays.map((relay) => ["r", relay]);
  const relayEvent: EventTemplate = {
    kind: 10002,
    tags: relayTags,
    content: "",
    created_at: Math.floor(Date.now() / 1000),
  };
  const signedEvent = await finalizeAndSendNostrEvent(
    signer,
    nostr,
    relayEvent
  );

  // Cache relay list event to database
  if (signedEvent) {
    await cacheEventToDatabase(signedEvent).catch((error) =>
      console.error("Failed to cache relay list event to database:", error)
    );
  }
}

export async function createBlossomServerEvent(
  nostr: NostrManager,
  signer: NostrSigner
) {
  const blossomServers = getLocalStorageData().blossomServers;
  const serverTags = [];
  for (const server of blossomServers) {
    serverTags.push(["server", server]);
  }
  const blossomServerEvent: EventTemplate = {
    kind: 10063,
    content: "",
    tags: serverTags,
    created_at: Math.floor(Date.now() / 1000),
  };

  await finalizeAndSendNostrEvent(signer, nostr, blossomServerEvent);
  return blossomServerEvent;
}

export async function publishBlossomServerEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  servers: string[]
) {
  const serverTags = servers.map((server) => ["server", server]);
  const blossomEvent: EventTemplate = {
    kind: 10063,
    tags: serverTags,
    content: "",
    created_at: Math.floor(Date.now() / 1000),
  };
  const signedEvent = await finalizeAndSendNostrEvent(
    signer,
    nostr,
    blossomEvent
  );

  // Cache blossom server event to database
  if (signedEvent) {
    await cacheEventToDatabase(signedEvent).catch((error) =>
      console.error("Failed to cache blossom server event to database:", error)
    );
  }
}

export async function publishSavedForLaterEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  type: "cart" | "saved",
  userPubkey: string,
  cartAddresses: string[][],
  product: ProductData,
  quantity?: number
) {
  try {
    let cartTags: string[][] = [];
    const productAddress = `30402:${product.pubkey}:${product.d}`;

    if (quantity && quantity < 0) {
      cartTags = [...cartAddresses].filter(
        (address) => !(address[0] === "a" && address[1] === productAddress)
      );
    } else if (quantity && quantity > 0) {
      for (let i = 0; i < quantity; i++) {
        const productTag = ["a", productAddress];
        cartTags.push(productTag);
      }
    }

    cartTags.push(
      ...[
        ["d", uuidv4()],
        ["title", type],
      ]
    );
    const productAddressTags = JSON.stringify(cartTags);
    const encryptedContent = await signer.encrypt(
      userPubkey,
      productAddressTags
    );

    const cartEvent: EventTemplate = {
      created_at: Math.floor(Date.now() / 1000),
      content: encryptedContent,
      kind: 30405,
      tags: [],
    };

    await finalizeAndSendNostrEvent(signer, nostr, cartEvent);
  } catch {
    return;
  }
}

export async function publishWalletEvent(
  nostr: NostrManager,
  signer: NostrSigner
) {
  try {
    const { mints } = getLocalStorageData();
    const userPubkey = await signer.getPubKey();

    const mintTagsSet = new Set<string>();

    let walletMints = [];

    mints.forEach((mint) => mintTagsSet.add(mint));
    walletMints = Array.from(mintTagsSet);
    const mintTags = walletMints.map((mint) => ["mint", mint]);
    const walletContent = [...mintTags];
    const cashuWalletEvent: EventTemplate = {
      kind: 17375,
      tags: [],
      content: await signer.encrypt(userPubkey, JSON.stringify(walletContent)),
      created_at: Math.floor(Date.now() / 1000),
    };
    const signedEvent = await finalizeAndSendNostrEvent(
      signer,
      nostr,
      cashuWalletEvent
    );

    // Cache wallet event to database
    if (signedEvent) {
      await cacheEventToDatabase(signedEvent).catch((error) =>
        console.error("Failed to cache wallet event to database:", error)
      );
    }
  } catch {
    return;
  }
}

export async function publishProofEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  mint: string,
  proofs: Proof[],
  direction: "in" | "out",
  amount: string,
  deletedEventsArray?: string[]
) {
  try {
    const userPubkey = await signer?.getPubKey?.();

    let signedEvent;
    if (proofs.length > 0) {
      const tokenArray = {
        mint: mint,
        unit: "sat",
        proofs: proofs,
        ...(deletedEventsArray ? { del: deletedEventsArray } : {}),
      };
      const cashuProofEvent: EventTemplate = {
        kind: 7375,
        tags: [],
        content: await signer!.encrypt(userPubkey, JSON.stringify(tokenArray)),
        created_at: Math.floor(Date.now() / 1000),
      };
      signedEvent = await finalizeAndSendNostrEvent(
        signer!,
        nostr,
        cashuProofEvent
      );
    }
    if (deletedEventsArray && deletedEventsArray.length > 0) {
      await deleteEvent(nostr!, signer!, deletedEventsArray, 7375);
    }

    await publishSpendingHistoryEvent(
      nostr!,
      signer!,
      direction,
      amount,
      signedEvent && signedEvent.id ? signedEvent.id : "",
      deletedEventsArray
    );
  } catch {
    return;
  }
}

export async function publishSpendingHistoryEvent(
  nostr: NostrManager,
  signer: NostrSigner,
  direction: string,
  amount: string,
  keptEventId: string,
  sentEventIds?: string[]
) {
  try {
    const { relays, writeRelays } = getLocalStorageData();
    const allWriteRelays = withBlastr([...relays, ...writeRelays]);

    const eventContent = [
      ["direction", direction],
      ["amount", amount],
      ["unit", "sat"],
    ];
    const userPubkey = await signer?.getPubKey?.();
    if (sentEventIds && sentEventIds.length > 0) {
      sentEventIds.forEach((eventId) => {
        eventContent.push(["e", eventId, allWriteRelays[0]!, "destroyed"]);
      });
    }

    if (keptEventId !== "") {
      eventContent.push(["e", keptEventId, allWriteRelays[0]!, "created"]);
    }

    const cashuSpendingHistoryEvent: EventTemplate = {
      kind: 7376,
      tags: [],
      content: await signer!.encrypt(userPubkey, JSON.stringify(eventContent)),
      created_at: Math.floor(Date.now() / 1000),
    };
    await finalizeAndSendNostrEvent(signer!, nostr!, cashuSpendingHistoryEvent);
  } catch {
    return;
  }
}

export async function createOrUpdateCommunity(
  signer: NostrSigner,
  nostr: NostrManager,
  details: {
    d: string; // The unique identifier, should be constant for a community
    name: string;
    description: string;
    image: string;
    moderators: string[];
    relays?: CommunityRelays; // optional relay declarations
  }
) {
  const tags: string[][] = [
    ["d", details.d],
    ["name", details.name],
    ["description", details.description],
    ["image", details.image],
    ["t", "selfsown"],
  ];

  // moderators as p tags with role marker
  for (const mod_pk of details.moderators) {
    tags.push(["p", mod_pk, "", "moderator"]);
  }

  // include relay tags if provided: ["relay", url, type]
  if (details.relays) {
    const {
      approvals = [],
      requests = [],
      metadata = [],
      all = [],
    } = details.relays;
    for (const r of approvals) tags.push(["relay", r, "approvals"]);
    for (const r of requests) tags.push(["relay", r, "requests"]);
    for (const r of metadata) tags.push(["relay", r, "metadata"]);
    for (const r of all) tags.push(["relay", r]);
  }

  const eventTemplate: EventTemplate = {
    kind: 34550,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: "",
  };

  const signedEvent = await finalizeAndSendNostrEvent(
    signer,
    nostr,
    eventTemplate
  );
  // Cache community event to database
  if (signedEvent) {
    await cacheEventToDatabase(signedEvent).catch((error) =>
      console.error("Failed to cache community event to database:", error)
    );
  }
  return signedEvent;
}

export async function createCommunityPost(
  signer: NostrSigner,
  nostr: NostrManager,
  community: Community,
  content: string,
  options?: {
    parentEvent?: NostrEvent; // reply
    crosspostCommunities?: Community[]; // cross-post to other communities (NIP-18)
    externalId?: string; // NIP-73 external content id
    contentKind?: string; // optional k/i usage
  }
) {
  const communityAddress = `${community.kind}:${community.pubkey}:${community.d}`;
  const tags: string[][] = [];

  // Always include uppercase A/P tags pointing to the community address/pubkey
  tags.push(["A", communityAddress]);
  tags.push(["P", community.pubkey]);
  tags.push(["K", String(community.kind)]);

  if (options?.parentEvent) {
    // reply: reference parent event via e and p tags and include parent kind
    tags.push(["a", communityAddress]);
    tags.push(["e", options.parentEvent.id, ""]);
    tags.push(["p", options.parentEvent.pubkey, ""]);
    tags.push(["k", String(options.parentEvent.kind)]);
  } else {
    // top-level announcement: include lowercase a/p/k pointing to the community address/kind
    tags.push(["a", communityAddress]);
    tags.push(["p", community.pubkey]);
    tags.push(["k", String(community.kind)]);
  }

  // cross-posting: include additional lowercase a tags pointing to other communities' addresses
  if (options?.crosspostCommunities) {
    for (const c of options.crosspostCommunities) {
      const addr = `${c.kind}:${c.pubkey}:${c.d}`;
      tags.push(["a", addr]);
    }
  }

  // NIP-73 external ID support (i tag)
  if (options?.externalId) {
    tags.push(["i", options.externalId]);
    if (options?.contentKind) tags.push(["k", options.contentKind]);
  }

  const eventTemplate: EventTemplate = {
    kind: 1111,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content,
  };

  // returns signed event (so caller can know id)
  const signedEvent = await finalizeAndSendNostrEvent(
    signer,
    nostr,
    eventTemplate
  );
  // Cache community post event to database
  if (signedEvent) {
    await cacheEventToDatabase(signedEvent).catch((error) =>
      console.error("Failed to cache community post event to database:", error)
    );
  }
  return signedEvent;
}

export async function approveCommunityPost(
  signer: NostrSigner,
  nostr: NostrManager,
  postToApprove: NostrEvent,
  community: Community
) {
  const communityAddress = `${community.kind}:${community.pubkey}:${community.d}`;
  const tags: string[][] = [
    ["a", communityAddress],
    ["e", postToApprove.id],
    ["p", postToApprove.pubkey],
    ["k", String(postToApprove.kind)],
  ];
  const eventTemplate: EventTemplate = {
    kind: 4550,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: JSON.stringify(postToApprove),
  };

  // returns signed approval event (so caller can persist approval id)
  const signedEvent = await finalizeAndSendNostrEvent(
    signer,
    nostr,
    eventTemplate
  );
  // Cache community approval event to database
  if (signedEvent) {
    await cacheEventToDatabase(signedEvent).catch((error) =>
      console.error(
        "Failed to cache community approval event to database:",
        error
      )
    );
  }
  return signedEvent;
}

// Moderator retract of approval -> publish deletion event (NIP-09, kind 5)
export async function retractApproval(
  signer: NostrSigner,
  nostr: NostrManager,
  approvalEventId: string,
  reason?: string
) {
  const eventTemplate: EventTemplate = {
    kind: 5,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["e", approvalEventId]],
    content: reason || `Retract approval ${approvalEventId}`,
  };
  return finalizeAndSendNostrEvent(signer, nostr, eventTemplate);
}

type FinalizeAndSendOptions = {
  // When false, the relay publish (and any retry tracking) runs in the
  // background and the call resolves as soon as the event is signed + cached.
  // Used for latency-sensitive saves (e.g. profile edits) where the user
  // shouldn't have to wait on slow relays.
  waitForRelayPublish?: boolean;
  // False when an awaited relay publish threw or timed out.
  onRelayPublish?: (ok: boolean) => void;
};

async function publishEventWithRetryTracking(
  nostr: NostrManager,
  signer: NostrSigner,
  signedEvent: NostrEvent,
  relayUrls: string[]
): Promise<boolean> {
  try {
    await newPromiseWithTimeout(
      async (resolve, reject) => {
        try {
          await nostr.publish(signedEvent, relayUrls);
          resolve(undefined);
        } catch (err) {
          reject(err as Error);
        }
      },
      { timeout: 21000 } // 21 second timeout
    );
    return true;
  } catch (error) {
    // Timeout or relay publish error - track for retry in the background
    // so a stalled NIP-46 sign request inside the tracker can never keep
    // the publish UI spinning.
    console.warn(
      "Relay publish timed out or failed, but event is saved to database:",
      error
    );
    void import("@/utils/db/db-client")
      .then(({ trackFailedRelayPublish }) =>
        trackFailedRelayPublish(signedEvent.id, signedEvent, relayUrls, signer)
      )
      .catch(console.error);
    return false;
  }
}

export async function finalizeAndSendNostrEvent(
  signer: NostrSigner,
  nostr: NostrManager,
  eventTemplate: EventTemplate,
  options: FinalizeAndSendOptions = {}
) {
  try {
    // Publication must not rely on the best-effort cache client's success.
    await requirePublicContent(eventTemplate);
    const { writeRelays, relays } = getLocalStorageData();
    const signedEvent = await signer.sign(eventTemplate);

    // Cache to database first and wait for confirmation
    await cacheEventToDatabase(signedEvent);

    // After DB confirmation, attempt to publish to relays with timeout
    const allWriteRelays = withBlastr([...writeRelays, ...relays]);

    if (options.waitForRelayPublish === false) {
      // Optimistic save: don't block the caller on relay publishing.
      void publishEventWithRetryTracking(
        nostr,
        signer,
        signedEvent,
        allWriteRelays
      );
      return signedEvent;
    }

    const published = await publishEventWithRetryTracking(
      nostr,
      signer,
      signedEvent,
      allWriteRelays
    );
    options.onRelayPublish?.(published);

    // return the signed event to caller so we know generated IDs
    return signedEvent;
  } catch (error) {
    // Log the actual error and re-throw it so the calling function knows something went wrong
    throw error;
  }
}

export type BlossomUploadResponse = {
  url: string;
  sha256: string;
  size: number;
  type?: string;
};

export async function blossomUpload(
  fileUpload: File,
  isImage: boolean,
  signer: NostrSigner,
  servers: Request["url"][],
  visibility: "public" | "private" = "public"
) {
  const FONT_TYPES = [
    "font/woff2",
    "font/woff",
    "font/ttf",
    "font/otf",
    "application/font-woff",
    "application/font-woff2",
    "application/x-font-ttf",
    "application/x-font-opentype",
    "application/vnd.ms-fontobject",
  ];
  const isFont =
    FONT_TYPES.includes(fileUpload.type) ||
    /\.(woff2?|ttf|otf|eot)$/i.test(fileUpload.name);

  if (isImage) {
    if (!fileUpload.type.includes("image"))
      throw new Error("Only images are supported");
  } else if (!isFont) {
    if (fileUpload.type !== "application/pdf")
      throw new Error("Only PDFs and font files are supported");
  }

  const arrayBuffer = await fileUpload.arrayBuffer();
  if (
    visibility === "public" &&
    (isImage || fileUpload.type === "application/pdf")
  ) {
    await requirePublicUpload(fileUpload);
  }
  const uint8Array = new Uint8Array(arrayBuffer);
  const words: number[] = [];
  for (let i = 0; i < uint8Array.length; i += 4) {
    words.push(
      ((uint8Array[i] || 0) << 24) |
        ((uint8Array[i + 1] || 0) << 16) |
        ((uint8Array[i + 2] || 0) << 8) |
        (uint8Array[i + 3] || 0)
    );
  }
  const wordArray = CryptoJS.lib.WordArray.create(words, uint8Array.length);
  const hash = CryptoJS.SHA256(wordArray).toString(CryptoJS.enc.Hex);

  const event = {
    kind: 24242,
    content: `Upload ${fileUpload.name}`,
    created_at: Math.floor(Date.now() / 1000),
    tags: [
      ["t", "upload"],
      ["x", hash],
      ["size", fileUpload.size.toString()],
      [
        "expiration",
        Math.floor((Date.now() + 24 * 60 * 60 * 1000) / 1000).toString(),
      ],
    ],
  };

  const signedEvent = await signer!.sign(event);

  const authorization = `Nostr ${CryptoJS.enc.Base64.stringify(
    CryptoJS.enc.Utf8.parse(JSON.stringify(signedEvent))
  )}`;

  const validServers = servers
    .map((s) => {
      let server = (s || "").trim();
      if (!server) return null;
      if (!server.match(/^https?:\/\//i)) {
        server = `https://${server}`;
      }
      try {
        new URL(server);
        return server;
      } catch {
        return null;
      }
    })
    .filter((s): s is string => s !== null);

  if (validServers.length === 0) {
    throw new Error(
      "No valid Blossom servers configured. Please check your media server settings."
    );
  }

  let tags: string[][] = [];
  let responseUrl: string = "";
  for (let i = 0; i < validServers.length; i++) {
    const server = validServers[i];

    if (i == 0) {
      const url = new URL("/upload", server);

      const res = await fetch(url, {
        method: "PUT",
        body: fileUpload,
        headers: {
          authorization,
          "content-type": fileUpload.type,
        },
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => "Unknown server error");
        throw new Error(`Upload failed (${res.status}): ${errorText}`);
      }

      const response = await res.json();
      // Normalize Blossom responses across top-level and NIP-94 tag formats so uploads always yield a usable URL and metadata.
      let currentResponseUrl = response.url;
      let responseType = response.type;
      let responseSha256 = response.sha256;
      let responseSize = response.size;

      if (response.nip94_event && response.nip94_event.tags) {
        const findTag = (tagName: string) => {
          const tag = response.nip94_event.tags.find(
            (t: string[]) => t[0] === tagName
          );
          return tag ? tag[1] : undefined;
        };
        currentResponseUrl = currentResponseUrl || findTag("url");
        responseSha256 = responseSha256 || findTag("ox") || findTag("x");
        responseSize = responseSize || findTag("size");
        responseType = responseType || findTag("m");
      }

      if (!currentResponseUrl && responseSha256) {
        currentResponseUrl = new URL(`/${responseSha256}`, server).toString();
      }

      responseUrl = currentResponseUrl || "";

      if (!responseUrl) {
        console.error("Blossom upload response missing media URL", {
          server,
          responseType,
          responseSha256,
          responseSize,
          hasNip94Tags: Boolean(response.nip94_event?.tags),
          response,
        });
        throw new Error(
          "Server successfully responded but didn't provide a media URL. Check your configured server URL."
        );
      }

      tags = [["url", responseUrl]];

      if (responseSha256) {
        tags.push(["x", responseSha256], ["ox", responseSha256]);
      }

      if (
        responseSize !== undefined &&
        responseSize !== null &&
        responseSize !== ""
      ) {
        tags.push(["size", responseSize.toString()]);
      }

      if (responseType) {
        tags.push(["m", responseType]);
      }
    } else {
      const url = new URL("/mirror", server);

      await fetch(url, {
        method: "PUT",
        body: JSON.stringify({
          url: responseUrl,
        }),
        headers: {
          authorization,
          "content-type": fileUpload.type,
        },
      });
    }
  }
  // Cache blossom upload event to database
  if (signedEvent) {
    await cacheEventToDatabase(signedEvent).catch((error) =>
      console.error("Failed to cache blossom upload event to database:", error)
    );
  }
  return tags;
}

/***** HELPER FUNCTIONS *****/

// function to validate public and private keys
export function validateNPubKey(publicKey: string) {
  const validPubKey = /^npub[a-zA-Z0-9]{59}$/;
  return publicKey.match(validPubKey) !== null;
}
export function validateNSecKey(privateKey: string) {
  const validPrivKey = /^nsec[a-zA-Z0-9]{59}$/;
  return privateKey.match(validPrivKey) !== null;
}

const LOCALSTORAGECONSTANTS = {
  signInMethod: "signInMethod",
  userNPub: "userNPub",
  userPubkey: "userPubkey",
  encryptedPrivateKey: "encryptedPrivateKey",
  relays: "relays",
  readRelays: "readRelays",
  writeRelays: "writeRelays",
  mints: "mints",
  blossomServers: "blossomServers",
  tokens: "tokens",
  history: "history",
  wot: "wot",
  clientPubkey: "clientPubkey",
  clientPrivkey: "clientPrivkey",
  bunkerRemotePubkey: "bunkerRemotePubkey",
  bunkerRelays: "bunkerRelays",
  bunkerSecret: "bunkerSecret",
  signer: "signer",
  nwcString: "nwcString",
  nwcInfo: "nwcInfo",
  savedAddresses: "savedAddresses",
};

export const setLocalStorageDataOnSignIn = async ({
  encryptedPrivateKey,
  relays,
  readRelays,
  writeRelays,
  mints,
  blossomServers,
  wot,
  clientPubkey,
  clientPrivkey,
  bunkerRemotePubkey,
  bunkerRelays,
  bunkerSecret,
  signer,
  signerPassphrase,
  migrationComplete,
}: {
  encryptedPrivateKey?: string;
  relays?: string[];
  readRelays?: string[];
  writeRelays?: string[];
  mints?: string[];
  blossomServers?: string[];
  wot?: number;
  clientPubkey?: string;
  clientPrivkey?: string;
  bunkerRemotePubkey?: string;
  bunkerRelays?: string[];
  bunkerSecret?: string;
  signer?: NostrSigner;
  signerPassphrase?: string;
  migrationComplete?: boolean;
}): Promise<void> => {
  let serializedSigner: string | undefined;
  let signerData:
    | NIP46SignerCredentials
    | LocalStorageInterface["signer"]
    | undefined;
  if (signer) {
    signerData = (
      typeof (signer as NostrSigner & { toJSON?: unknown }).toJSON ===
      "function"
        ? signer.toJSON()
        : signer
    ) as NIP46SignerCredentials | LocalStorageInterface["signer"] | undefined;
    if (
      signerData &&
      signerData.type === "nip46" &&
      "bunker" in signerData &&
      typeof signerData.bunker === "string" &&
      typeof signerData.appPrivKey === "string"
    ) {
      if (!signerPassphrase) {
        throw new Error("A passphrase is required to store a NIP-46 signer.");
      }
      const { encryptedSigner } = await encryptNIP46SignerCredentials(
        {
          type: "nip46",
          bunker: signerData.bunker,
          appPrivKey: signerData.appPrivKey,
        },
        signerPassphrase
      );
      serializedSigner = JSON.stringify({ type: "nip46", encryptedSigner });
    } else if (signerData?.type === "nsec") {
      const safeSignerData: Record<string, unknown> = { ...signerData };
      delete safeSignerData.passphrase;
      serializedSigner = JSON.stringify(safeSignerData);
    } else {
      serializedSigner = JSON.stringify(signerData);
    }
  }
  if (encryptedPrivateKey) {
    localStorage.setItem(
      LOCALSTORAGECONSTANTS.encryptedPrivateKey,
      encryptedPrivateKey
    );
  }

  localStorage.setItem(
    LOCALSTORAGECONSTANTS.relays,
    JSON.stringify(relays && relays.length != 0 ? relays : getDefaultRelays())
  );

  localStorage.setItem(
    LOCALSTORAGECONSTANTS.readRelays,
    JSON.stringify(readRelays && readRelays.length != 0 ? readRelays : [])
  );

  localStorage.setItem(
    LOCALSTORAGECONSTANTS.writeRelays,
    JSON.stringify(writeRelays && writeRelays.length != 0 ? writeRelays : [])
  );

  localStorage.setItem(
    LOCALSTORAGECONSTANTS.mints,
    JSON.stringify(mints ? mints : [getDefaultMint()])
  );

  localStorage.setItem(
    LOCALSTORAGECONSTANTS.blossomServers,
    JSON.stringify(
      blossomServers ? blossomServers : [getDefaultBlossomServer()]
    )
  );

  localStorage.setItem(LOCALSTORAGECONSTANTS.wot, String(wot ? wot : 3));

  if (clientPubkey && clientPrivkey && bunkerRemotePubkey && bunkerRelays) {
    localStorage.setItem(LOCALSTORAGECONSTANTS.clientPubkey, clientPubkey);
    localStorage.setItem(LOCALSTORAGECONSTANTS.clientPrivkey, clientPrivkey);
    localStorage.setItem(
      LOCALSTORAGECONSTANTS.bunkerRemotePubkey,
      bunkerRemotePubkey
    );
    localStorage.setItem(
      LOCALSTORAGECONSTANTS.bunkerRelays,
      JSON.stringify(
        bunkerRelays && bunkerRelays.length != 0 ? bunkerRelays : []
      )
    );
    if (bunkerSecret) {
      localStorage.setItem(LOCALSTORAGECONSTANTS.bunkerSecret, bunkerSecret);
    }
  }

  if (serializedSigner) {
    localStorage.setItem(LOCALSTORAGECONSTANTS.signer, serializedSigner);
    // Old NIP-46 fields contain the same credentials. Clear them only after
    // the encrypted replacement has been written successfully.
    if (signerData?.type === "nip46") {
      localStorage.removeItem(LOCALSTORAGECONSTANTS.clientPubkey);
      localStorage.removeItem(LOCALSTORAGECONSTANTS.clientPrivkey);
      localStorage.removeItem(LOCALSTORAGECONSTANTS.bunkerRemotePubkey);
      localStorage.removeItem(LOCALSTORAGECONSTANTS.bunkerRelays);
      localStorage.removeItem(LOCALSTORAGECONSTANTS.bunkerSecret);
    }
  }

  if (migrationComplete) {
    localStorage.setItem("migrationComplete", migrationComplete.toString());
  }

  const inMemoryNsecSigner =
    signerData?.type === "nsec" &&
    typeof (signer as (NostrSigner & { passphrase?: unknown }) | undefined)
      ?.passphrase === "string" &&
    typeof signer?.getPubKey === "function";

  if (signerData?.type === "nip46" && serializedSigner) {
    // The signer used to complete login is already initialized. Give the
    // provider that instance rather than immediately rebuilding the newly
    // encrypted record and asking for its passphrase a second time.
    window.dispatchEvent(
      new CustomEvent("storage", {
        detail: {
          shouldReloadSigner: false,
          activeSigner: signer,
          signerKey: serializedSigner,
        },
      })
    );
  } else if (inMemoryNsecSigner && serializedSigner) {
    window.dispatchEvent(
      new CustomEvent("storage", {
        detail: {
          shouldReloadSigner: false,
          activeSigner: signer,
          signerKey: serializedSigner,
        },
      })
    );
  } else {
    window.dispatchEvent(new Event("storage"));
  }
};

export interface LocalStorageInterface {
  /**
   * @deprecated
   */
  signInMethod: string; // deprecated
  relays: string[];
  readRelays: string[];
  writeRelays: string[];
  mints: string[];
  blossomServers: string[];
  tokens: any[];
  history: any[];
  wot: number;
  encryptedPrivateKey?: string;
  clientPrivkey?: string;
  bunkerRemotePubkey?: string;
  bunkerRelays?: string[];
  bunkerSecret?: string;
  signer?:
    | { type: "nip07" }
    | { type: "nip46"; bunker: string; appPrivKey?: string }
    | { type: "nip46"; encryptedSigner: string }
    | {
        type: "nsec";
        encryptedPrivKey: string;
        pubkey?: string;
        oauthProvider?: "apple" | "google";
        oauthEmail?: string;
        memoryOnlyUnlock?: boolean;
      };
  nwcString?: string | null;
  nwcInfo?: string | null;
  migrationComplete?: boolean;
  savedAddresses: SavedAddress[];
}

function isStoredSignerData(
  value: unknown
): value is NonNullable<LocalStorageInterface["signer"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const candidate = value as {
    type?: unknown;
    bunker?: unknown;
    appPrivKey?: unknown;
    encryptedSigner?: unknown;
    encryptedPrivKey?: unknown;
    pubkey?: unknown;
    passphrase?: unknown;
    oauthProvider?: unknown;
    oauthEmail?: unknown;
    memoryOnlyUnlock?: unknown;
  };

  if (candidate.type === "nip07") {
    return true;
  }

  if (candidate.type === "nip46") {
    if (candidate.encryptedSigner !== undefined) {
      return (
        typeof candidate.encryptedSigner === "string" &&
        candidate.bunker === undefined &&
        candidate.appPrivKey === undefined
      );
    }
    return (
      typeof candidate.bunker === "string" &&
      (candidate.appPrivKey === undefined ||
        typeof candidate.appPrivKey === "string")
    );
  }

  if (candidate.type === "nsec") {
    return (
      typeof candidate.encryptedPrivKey === "string" &&
      (candidate.pubkey === undefined ||
        typeof candidate.pubkey === "string") &&
      (candidate.oauthProvider === undefined ||
        candidate.oauthProvider === "apple" ||
        candidate.oauthProvider === "google") &&
      (candidate.oauthEmail === undefined ||
        typeof candidate.oauthEmail === "string") &&
      (candidate.memoryOnlyUnlock === undefined ||
        typeof candidate.memoryOnlyUnlock === "boolean")
    );
  }

  return false;
}

export const getLocalStorageData = (): LocalStorageInterface => {
  const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === "string");
  const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

  let signInMethod;
  let encryptedPrivateKey;
  let relays;
  let readRelays;
  let writeRelays;
  let mints;
  let blossomServers;
  let tokens;
  let history;
  let wot;
  let clientPrivkey;
  let bunkerRemotePubkey;
  let bunkerRelays;
  let bunkerSecret;
  let signer: LocalStorageInterface["signer"] | undefined;
  let migrationComplete;
  let nwcString;
  let nwcInfo;
  let savedAddresses: SavedAddress[] = [];

  if (typeof window !== "undefined") {
    encryptedPrivateKey = localStorage.getItem(
      LOCALSTORAGECONSTANTS.encryptedPrivateKey
    );

    signInMethod = localStorage.getItem(LOCALSTORAGECONSTANTS.signInMethod);

    if (signInMethod) {
      // remove old data
      localStorage.removeItem("npub");
      localStorage.removeItem("signIn");
      localStorage.removeItem("chats");
      localStorage.removeItem("cashuWalletRelays");
    }

    relays = getLocalStorageJson<string[]>(LOCALSTORAGECONSTANTS.relays, [], {
      removeOnError: true,
      validate: isStringArray,
    });

    const defaultRelays = getDefaultRelays();

    if (relays && relays.length === 0) {
      relays = defaultRelays;
      localStorage.setItem("relays", JSON.stringify(relays));
    } else {
      try {
        if (relays) {
          relays = relays.filter((r) => r);
        }
      } catch {
        relays = defaultRelays;
        localStorage.setItem("relays", JSON.stringify(relays));
      }
    }

    readRelays = getLocalStorageJson<string[]>(
      LOCALSTORAGECONSTANTS.readRelays,
      [],
      {
        removeOnError: true,
        validate: isStringArray,
      }
    ).filter((r) => r);

    writeRelays = getLocalStorageJson<string[]>(
      LOCALSTORAGECONSTANTS.writeRelays,
      [],
      {
        removeOnError: true,
        validate: isStringArray,
      }
    ).filter((r) => r);

    mints = getLocalStorageJson<string[]>(LOCALSTORAGECONSTANTS.mints, [], {
      removeOnError: true,
      validate: isStringArray,
    });

    if (mints.length === 0) {
      mints = [getDefaultMint()];
      localStorage.setItem(LOCALSTORAGECONSTANTS.mints, JSON.stringify(mints));
    }

    blossomServers = getLocalStorageJson<string[]>(
      LOCALSTORAGECONSTANTS.blossomServers,
      [],
      {
        removeOnError: true,
        validate: isStringArray,
      }
    );

    if (blossomServers.length === 0) {
      blossomServers = [getDefaultBlossomServer()];
      localStorage.setItem(
        LOCALSTORAGECONSTANTS.blossomServers,
        JSON.stringify(blossomServers)
      );
    }

    tokens = getLocalStorageJson<unknown[]>(LOCALSTORAGECONSTANTS.tokens, [], {
      removeOnError: true,
      validate: isArray,
    });
    if (
      tokens.length === 0 &&
      !localStorage.getItem(LOCALSTORAGECONSTANTS.tokens)
    ) {
      localStorage.setItem(LOCALSTORAGECONSTANTS.tokens, JSON.stringify([]));
    }

    history = getLocalStorageJson<unknown[]>(
      LOCALSTORAGECONSTANTS.history,
      [],
      {
        removeOnError: true,
        validate: isArray,
      }
    );
    if (
      history.length === 0 &&
      !localStorage.getItem(LOCALSTORAGECONSTANTS.history)
    ) {
      localStorage.setItem(LOCALSTORAGECONSTANTS.history, JSON.stringify([]));
    }

    wot = localStorage.getItem(LOCALSTORAGECONSTANTS.wot)
      ? Number(localStorage.getItem(LOCALSTORAGECONSTANTS.wot))
      : 3;

    clientPrivkey = localStorage.getItem(LOCALSTORAGECONSTANTS.clientPrivkey)
      ? localStorage.getItem(LOCALSTORAGECONSTANTS.clientPrivkey)
      : undefined;
    bunkerRemotePubkey = localStorage.getItem(
      LOCALSTORAGECONSTANTS.bunkerRemotePubkey
    )
      ? localStorage.getItem(LOCALSTORAGECONSTANTS.bunkerRemotePubkey)
      : undefined;
    bunkerRelays = getLocalStorageJson<string[]>(
      LOCALSTORAGECONSTANTS.bunkerRelays,
      [],
      {
        removeOnError: true,
        validate: isStringArray,
      }
    ).filter((r) => r);
    bunkerSecret = localStorage.getItem(LOCALSTORAGECONSTANTS.bunkerSecret)
      ? localStorage.getItem(LOCALSTORAGECONSTANTS.bunkerSecret)
      : undefined;

    const storedSigner = getLocalStorageJson<
      LocalStorageInterface["signer"] | undefined
    >(LOCALSTORAGECONSTANTS.signer, undefined, {
      removeOnError: true,
      validate: isStoredSignerData,
    });
    signer = storedSigner;
    if (
      storedSigner?.type === "nsec" &&
      Object.prototype.hasOwnProperty.call(storedSigner, "passphrase")
    ) {
      const legacy = storedSigner as NonNullable<typeof storedSigner> & {
        passphrase?: unknown;
      };
      const storedProvider = localStorage.getItem("authProvider");
      const oauthProvider: "apple" | "google" | undefined =
        storedProvider === "apple" || storedProvider === "google"
          ? (storedProvider as "apple" | "google")
          : undefined;
      const oauthEmail = localStorage.getItem("authEmail") || undefined;
      const oauthIdentity = oauthEmail || legacy.pubkey;
      const isLegacyOAuthSigner = Boolean(
        oauthProvider &&
        typeof oauthIdentity === "string" &&
        legacy.passphrase === `oauth-${oauthProvider}-${oauthIdentity}`
      );
      const migratedSigner = {
        type: "nsec" as const,
        encryptedPrivKey: legacy.encryptedPrivKey,
        ...(legacy.pubkey !== undefined ? { pubkey: legacy.pubkey } : {}),
        ...(isLegacyOAuthSigner && oauthProvider
          ? {
              oauthProvider,
              ...(oauthEmail ? { oauthEmail } : {}),
            }
          : {}),
      };
      try {
        // Replace the legacy value before considering its secret removed; the
        // encrypted key and pubkey remain intact if browser storage is full.
        localStorage.setItem(
          LOCALSTORAGECONSTANTS.signer,
          JSON.stringify(migratedSigner)
        );
      } catch (error) {
        console.error(
          "Could not remove a legacy NSEC passphrase from browser storage",
          error
        );
      }
      signer = migratedSigner;
    }
    const sessionNip46Signer = getLocalStorageJson<
      LocalStorageInterface["signer"] | undefined
    >("nip46SignerSession", undefined, {
      removeOnError: true,
      validate: isStoredSignerData,
    });
    if (
      signer?.type === "nip46" &&
      !("encryptedSigner" in signer) &&
      sessionNip46Signer?.type === "nip46"
    ) {
      signer = sessionNip46Signer;
    } else if (signer?.type === "nip46" && !("encryptedSigner" in signer)) {
      // Keep a legacy signer usable in this tab without overwriting its
      // durable recovery data. It is removed only after encrypted persistence.
      sessionStorage.setItem("nip46SignerSession", JSON.stringify(signer));
    }
    if (!signer) {
      switch (signInMethod) {
        case "extension":
          signer = {
            type: "nip07",
          };
          break;
        case "bunker":
          let bunker =
            "bunker://" + bunkerRemotePubkey + "?secret=" + bunkerSecret;
          for (const relay of bunkerRelays) {
            bunker += "&relay=" + relay;
          }
          signer = {
            type: "nip46",
            bunker: bunker,
            appPrivKey:
              typeof clientPrivkey === "string" ? clientPrivkey : undefined,
          };
          sessionStorage.setItem("nip46SignerSession", JSON.stringify(signer));
          break;
        case "nsec":
          if (typeof encryptedPrivateKey === "string") {
            signer = {
              type: "nsec",
              encryptedPrivKey: encryptedPrivateKey,
            };
          }
          break;
      }
    }

    // NWC URLs embed a wallet capability secret. A legacy value remains
    // recoverable until the user explicitly replaces or removes it.
    nwcString = sessionStorage.getItem(LOCALSTORAGECONSTANTS.nwcString);
    if (!nwcString) {
      const legacyNwcString = localStorage.getItem(
        LOCALSTORAGECONSTANTS.nwcString
      );
      if (legacyNwcString) {
        sessionStorage.setItem(
          LOCALSTORAGECONSTANTS.nwcString,
          legacyNwcString
        );
        nwcString = legacyNwcString;
      }
    }

    nwcInfo = localStorage.getItem(LOCALSTORAGECONSTANTS.nwcInfo)
      ? localStorage.getItem(LOCALSTORAGECONSTANTS.nwcInfo)
      : null;
    migrationComplete = localStorage.getItem("migrationComplete") === "true";
    savedAddresses = getLocalStorageJson<SavedAddress[]>(
      LOCALSTORAGECONSTANTS.savedAddresses,
      [],
      {
        removeOnError: true,
        validate: (value): value is SavedAddress[] => Array.isArray(value),
      }
    );
  }
  return {
    signInMethod: signInMethod as string,
    encryptedPrivateKey: encryptedPrivateKey as string,
    relays: relays || [],
    readRelays: readRelays || [],
    writeRelays: writeRelays || [],
    mints: mints || [],
    blossomServers: blossomServers || [],
    tokens: tokens || [],
    history: history || [],
    wot: wot || 3,
    clientPrivkey: clientPrivkey?.toString(),
    bunkerRemotePubkey: bunkerRemotePubkey?.toString(),
    bunkerRelays: bunkerRelays || [],
    bunkerSecret: bunkerSecret?.toString(),
    signer,
    nwcString: nwcString as string | null,
    nwcInfo: nwcInfo as string | null,
    migrationComplete: migrationComplete || false,
    savedAddresses,
  };
};

export const LogOut = () => {
  // remove old data
  localStorage.removeItem("npub");
  localStorage.removeItem("signIn");
  localStorage.removeItem("chats");
  for (const key in LOCALSTORAGECONSTANTS) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
  // Sweep session-remembered sign-in passphrases (remembered-passphrase:*,
  // written by NostrNSecSigner). They are keyed per pubkey so they are not in
  // LOCALSTORAGECONSTANTS — leaving them would keep a plaintext unlock
  // credential in the tab after logout.
  try {
    const doomed: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith("remembered-passphrase:")) doomed.push(k);
    }
    for (const k of doomed) sessionStorage.removeItem(k);
  } catch {
    // sessionStorage unavailable (SSR/privacy mode) — nothing to sweep
  }

  window.dispatchEvent(new Event("storage"));
};

// Account deletion signs the current browser out without the broad legacy
// LogOut sweep (which also clears wallet and account preferences). The stored
// pubkey guard prevents a stale tab from removing a different identity's key.
export function clearIdentitySignInSession(pubkey: string): boolean {
  if (
    typeof window === "undefined" ||
    localStorage.getItem("userPubkey") !== pubkey
  ) {
    return false;
  }
  for (const key of [
    "signInMethod",
    "encryptedPrivateKey",
    "signer",
    "clientPubkey",
    "clientPrivkey",
    "bunkerRemotePubkey",
    "bunkerRelays",
    "bunkerSecret",
  ]) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
  sessionStorage.removeItem(`remembered-passphrase:${pubkey}`);
  localStorage.removeItem("userNPub");
  localStorage.removeItem("userPubkey");
  return true;
}

export const decryptNpub = (npub: string): string | null => {
  try {
    const decoded = nip19.decode(npub);
    return decoded.type === "npub" && typeof decoded.data === "string"
      ? decoded.data
      : null;
  } catch {
    return null;
  }
};

export function nostrExtensionLoaded() {
  if (!window.nostr) {
    return false;
  }
  return true;
}

export function getDefaultRelays(): string[] {
  return [...DEFAULT_SELLER_RELAYS];
}

export function withBlastr(relays: string[]): string[] {
  const out = [...relays];

  if (!containsRelay(out, BLASTR_RELAY)) {
    out.push(BLASTR_RELAY);
  }
  return out;
}

export function getDefaultMint(): string {
  return "https://mint.minibits.cash/Bitcoin";
}

export function getDefaultBlossomServer(): string {
  return "https://cdn.nostrcheck.me";
}

export async function verifyNip05Identifier(
  nip05: string,
  pubkey: string,
  options?: { baseUrl?: string }
): Promise<boolean> {
  if (!nip05 || !pubkey) return false;

  try {
    const params = new URLSearchParams({ nip05, pubkey });
    const path = `/api/nostr/verify-nip05?${params.toString()}`;

    const baseUrl =
      options?.baseUrl ??
      (typeof window !== "undefined" ? window.location.origin : null);

    if (!baseUrl && typeof window === "undefined") {
      throw new Error("verifyNip05Identifier requires baseUrl in SSR");
    }

    const requestUrl = baseUrl ? new URL(path, baseUrl).toString() : path;
    const response = await fetch(requestUrl);

    if (!response.ok) return false;

    const data: unknown = await response.json();

    return (
      typeof data === "object" &&
      data !== null &&
      "verified" in data &&
      (data as { verified?: boolean }).verified === true
    );
  } catch {
    return false;
  }
}

export const saveNWCString = (nwcString: string) => {
  if (nwcString) {
    sessionStorage.setItem(LOCALSTORAGECONSTANTS.nwcString, nwcString);
  } else {
    localStorage.removeItem(LOCALSTORAGECONSTANTS.nwcString);
    sessionStorage.removeItem(LOCALSTORAGECONSTANTS.nwcString);
    localStorage.removeItem(LOCALSTORAGECONSTANTS.nwcInfo);
  }
  window.dispatchEvent(new Event("storage"));
};

export const getLocalUserProfileKey = (pubkey: string) =>
  `self-sown:user-profile:${pubkey}`;

// Pre-rebrand key. Readers fall back to this so a locally cached profile
// written before the rename is still found; writes always use the new key.
export const getLegacyLocalUserProfileKey = (pubkey: string) =>
  `milk-market:user-profile:${pubkey}`;

export interface LocalProfileFallback {
  content: Record<string, unknown>;
  updatedAt: number;
}

export const isProfileContentPopulated = (content: Record<string, unknown>) =>
  Object.values(content).some(
    (value) => value !== "" && value !== null && value !== undefined
  );

export const parseLocalProfileFallback = (
  raw: string | null
): LocalProfileFallback | null => {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);

    // Backward compatibility: previously we stored content directly.
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      !("content" in parsed)
    ) {
      return {
        content: parsed as Record<string, unknown>,
        updatedAt: 0,
      };
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      "content" in parsed
    ) {
      const fallback = parsed as LocalProfileFallback;
      return {
        content: fallback.content || {},
        updatedAt: fallback.updatedAt || 0,
      };
    }
  } catch (error) {
    console.error("Failed to parse local profile fallback:", error);
  }

  return null;
};

export {
  getSavedAddresses,
  saveAddress,
  deleteAddress,
  setDefaultAddress,
} from "@/utils/nostr/saved-address-helpers";
