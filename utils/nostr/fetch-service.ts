import { Filter } from "nostr-tools";
import { filterPublicContent } from "@/utils/content-policy";
import { fetchProductsPage } from "@/utils/nostr/fetch-products-page";
import {
  NostrEvent,
  NostrMessageEvent,
  ShopProfile,
  Community,
} from "@/utils/types/types";
import {
  Mint as CashuMint,
  Wallet as CashuWallet,
  Proof,
} from "@cashu/cashu-ts";
import { ChatsMap } from "@/utils/context/context";
import {
  getLocalStorageData,
  deleteEvent,
  verifyNip05Identifier,
} from "@/utils/nostr/nostr-helper-functions";
import {
  ProductData,
  parseTags,
} from "@/utils/parsers/product-parser-functions";
import { parseCommunityEvent } from "../parsers/community-parser-functions";
import { calculateWeightedScore } from "@/utils/parsers/review-parser-functions";
import { hashToCurve } from "@cashu/cashu-ts";
import { NostrManager } from "@/utils/nostr/nostr-manager";
import { NostrSigner } from "@/utils/nostr/signers/nostr-signer";
import { cacheEventsToDatabase } from "@/utils/db/db-client";
import {
  filterUnrequestedEventIds,
  markEventsRequestedForDeletion,
} from "@/utils/cashu/deleted-event-tracker";
import {
  EscrowLockedSecretsResolution,
  isEscrowLockedProof,
  listEscrowLockedSecretsAsync,
} from "@/utils/cashu/escrow-checkout";
import {
  buildMessagesListProof,
  buildSignedHttpRequestProofTemplate,
  SIGNED_EVENT_HEADER,
} from "@/utils/nostr/request-auth";
import { latestContactList } from "@/utils/nostr/contact-list";
import { fetchNip58ProfileBadges } from "@/utils/nostr/badges";
import type { Nip58ProfileBadge } from "@/utils/types/types";
import { isHexPubkey } from "@/utils/nostr/pubkey";
import { promiseFromAsync } from "@/utils/promise-from-async";

interface NipProfile {
  pubkey: string;
  created_at: number;
  content: { nip05?: string; [key: string]: any };
  nip05Verified: boolean;
  badges?: Nip58ProfileBadge[];
}

// Server-side profile filtering keeps shop/profile page loads from downloading
// the entire profiles table as the seller count grows. The API caps one
// request at 100 pubkeys (pages/api/db/fetch-profiles.ts), so larger sets are
// chunked here and merged. A failed chunk yields no events — the same outcome
// the callers previously got from a non-OK response.
const FETCH_PROFILES_PUBKEY_CHUNK_SIZE = 100;

const fetchProfileEventsFromDb = async (
  kinds: number[],
  pubkeys: string[]
): Promise<NostrEvent[]> => {
  const uniquePubkeys = Array.from(new Set(pubkeys));
  const chunks: string[][] = [];
  for (
    let i = 0;
    i < uniquePubkeys.length;
    i += FETCH_PROFILES_PUBKEY_CHUNK_SIZE
  ) {
    chunks.push(uniquePubkeys.slice(i, i + FETCH_PROFILES_PUBKEY_CHUNK_SIZE));
  }
  if (chunks.length === 0) {
    chunks.push([]);
  }

  const responses = await Promise.all(
    chunks.map(async (chunk) => {
      const params = new URLSearchParams();
      if (kinds.length > 0) params.set("kinds", kinds.join(","));
      if (chunk.length > 0) params.set("pubkeys", chunk.join(","));
      const query = params.toString();
      const response = await fetch(
        `/api/db/fetch-profiles${query ? `?${query}` : ""}`
      );
      if (!response.ok) return [];
      return (await response.json()) as NostrEvent[];
    })
  );
  return responses.flat();
};

// Badge hydration happens after the profile fetch has completed. A later
// profile/auth hydration invalidates earlier background badge work so it cannot
// publish an old map over the newer context.
let profileHydrationGeneration = 0;

// Profiles, shop profiles, and products are seeded from the DB cache first;
// the relay fetch is only a freshness upgrade. nostr-tools waits for EVERY
// relay to EOSE, so one dead or blackholed relay would otherwise hang the
// fetch (or reject and let a caller wipe the cached data). Bound the relay
// wait and keep whatever arrived instead.
const CACHED_FIRST_RELAY_TIMEOUT_MS = 10000;

export function getUniqueProofs(proofs: Proof[]): Proof[] {
  const seenSecrets = new Set<string>();
  return proofs.filter((proof) => {
    if (!seenSecrets.has(proof.secret)) {
      seenSecrets.add(proof.secret);
      return true;
    }
    return false;
  });
}

export function isHexString(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value);
}

export const fetchAllPosts = async (
  nostr: NostrManager,
  relays: string[],
  editProductContext: (productEvents: NostrEvent[], isLoading: boolean) => void
): Promise<{
  productEvents: NostrEvent[];
  profileSetFromProducts: Set<string>;
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      const BATCH_SIZE = 500;
      const profileSetFromProducts: Set<string> = new Set();
      const dbProductsMap = new Map<string, NostrEvent>();

      const getEventKey = (event: NostrEvent): string => {
        if (event.kind === 30402) {
          const dTag = event.tags?.find((tag: string[]) => tag[0] === "d")?.[1];
          if (dTag) return `${event.pubkey}:${dTag}`;
        }
        return event.id;
      };
      const isValidProductRelayEvent = (
        event: NostrEvent | null | undefined
      ): event is NostrEvent =>
        !!event?.id &&
        !!event.sig &&
        !!event.pubkey &&
        (event.kind === 30402 || event.kind === 1);

      // Cascading DB fetch: load batches one at a time, displaying each as it arrives
      let offset = 0;
      let keepFetching = true;
      while (keepFetching) {
        try {
          // Server results are already content-checked; re-checking them
          // here only delayed the first paint.
          const page = await fetchProductsPage(offset, BATCH_SIZE);
          if (!page) break;
          const { events: batch, nextOffset } = page;

          for (const event of batch) {
            if (event && event.id) {
              const key = getEventKey(event);
              const existing = dbProductsMap.get(key);
              if (!existing || event.created_at > existing.created_at) {
                dbProductsMap.set(key, event);
              }
              if (event.pubkey) profileSetFromProducts.add(event.pubkey);
            }
          }

          editProductContext(Array.from(dbProductsMap.values()), true);

          if (nextOffset === null) break;
          offset = nextOffset;
        } catch (error) {
          console.error("Failed to fetch products batch from database:", error);
          break;
        }
      }

      const filter: Filter = {
        kinds: [30402],
        // Pre-rebrand listings carry the legacy MilkMarket tag; fetch both.
        "#t": ["SelfSown", "MilkMarket", "FREEMILK"],
      };

      const specificPubkeyFilter: Filter = {
        kinds: [30402],
        authors: [
          "99cefa645b00817373239aebb96d2d1990244994e5e565566c82c04b8dc65b54",
        ],
      };

      const zapsnagFilter: Filter = {
        kinds: [1],
        "#t": ["self-sown-zapsnag", "milk-market-zapsnag"],
      };

      let fetchedEvents: NostrEvent[] = [];
      try {
        fetchedEvents = await nostr.fetch(
          [filter, specificPubkeyFilter, zapsnagFilter],
          {},
          relays,
          {
            resolveOnTimeout: true,
            timeout: CACHED_FIRST_RELAY_TIMEOUT_MS,
          }
        );
      } catch (error) {
        // Relay failure must not cost us the DB-cached products already
        // seeded above — listings and their images keep rendering.
        console.error("Failed to fetch products from relays:", error);
      }
      if (!fetchedEvents.length) {
        console.error("No products found with filter: ", filter);
      }

      // Cache valid product events to database
      fetchedEvents = await filterPublicContent(fetchedEvents);
      const validProductEvents = fetchedEvents.filter(isValidProductRelayEvent);
      if (validProductEvents.length > 0) {
        cacheEventsToDatabase(validProductEvents).catch((error) =>
          console.error("Failed to cache products to database:", error)
        );
      }

      // Merge relay events on top of the accumulated DB products
      for (const event of fetchedEvents) {
        if (!isValidProductRelayEvent(event)) continue;
        const key = getEventKey(event);
        const existing = dbProductsMap.get(key);
        if (!existing || event.created_at >= existing.created_at) {
          dbProductsMap.set(key, event);
        }
        profileSetFromProducts.add(event.pubkey);
      }

      const mergedProductArray = Array.from(dbProductsMap.values());

      editProductContext(mergedProductArray, false);

      resolve({
        productEvents: mergedProductArray,
        profileSetFromProducts,
      });
    } catch (error) {
      reject(error);
    }
  });
};

export function getReportTargetIdentifiers(event: NostrEvent): {
  referencedPubkeys: string[];
  referencedEventIds: string[];
} {
  const referencedPubkeys = event.tags
    .filter((tag: string[]) => tag[0] === "p" && tag[1])
    .map((tag: string[]) => tag[1]!);
  const referencedEventIds = event.tags
    .filter((tag: string[]) => tag[0] === "e" && tag[1])
    .map((tag: string[]) => tag[1]!);

  return { referencedPubkeys, referencedEventIds };
}

export const fetchReports = async (
  nostr: NostrManager,
  relays: string[],
  products: NostrEvent[],
  editReportsContext: (reportEvents: NostrEvent[], isLoading: boolean) => void,
  additionalProfilePubkeys: string[] = []
): Promise<{
  reportEvents: NostrEvent[];
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      const productIds = new Set(products.map((product) => product.id));
      const sellerPubkeys = new Set(
        [
          ...products.map((product) => product.pubkey),
          ...additionalProfilePubkeys,
        ].filter(Boolean)
      );

      const reportEventsMap = new Map<string, NostrEvent>();

      const isRelevantReportEvent = (event: NostrEvent): boolean => {
        const { referencedPubkeys, referencedEventIds } =
          getReportTargetIdentifiers(event);

        return (
          referencedEventIds.some((eventId) => productIds.has(eventId)) ||
          referencedPubkeys.some((pubkey) => sellerPubkeys.has(pubkey))
        );
      };

      const upsertReportEvent = (event: NostrEvent) => {
        if (!isRelevantReportEvent(event)) return;

        const existing = reportEventsMap.get(event.id);
        if (!existing || event.created_at >= existing.created_at) {
          reportEventsMap.set(event.id, event);
        }
      };

      try {
        const params = new URLSearchParams();
        Array.from(sellerPubkeys).forEach((pubkey) =>
          params.append("p", pubkey)
        );
        Array.from(productIds).forEach((productId) =>
          params.append("e", productId)
        );
        const response = await fetch(
          `/api/db/fetch-reports?${params.toString()}`
        );
        if (response.ok) {
          const reportsFromDb: NostrEvent[] = await response.json();
          reportsFromDb.forEach(upsertReportEvent);

          if (reportEventsMap.size > 0) {
            editReportsContext(
              Array.from(reportEventsMap.values()).sort(
                (a, b) => b.created_at - a.created_at
              ),
              false
            );
          }
        }
      } catch (error) {
        console.error("Failed to fetch reports from database: ", error);
      }

      const reportFilters: Filter[] = [];
      if (sellerPubkeys.size > 0) {
        reportFilters.push({
          kinds: [1984],
          "#p": Array.from(sellerPubkeys),
        });
      }
      if (productIds.size > 0) {
        reportFilters.push({
          kinds: [1984],
          "#e": Array.from(productIds),
        });
      }

      if (reportFilters.length === 0) {
        editReportsContext([], false);
        resolve({ reportEvents: [] });
        return;
      }

      const fetchedEvents = await nostr.fetch(reportFilters, {}, relays);
      fetchedEvents.forEach(upsertReportEvent);

      const reportEvents = Array.from(reportEventsMap.values()).sort(
        (a, b) => b.created_at - a.created_at
      );
      editReportsContext(reportEvents, false);

      const validReports = fetchedEvents.filter(
        (event) => event.id && event.sig && event.pubkey && event.kind === 1984
      );
      if (validReports.length > 0) {
        cacheEventsToDatabase(validReports).catch((error) =>
          console.error("Failed to cache reports to database:", error)
        );
      }

      resolve({ reportEvents });
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchCart = async (
  nostr: NostrManager,
  signer: NostrSigner | undefined,
  relays: string[],
  editCartContext: (cartAddresses: string[][], isLoading: boolean) => void,
  products: NostrEvent[]
): Promise<{
  cartList: ProductData[];
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      if (!signer) {
        resolve({
          cartList: [],
        });
        return;
      }
      const userPubkey = await signer.getPubKey();

      const filter: Filter = {
        kinds: [30405],
        authors: [userPubkey],
      };

      const cartArrayFromRelay: ProductData[] = [];
      let cartAddressesArray: string[][] = [];

      const fetchedEvents: Array<NostrEvent> = await nostr.fetch(
        [filter],
        {},
        relays
      );

      for (const event of fetchedEvents) {
        try {
          const eventContent = await signer.decrypt(userPubkey, event.content);
          if (eventContent) {
            const addressArray = JSON.parse(eventContent);
            cartAddressesArray = addressArray;
            for (const addressElement of addressArray) {
              if (!Array.isArray(addressElement) || addressElement[0] !== "a") {
                continue;
              }
              const address = addressElement[1];
              if (typeof address !== "string") continue;
              const [kind, sellerPubkey, ...dParts] = address.split(":");
              const dTag = dParts.join(":");
              if (
                kind !== "30402" ||
                !sellerPubkey ||
                !isHexPubkey(sellerPubkey) ||
                !dTag
              ) {
                continue;
              }
              const foundEvent = products.find(
                (event) =>
                  event.kind === 30402 &&
                  event.pubkey === sellerPubkey &&
                  event.tags.some((tag) => tag[0] === "d" && tag[1] === dTag)
              );
              if (foundEvent) {
                cartArrayFromRelay.push(parseTags(foundEvent) as ProductData);
              }
            }
          }
        } catch (error) {
          console.error("Failed to parse cart: ", error);
        }
      }

      const uniqueProducts = new Map<
        string,
        ProductData & { selectedQuantity: number }
      >();
      for (const product of cartArrayFromRelay) {
        if (uniqueProducts.has(product.id)) {
          // If product exists, increment quantity
          const existing = uniqueProducts.get(product.id)!;
          existing.selectedQuantity += 1;
        } else {
          // If new product, add it with quantity 1
          uniqueProducts.set(product.id, {
            ...product,
            selectedQuantity: 1,
          });
        }
      }
      const updatedCartList = Array.from(uniqueProducts.values());
      editCartContext(cartAddressesArray, false);
      resolve({
        cartList: updatedCartList,
      });
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchShopProfile = async (
  nostr: NostrManager,
  relays: string[],
  pubkeyShopProfileToFetch: string[],
  editShopContext: (
    shopEvents: Map<string, ShopProfile>,
    isLoading: boolean
  ) => void
): Promise<{
  shopProfileMap: Map<string, ShopProfile>;
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      const shopEvents: NostrEvent[] = [];

      const shopProfile: Map<string, ShopProfile | any> = new Map(
        pubkeyShopProfileToFetch.map((pubkey) => [pubkey, null])
      );

      if (pubkeyShopProfileToFetch.length === 0) {
        editShopContext(new Map(), false);
        resolve({ shopProfileMap: new Map() });
        return;
      }

      // First load from database
      try {
        const profilesFromDb = await fetchProfileEventsFromDb(
          [30019],
          pubkeyShopProfileToFetch
        );
        const shopProfilesFromDb = profilesFromDb.filter(
          (e: NostrEvent) =>
            e.kind === 30019 && pubkeyShopProfileToFetch.includes(e.pubkey)
        );

        if (shopProfilesFromDb.length > 0) {
          shopProfilesFromDb.sort(
            (a: NostrEvent, b: NostrEvent) => b.created_at - a.created_at
          );
          const latestEventsMap: Map<string, NostrEvent> = new Map();
          shopProfilesFromDb.forEach((event: NostrEvent) => {
            if (!latestEventsMap.has(event.pubkey)) {
              latestEventsMap.set(event.pubkey, event);
            }
          });

          latestEventsMap.forEach((event, pubkey) => {
            try {
              const shopProfileSetting = {
                pubkey: event.pubkey,
                content: JSON.parse(event.content),
                created_at: event.created_at,
                event: event,
              };
              shopProfile.set(pubkey, shopProfileSetting);
            } catch (error) {
              console.error(
                // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
                `Failed to parse shop profile from DB for pubkey: ${pubkey}`,
                error
              );
            }
          });

          if (shopProfile.size > 0) {
            editShopContext(shopProfile, false);
          }
        }
      } catch (error) {
        console.error("Failed to fetch shop profiles from database: ", error);
      }

      const shopFilter: Filter = {
        kinds: [30019],
        authors: pubkeyShopProfileToFetch,
      };

      try {
        shopEvents.push(
          ...(await nostr.fetch([shopFilter], {}, relays, {
            resolveOnTimeout: true,
            timeout: CACHED_FIRST_RELAY_TIMEOUT_MS,
          }))
        );
      } catch (error) {
        // Relay failure must not cost us the DB-cached shop profiles already
        // seeded above — the shop logo keeps rendering from the cache.
        console.error("Failed to fetch shop profiles from relays:", error);
      }

      if (shopEvents.length > 0) {
        shopEvents.sort((a, b) => b.created_at - a.created_at);

        const latestEventsMap: Map<string, NostrEvent> = new Map();
        shopEvents.forEach((event) => {
          if (!latestEventsMap.has(event.pubkey)) {
            latestEventsMap.set(event.pubkey, event);
          }
        });

        latestEventsMap.forEach((event, pubkey) => {
          try {
            const shopProfileSetting = {
              pubkey: event.pubkey,
              content: JSON.parse(event.content),
              created_at: event.created_at,
              event: event,
            };
            shopProfile.set(pubkey, shopProfileSetting);
          } catch (error) {
            console.error(
              // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
              `Failed to parse shop profile for pubkey: ${pubkey}`,
              error
            );
          }
        });

        editShopContext(shopProfile, false);

        // Cache shop profiles to database via API
        const validShopEvents = shopEvents.filter(
          (e) => e.id && e.sig && e.pubkey && e.kind === 30019
        );
        if (validShopEvents.length > 0) {
          cacheEventsToDatabase(validShopEvents).catch((error) =>
            console.error("Failed to cache shop profiles to database:", error)
          );
        }

        resolve({ shopProfileMap: shopProfile });
      } else {
        editShopContext(shopProfile, false);
        resolve({ shopProfileMap: shopProfile });
      }
    } catch (error) {
      reject(error);
    }
  });
};

export async function verifyProfilesNip05(
  profileMap: Map<string, NipProfile | null>,
  concurrency = 8
): Promise<void> {
  const profiles = Array.from(profileMap.values()).filter(
    (profile): profile is NipProfile =>
      profile !== null && !!profile?.content?.nip05
  );

  for (let i = 0; i < profiles.length; i += concurrency) {
    await Promise.all(
      profiles.slice(i, i + concurrency).map(async (profile) => {
        const nip05 = profile.content.nip05!;
        const pubkey: string = profile.pubkey;
        const host = nip05.includes("@") ? nip05.split("@")[1] : undefined;
        try {
          profile.nip05Verified = await verifyNip05Identifier(nip05, pubkey);
        } catch (error) {
          profile.nip05Verified = false;
          console.error("Failed to verify NIP-05 identifier", {
            host,
            pubkey,
            nip05,
            error,
          });
        }
      })
    );
  }
}

export const fetchProfile = async (
  nostr: NostrManager,
  relays: string[],
  pubkeyProfilesToFetch: string[],
  editProfileContext: (
    profileMap: Map<string, NipProfile | null>,
    isLoading: boolean
  ) => void,
  existingProfileMap: Map<string, any> = new Map()
): Promise<{
  profileMap: Map<string, NipProfile | null>;
}> => {
  const hydrationGeneration = ++profileHydrationGeneration;
  return promiseFromAsync(async function (resolve, reject) {
    try {
      if (!pubkeyProfilesToFetch.length) {
        const preservedProfileMap = new Map(existingProfileMap);
        editProfileContext(preservedProfileMap, false);
        resolve({ profileMap: preservedProfileMap });
        return;
      }

      const mergedProfileMap = new Map(existingProfileMap);
      const updateProfileIfNewer = (profile: any) => {
        if (!profile?.pubkey) return;

        const existingProfile = mergedProfileMap.get(profile.pubkey);
        if (
          !existingProfile ||
          (profile.created_at ?? 0) >= (existingProfile.created_at ?? 0)
        ) {
          // A kind-0 event does not contain badge state. Keep badges already
          // validated for this profile visible until a conclusive NIP-58
          // resolution replaces them.
          mergedProfileMap.set(
            profile.pubkey,
            profile.badges === undefined &&
              existingProfile?.badges !== undefined
              ? { ...profile, badges: existingProfile.badges }
              : profile
          );
        }
      };

      const dbProfileMap = new Map<string, NipProfile>();
      try {
        const profilesFromDb = await fetchProfileEventsFromDb(
          [0],
          pubkeyProfilesToFetch
        );
        const latestDbEvents = new Map<string, NostrEvent>();

        for (const event of profilesFromDb) {
          if (
            event.kind === 0 &&
            pubkeyProfilesToFetch.includes(event.pubkey)
          ) {
            const existing = latestDbEvents.get(event.pubkey);
            if (!existing || event.created_at > existing.created_at) {
              latestDbEvents.set(event.pubkey, event);
            }
          }
        }

        for (const [pubkey, event] of latestDbEvents.entries()) {
          try {
            const content = JSON.parse(event.content);
            const profile: NipProfile = {
              pubkey: event.pubkey,
              created_at: event.created_at,
              content,
              nip05Verified: false,
            };
            dbProfileMap.set(pubkey, profile);
            updateProfileIfNewer(profile);
          } catch (error) {
            // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
            console.error(`Failed to parse profile from DB: ${pubkey}`, error);
          }
        }

        if (dbProfileMap.size > 0) {
          editProfileContext(new Map(mergedProfileMap), false);
          await verifyProfilesNip05(dbProfileMap);
          editProfileContext(new Map(mergedProfileMap), false);
        }
      } catch (error) {
        console.error("Failed to fetch profiles from database: ", error);
      }

      const subParams: { kinds: number[]; authors?: string[] } = {
        kinds: [0],
        authors: Array.from(pubkeyProfilesToFetch),
      };

      const profileMap: Map<string, NipProfile | null> = new Map(
        Array.from(pubkeyProfilesToFetch).map((pubkey) => [
          pubkey,
          mergedProfileMap.get(pubkey) || dbProfileMap.get(pubkey) || null,
        ])
      );
      const updatedProfiles = new Map<string, NipProfile | null>();

      let fetchedEvents: NostrEvent[] = [];
      try {
        fetchedEvents = await nostr.fetch([subParams], {}, relays, {
          resolveOnTimeout: true,
          timeout: CACHED_FIRST_RELAY_TIMEOUT_MS,
        });
      } catch (error) {
        // Relay failure must not cost us the DB-cached profiles already
        // seeded above — avatars keep rendering from the cache.
        console.error("Failed to fetch profiles from relays:", error);
      }

      for (const event of fetchedEvents) {
        if (event.kind !== 0) continue;
        const existing = profileMap.get(event.pubkey);
        if (
          existing === null ||
          !existing ||
          event.created_at > existing.created_at
        ) {
          try {
            const content = JSON.parse(event.content);
            const profile: NipProfile = {
              pubkey: event.pubkey,
              created_at: event.created_at,
              content,
              nip05Verified: false,
            };
            profileMap.set(event.pubkey, profile);
            updatedProfiles.set(event.pubkey, profile);
            updateProfileIfNewer(profile);
          } catch (error) {
            console.error(
              // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
              `Failed parse profile for pubkey: ${event.pubkey}, ${event.content}`,
              error
            );
          }
        }
      }

      await verifyProfilesNip05(updatedProfiles);

      // Cache profiles to database via API (reconstruct from fetched events)
      const validProfileEvents = fetchedEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 0
      );
      if (validProfileEvents.length > 0) {
        cacheEventsToDatabase(validProfileEvents).catch((error) =>
          console.error("Failed to cache profiles to database:", error)
        );
      }

      editProfileContext(new Map(mergedProfileMap), false);

      resolve({ profileMap: mergedProfileMap });

      // Do not make kind-0 profile publication wait for the several relay
      // queries required by NIP-58. Only a complete result may replace badges,
      // and only while this is still the latest profile hydration run.
      void fetchNip58ProfileBadges(nostr, relays, pubkeyProfilesToFetch)
        .then((badgeResults) => {
          if (hydrationGeneration !== profileHydrationGeneration) return;

          let badgesChanged = false;
          for (const [pubkey, result] of badgeResults) {
            if (!result.complete) continue;
            const profile = mergedProfileMap.get(pubkey);
            if (!profile) continue;
            mergedProfileMap.set(pubkey, {
              ...profile,
              badges: result.badges,
            });
            badgesChanged = true;
          }

          if (
            badgesChanged &&
            hydrationGeneration === profileHydrationGeneration
          ) {
            editProfileContext(new Map(mergedProfileMap), false);
          }
        })
        .catch((error) => {
          console.error("Failed to fetch NIP-58 profile badges:", error);
        });
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchGiftWrappedChatsAndMessages = async (
  nostr: NostrManager,
  signer: NostrSigner | undefined,
  relays: string[],
  editChatContext: (chatsMap: ChatsMap, isLoading: boolean) => void,
  userPubkey?: string
): Promise<{
  profileSetFromChats: Set<string>;
}> => {
  return promiseFromAsync(async function (resolve, _reject) {
    // if no userPubkey, user is not signed in
    if (!userPubkey) {
      editChatContext(new Map(), false);
      resolve({ profileSetFromChats: new Set() });
      return;
    } else {
      // Load from database first
      const chatMessagesFromCache = new Map<string, NostrMessageEvent>();

      if (!signer) {
        // The cached-messages endpoint requires a signed proof of pubkey
        // ownership. Without a signer we cannot prove ownership, so skip the
        // cache read entirely instead of issuing a request that is guaranteed
        // to be rejected with 401.
        console.warn(
          "Skipping cached message fetch: no signer available to prove pubkey ownership."
        );
      } else {
        try {
          const signedEvent = await signer.sign(
            buildSignedHttpRequestProofTemplate(
              buildMessagesListProof(userPubkey)
            )
          );
          const response = await fetch(
            `/api/db/fetch-messages?pubkey=${userPubkey}`,
            {
              headers: {
                [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
              },
            }
          );
          if (response.ok) {
            const messagesFromDb = await response.json();
            for (const event of messagesFromDb) {
              if (!chatMessagesFromCache.has(event.id)) {
                chatMessagesFromCache.set(event.id, {
                  ...event,
                  sig: event.sig || "",
                  read: event.is_read === true,
                } as NostrMessageEvent);
              }
            }
          } else {
            console.error(
              `Failed to fetch messages from database: ${response.status} ${response.statusText}`
            );
          }
        } catch (error) {
          console.error("Failed to fetch messages from database: ", error);
        }
      }

      const chatsMap = new Map();
      try {
        const processedWrapIds = new Set<string>();

        const addToChatsMap = (
          pubkeyOfChat: string,
          event: NostrMessageEvent
        ) => {
          // pubkeyOfChat is the person you are chatting with if incoming, or the person you are sending to if outgoing
          if (!chatsMap.has(pubkeyOfChat)) {
            chatsMap.set(pubkeyOfChat, [event]);
          } else {
            chatsMap.get(pubkeyOfChat).push(event);
          }
        };

        const ALLOWED_SUBJECTS = new Set([
          "listing-inquiry",
          "order-payment",
          "order-info",
          "payment-change",
          "order-receipt",
          "shipping-info",
          "zapsnag-order",
        ]);

        // Double-unwrap one gift wrap (1059 -> seal kind 13 -> rumor kind 14).
        // Isolated in its own try/catch: a single malformed, spam, or
        // rotated-key wrap must NOT throw out of the batch and blank out every
        // order message (the previous serial loop did exactly that).
        const decryptWrap = async (event: NostrEvent): Promise<any | null> => {
          try {
            const sealEventString = await signer!.decrypt(
              event.pubkey,
              event.content
            );
            if (!sealEventString) return null;
            const sealEvent = JSON.parse(sealEventString);
            if (sealEvent?.kind !== 13) return null;
            const messageEventString = await signer!.decrypt(
              sealEvent.pubkey,
              sealEvent.content
            );
            if (!messageEventString) return null;
            const messageEvent = JSON.parse(messageEventString);
            if (messageEvent?.pubkey !== sealEvent.pubkey) return null;
            return messageEvent;
          } catch (err) {
            console.warn("Skipping undecryptable gift wrap", event?.id, err);
            return null;
          }
        };

        // Decrypt a batch of wraps with bounded concurrency, then fold the
        // rumors into chatsMap. Decryption is the slow part: for a NIP-46
        // (bunker) signer each decrypt is a relay round-trip, so a serial loop
        // over N orders is 2N sequential round-trips. Running up to 8 at once
        // parallelizes those round-trips (harmless for the CPU-bound nsec
        // signer, whose concurrent unlocks are coalesced single-flight).
        const processWraps = async (wraps: NostrEvent[]) => {
          const pending = wraps.filter(
            (e): e is NostrEvent => !!e?.id && !processedWrapIds.has(e.id)
          );
          if (pending.length === 0) return;
          const CONCURRENCY = 8; // cap concurrent decrypts to stay courteous to bunker signers
          const decrypted: (any | null)[] = new Array(pending.length);
          let cursor = 0;
          const worker = async () => {
            while (cursor < pending.length) {
              const i = cursor++;
              const pendingEvent = pending[i];
              if (!pendingEvent) continue;
              decrypted[i] = await decryptWrap(pendingEvent);
            }
          };
          await Promise.all(
            Array.from(
              { length: Math.min(CONCURRENCY, pending.length) },
              worker
            )
          );

          for (let i = 0; i < pending.length; i++) {
            const event = pending[i];
            if (!event) continue;
            processedWrapIds.add(event.id);
            const messageEvent = decrypted[i];
            if (!messageEvent) continue;

            const tagsMap: Map<string, string> = new Map(
              messageEvent.tags.map(([k, v]: [string, string]) => [k, v])
            );
            const subject = tagsMap.get("subject") ?? null;
            if (!subject || !ALLOWED_SUBJECTS.has(subject)) continue;

            const recipientPubkey = tagsMap.get("p") ?? null; // pubkey you sent the message to
            if (typeof recipientPubkey !== "string") {
              console.error(
                `fetchGiftWrappedChatsAndMessages: missing recipient pubkey for wrap ${event.id}`
              );
              continue;
            }

            const cachedMessage = chatMessagesFromCache.get(event.id);
            const chatMessage: NostrMessageEvent = {
              ...messageEvent,
              sig: "",
              read: cachedMessage ? cachedMessage.read : false,
              wrappedEventId: event.id,
            };
            if (messageEvent.pubkey === userPubkey) {
              addToChatsMap(recipientPubkey, chatMessage);
            } else {
              addToChatsMap(messageEvent.pubkey, chatMessage);
            }
          }
        };

        const sortAndPublish = () => {
          chatsMap.forEach((value: NostrMessageEvent[]) => {
            value.sort(
              (a: NostrMessageEvent, b: NostrMessageEvent) =>
                a.created_at - b.created_at
            );
          });
          // New Map instance each publish so React sees a fresh reference.
          editChatContext(new Map(chatsMap), false);
        };

        // Phase 1 — decrypt and render the server-cached wraps first for a fast
        // first paint. Only publish once the DECRYPTED map is non-empty so a
        // cache of pure DMs (all filtered out) can't flash an empty "no orders"
        // table before relay results arrive.
        await processWraps(
          Array.from(chatMessagesFromCache.values()) as unknown as NostrEvent[]
        );
        if (chatsMap.size > 0) {
          sortAndPublish();
        }

        // Phase 2 — merge in relay results. A relay failure is NON-FATAL: the
        // same encrypted 1059 wraps are cached in Postgres, so we keep showing
        // what we have instead of blanking the dashboard.
        let fetchedEvents: NostrEvent[] = [];
        try {
          fetchedEvents = await nostr.fetch(
            [
              {
                kinds: [1059],
                "#p": [userPubkey],
              },
            ],
            {},
            relays
          );
        } catch (relayError) {
          console.error(
            "Relay gift-wrap fetch failed; showing cached messages only:",
            relayError
          );
        }

        await processWraps(fetchedEvents);
        sortAndPublish();

        // Cache newly fetched relay wraps to the database (only valid, signed
        // 1059 events; cached rows are already persisted).
        const validMessages = fetchedEvents.filter(
          (e) => e.id && e.sig && e.pubkey && e.kind === 1059
        );
        if (validMessages.length > 0) {
          cacheEventsToDatabase(validMessages).catch((error) =>
            console.error("Failed to cache messages to database:", error)
          );
        }

        resolve({ profileSetFromChats: new Set(chatsMap.keys()) });
      } catch (error) {
        // Never reject: both callers wipe the chat context to an empty map on
        // rejection, which would blank out messages we may have already
        // surfaced in phase 1. Publish whatever we have and resolve.
        console.error("fetchGiftWrappedChatsAndMessages failed:", error);
        editChatContext(new Map(chatsMap), false);
        resolve({ profileSetFromChats: new Set(chatsMap.keys()) });
      }
    }
  });
};

// Must stay in sync with MAX_ADDRESSES in pages/api/db/fetch-reviews.ts:
// requests larger than this are rejected with a 400, so fetchReviews chunks
// bigger address sets into batches of this size.
const REVIEW_FETCH_BATCH_SIZE = 500;

export const fetchReviews = async (
  nostr: NostrManager,
  relays: string[],
  products: NostrEvent[],
  editReviewsContext: (
    merchantReviewsMap: Map<string, number[]>,
    productReviewsMap: Map<string, Map<string, Map<string, string[][]>>>,
    isLoading: boolean,
    reviewEventIds?: Map<string, string>,
    reviewReplies?: Map<
      string,
      { pubkey: string; content: string; created_at: number; eventId: string }[]
    >
  ) => void
): Promise<{
  merchantScoresMap: Map<string, number[]>;
  productReviewsMap: Map<string, Map<string, Map<string, string[][]>>>;
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      const addresses = products
        .map((product) => {
          const dTag = product.tags.find(
            (tag: string[]) => tag[0] === "d"
          )?.[1];
          if (!dTag) return null;
          return `a:${product.kind}:${product.pubkey}:${dTag}`;
        })
        .filter((address): address is string => address !== null);

      const productReviewsMap = new Map<
        string,
        Map<string, Map<string, string[][]>>
      >();

      const reviewScoreTracker = new Map<
        string,
        { score: number; created_at: number }
      >();
      const reviewEventIdMap = new Map<string, string>();
      const reviewEventIdsByEventId = new Map<string, string>();

      const getReviewScoreKey = (
        merchantPubkey: string,
        productDTag: string,
        reviewerPubkey: string
      ) => `${merchantPubkey}:${productDTag}:${reviewerPubkey}`;

      const processReviewEvent = (event: NostrEvent, addressTag: string) => {
        const [_, _kind, merchantPubkey, productDTag] = addressTag.split(":");
        if (!merchantPubkey || !productDTag) return;

        const ratingTags = event.tags.filter(
          (tag: string[]) => tag[0] === "rating"
        );
        const commentArray = ["comment", event.content];
        ratingTags.unshift(commentArray);

        const scoreKey = getReviewScoreKey(
          merchantPubkey,
          productDTag,
          event.pubkey
        );
        const score = calculateWeightedScore(event.tags);
        const existingScore = reviewScoreTracker.get(scoreKey);

        if (!existingScore || event.created_at > existingScore.created_at) {
          reviewScoreTracker.set(scoreKey, {
            score,
            created_at: event.created_at,
          });
        }

        const reviewKey = `${productDTag}:${event.pubkey}`;
        const existingEventId = reviewEventIdMap.get(reviewKey);
        if (!existingEventId) {
          reviewEventIdMap.set(reviewKey, event.id);
          reviewEventIdsByEventId.set(event.id, reviewKey);
        }

        if (!productReviewsMap.has(merchantPubkey)) {
          productReviewsMap.set(merchantPubkey, new Map());
        }

        const merchantProducts = productReviewsMap.get(merchantPubkey)!;
        if (!merchantProducts.has(productDTag)) {
          merchantProducts.set(productDTag, new Map());
        }

        const productReviews = merchantProducts.get(productDTag)!;
        const createdAt = event.created_at;
        const existingReview = productReviews.get(event.pubkey);

        if (
          !existingReview ||
          createdAt >
            Number(existingReview.find((item) => item[0] === "created_at")?.[1])
        ) {
          const updatedReview = existingReview
            ? existingReview.map((item) => {
                if (item[0] === "created_at") {
                  return ["created_at", createdAt.toString()];
                }
                return item;
              })
            : [...ratingTags, ["created_at", createdAt.toString()]];

          productReviews.set(event.pubkey, updatedReview);
          const oldEventId = reviewEventIdMap.get(reviewKey);
          if (oldEventId && oldEventId !== event.id) {
            reviewEventIdsByEventId.delete(oldEventId);
          }
          reviewEventIdMap.set(reviewKey, event.id);
          reviewEventIdsByEventId.set(event.id, reviewKey);
        }
      };

      // First load from database. The endpoint filters by product address in
      // SQL, so a small shop only transfers its own reviews instead of every
      // platform review. Keep the client-side address check as defense in
      // depth. The endpoint caps each request at REVIEW_FETCH_BATCH_SIZE
      // addresses, so chunk larger sets (e.g. full marketplace loads) and
      // merge the batches before processing.
      try {
        const uniqueAddresses = [...new Set(addresses)];
        const reviewsFromDb: NostrEvent[] = [];
        for (
          let start = 0;
          start < uniqueAddresses.length;
          start += REVIEW_FETCH_BATCH_SIZE
        ) {
          const response = await fetch("/api/db/fetch-reviews", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              addresses: uniqueAddresses.slice(
                start,
                start + REVIEW_FETCH_BATCH_SIZE
              ),
            }),
          });
          if (!response.ok) throw new Error("Failed to fetch reviews");
          reviewsFromDb.push(...(await response.json()));
        }

        for (const event of reviewsFromDb) {
          const addressTag = event.tags.find(
            (tag: string[]) => tag[0] === "d"
          )?.[1];
          if (!addressTag || !addresses.includes(addressTag)) continue;
          processReviewEvent(event, addressTag);
        }

        if (reviewScoreTracker.size > 0 || productReviewsMap.size > 0) {
          const merchantScoresMap = new Map<string, number[]>();
          reviewScoreTracker.forEach(({ score }, key) => {
            const merchantPubkey = key.split(":")[0]!;
            if (!merchantScoresMap.has(merchantPubkey)) {
              merchantScoresMap.set(merchantPubkey, []);
            }
            merchantScoresMap.get(merchantPubkey)!.push(score);
          });

          const cleanedProductReviewsMap = new Map(productReviewsMap);
          cleanedProductReviewsMap.forEach((merchantProducts) => {
            merchantProducts.forEach((productReviews) => {
              productReviews.forEach((review, reviewerPubkey) => {
                const cleanedReview = review.filter(
                  (item) => item[0] !== "created_at"
                );
                if (cleanedReview.length > 0) {
                  productReviews.set(reviewerPubkey, cleanedReview);
                }
              });
            });
          });
          editReviewsContext(
            merchantScoresMap,
            cleanedProductReviewsMap,
            false,
            new Map(reviewEventIdMap)
          );
        }
      } catch (error) {
        console.error("Failed to fetch reviews from database: ", error);
      }

      const reviewsFilter: Filter = {
        kinds: [31555],
        "#d": addresses,
      };

      const fetchedEvents = await nostr.fetch([reviewsFilter], {}, relays);

      for (const event of fetchedEvents) {
        const addressTag = event.tags.find((tag) => tag[0] === "d")?.[1];
        if (!addressTag) continue;
        processReviewEvent(event, addressTag);
      }

      const merchantScoresMap = new Map<string, number[]>();
      reviewScoreTracker.forEach(({ score }, key) => {
        const merchantPubkey = key.split(":")[0]!;
        if (!merchantScoresMap.has(merchantPubkey)) {
          merchantScoresMap.set(merchantPubkey, []);
        }
        merchantScoresMap.get(merchantPubkey)!.push(score);
      });

      productReviewsMap.forEach((merchantProducts) => {
        merchantProducts.forEach((productReviews) => {
          productReviews.forEach((review, reviewerPubkey) => {
            const cleanedReview = review.filter(
              (item) => item[0] !== "created_at"
            );
            if (cleanedReview.length > 0) {
              productReviews.set(reviewerPubkey, cleanedReview);
            }
          });
        });
      });

      // Fetch NIP-22 comment replies for review events
      const reviewRepliesMap = new Map<
        string,
        {
          pubkey: string;
          content: string;
          created_at: number;
          eventId: string;
        }[]
      >();
      const allReviewEventIds = Array.from(reviewEventIdMap.values());

      if (allReviewEventIds.length > 0) {
        try {
          const commentsResponse = await fetch("/api/db/fetch-comments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reviewEventIds: allReviewEventIds }),
          });
          if (commentsResponse.ok) {
            const commentsFromDb = await commentsResponse.json();
            for (const comment of commentsFromDb) {
              const eTag = comment.tags.find(
                (tag: string[]) =>
                  (tag[0] === "e" || tag[0] === "E") &&
                  tag[1] != null &&
                  allReviewEventIds.includes(tag[1])
              );
              if (eTag) {
                const reviewEventId = eTag[1];
                if (!reviewRepliesMap.has(reviewEventId)) {
                  reviewRepliesMap.set(reviewEventId, []);
                }
                const existing = reviewRepliesMap.get(reviewEventId)!;
                if (!existing.some((r) => r.eventId === comment.id)) {
                  existing.push({
                    pubkey: comment.pubkey,
                    content: comment.content,
                    created_at: comment.created_at,
                    eventId: comment.id,
                  });
                }
              }
            }
          }

          // Fetch from relays
          const commentsFilter: Filter = {
            kinds: [1111],
            "#e": allReviewEventIds,
          };
          const commentEvents = await nostr.fetch([commentsFilter], {}, relays);

          for (const comment of commentEvents) {
            const eTag = comment.tags.find(
              (tag) =>
                (tag[0] === "e" || tag[0] === "E") &&
                allReviewEventIds.includes(tag[1]!)
            );
            if (eTag) {
              const reviewEventId = eTag[1]!;
              if (!reviewRepliesMap.has(reviewEventId)) {
                reviewRepliesMap.set(reviewEventId, []);
              }
              const existing = reviewRepliesMap.get(reviewEventId)!;
              if (!existing.some((r) => r.eventId === comment.id)) {
                existing.push({
                  pubkey: comment.pubkey,
                  content: comment.content,
                  created_at: comment.created_at,
                  eventId: comment.id,
                });
              }
            }
          }

          // Cache comment events
          const validComments = commentEvents.filter(
            (e) => e.id && e.sig && e.pubkey && e.kind === 1111
          );
          if (validComments.length > 0) {
            cacheEventsToDatabase(validComments).catch((error) =>
              console.error(
                "Failed to cache comment events to database:",
                error
              )
            );
          }
        } catch (error) {
          console.error("Failed to fetch review replies:", error);
        }
      }

      editReviewsContext(
        merchantScoresMap,
        productReviewsMap,
        false,
        reviewEventIdMap,
        reviewRepliesMap
      );

      // Cache reviews to database via API (only valid events)
      const validReviews = fetchedEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 31555
      );
      if (validReviews.length > 0) {
        cacheEventsToDatabase(validReviews).catch((error) =>
          console.error("Failed to cache reviews to database:", error)
        );
      }

      resolve({ merchantScoresMap, productReviewsMap });
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchAllFollows = async (
  nostr: NostrManager,
  relays: string[],
  editFollowsContext: (
    followList: string[],
    firstDegreeFollowsLength: number,
    isLoading: boolean,
    directFollowList?: string[]
  ) => void,
  userPubkey?: string
): Promise<{
  followList: string[];
}> => {
  const wot = getLocalStorageData().wot;

  if (!userPubkey) {
    editFollowsContext([], 0, false, []);
    return {
      followList: [],
    };
  }

  const fetchFollows = async (userPubkey: string) => {
    let secondDegreeFollowsArrayFromRelay: string[] = [];
    let firstDegreeFollowsLength = 0;
    const followsSet: Set<string> = new Set();

    // fetch first-degree follows
    const fetchedEvents = await nostr.fetch(
      [
        {
          kinds: [3],
          authors: [userPubkey],
        },
      ],
      {},
      relays
    );

    const latestContactListEvent = latestContactList(fetchedEvents);

    if (!latestContactListEvent) {
      return {
        followsArrayFromRelay: [],
        firstDegreeFollowsLength: 0,
        directFollowList: [],
      };
    }

    const authors: string[] = [];
    const directFollowsArrayFromRelay = latestContactListEvent.tags
      .filter((tag) => tag[0] === "p")
      .map((tag) => tag[1])
      .filter((pubkey) => isHexString(pubkey!) && !followsSet.has(pubkey!));
    directFollowsArrayFromRelay.forEach((pubkey) => followsSet.add(pubkey!));
    firstDegreeFollowsLength = directFollowsArrayFromRelay.length;
    authors.push(...(directFollowsArrayFromRelay as string[]));

    if (!authors.length) {
      return {
        followsArrayFromRelay: [],
        firstDegreeFollowsLength,
        directFollowList: directFollowsArrayFromRelay as string[],
      };
    }

    // Fetch second-degree follows
    const fetchedSecondDegreeEvents = await nostr.fetch(
      [
        {
          kinds: [3],
          authors,
        },
      ],
      {},
      relays
    );

    const latestSecondDegreeEvents = new Map<string, NostrEvent>();
    for (const followEvent of fetchedSecondDegreeEvents) {
      const latestEvent = latestSecondDegreeEvents.get(followEvent.pubkey);
      if (!latestEvent || followEvent.created_at > latestEvent.created_at) {
        latestSecondDegreeEvents.set(followEvent.pubkey, followEvent);
      }
    }

    for (const followEvent of latestSecondDegreeEvents.values()) {
      const validFollowTags = followEvent.tags
        .filter((tag) => tag[0] === "p")
        .map((tag) => tag[1])
        .filter((pubkey) => isHexString(pubkey!) && !followsSet.has(pubkey!));
      secondDegreeFollowsArrayFromRelay.push(...(validFollowTags as string[]));
    }

    const pubkeyCount: Map<string, number> = new Map();
    secondDegreeFollowsArrayFromRelay.forEach((pubkey) => {
      pubkeyCount.set(pubkey, (pubkeyCount.get(pubkey) || 0) + 1);
    });
    secondDegreeFollowsArrayFromRelay =
      secondDegreeFollowsArrayFromRelay.filter(
        (pubkey) => (pubkeyCount.get(pubkey) || 0) >= wot
      );
    // Concatenate arrays ensuring uniqueness
    const followsArrayFromRelay = Array.from(
      new Set(
        (directFollowsArrayFromRelay as string[]).concat(
          secondDegreeFollowsArrayFromRelay
        )
      )
    );
    return {
      followsArrayFromRelay,
      firstDegreeFollowsLength,
      directFollowList: directFollowsArrayFromRelay as string[],
    };
  };

  const { followsArrayFromRelay, firstDegreeFollowsLength, directFollowList } =
    await fetchFollows(userPubkey);
  editFollowsContext(
    followsArrayFromRelay,
    firstDegreeFollowsLength,
    false,
    directFollowList
  );
  return {
    followList: followsArrayFromRelay,
  };
};

export const fetchAllRelays = async (
  nostr: NostrManager,
  signer: NostrSigner | undefined,
  relays: string[],
  editRelaysContext: (
    relayList: string[],
    readRelayList: string[],
    writeRelayList: string[],
    isLoading: boolean
  ) => void
): Promise<{
  relayList: string[];
  readRelayList: string[];
  writeRelayList: string[];
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      const relayList: string[] = [];
      const relaySet: Set<string> = new Set();
      const readRelayList: string[] = [];
      const readRelaySet: Set<string> = new Set();
      const writeRelayList: string[] = [];
      const writeRelaySet: Set<string> = new Set();

      const userPubkey = await signer?.getPubKey?.();
      if (!userPubkey) {
        resolve({
          relayList: [],
          readRelayList: [],
          writeRelayList: [],
        });
        return;
      }

      // Load from database first
      try {
        const response = await fetch(
          `/api/db/fetch-relays?pubkey=${userPubkey}`
        );
        if (!response.ok) throw new Error("Failed to fetch relay config");
        const relayEventsFromDb = await response.json();

        for (const event of relayEventsFromDb) {
          const validRelays = event.tags.filter(
            (tag: string[]) => tag[0] === "r" && !tag[2]
          );
          const validReadRelays = event.tags.filter(
            (tag: string[]) => tag[0] === "r" && tag[2] === "read"
          );
          const validWriteRelays = event.tags.filter(
            (tag: string[]) => tag[0] === "r" && tag[2] === "write"
          );

          validRelays.forEach((tag: string[]) => relaySet.add(tag[1]!));
          relayList.push(
            ...validRelays
              .map((tag: string[]) => tag[1]!)
              .filter((tag: string[]) => tag !== undefined)
          );

          validReadRelays.forEach((tag: string[]) => readRelaySet.add(tag[1]!));
          readRelayList.push(
            ...validReadRelays
              .map((tag: string[]) => tag[1]!)
              .filter((tag: string[]) => tag !== undefined)
          );

          validWriteRelays.forEach((tag: string[]) =>
            writeRelaySet.add(tag[1]!)
          );
          writeRelayList.push(
            ...validWriteRelays
              .map((tag: string[]) => tag[1]!)
              .filter((tag: string[]) => tag !== undefined)
          );
        }

        if (relayList.length > 0) {
          editRelaysContext(relayList, readRelayList, writeRelayList, false);
        }
      } catch (error) {
        console.error("Failed to fetch relay config from database: ", error);
      }

      const relayfilter: Filter = {
        kinds: [10002],
        authors: [userPubkey],
      };

      const fetchedEvents = await nostr.fetch([relayfilter], {}, relays);

      // Cache relay config events to database
      const validRelayEvents = fetchedEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 10002
      );
      if (validRelayEvents.length > 0) {
        cacheEventsToDatabase(validRelayEvents).catch((error) =>
          console.error(
            "Failed to cache relay config events to database:",
            error
          )
        );
      }

      for (const event of fetchedEvents) {
        const validRelays = event.tags.filter(
          (tag) => tag[0] === "r" && !tag[2]
        );

        const validReadRelays = event.tags.filter(
          (tag) => tag[0] === "r" && tag[2] === "read"
        );

        const validWriteRelays = event.tags.filter(
          (tag) => tag[0] === "r" && tag[2] === "write"
        );

        validRelays.forEach((tag) => {
          if (tag[1] && !relaySet.has(tag[1])) {
            relaySet.add(tag[1]);
            relayList.push(tag[1]);
          }
        });

        validReadRelays.forEach((tag) => {
          if (tag[1] && !readRelaySet.has(tag[1])) {
            readRelaySet.add(tag[1]);
            readRelayList.push(tag[1]);
          }
        });

        validWriteRelays.forEach((tag) => {
          if (tag[1] && !writeRelaySet.has(tag[1])) {
            writeRelaySet.add(tag[1]);
            writeRelayList.push(tag[1]);
          }
        });
      }
      editRelaysContext(relayList, readRelayList, writeRelayList, false);
      resolve({
        relayList: relayList,
        readRelayList: readRelayList,
        writeRelayList: writeRelayList,
      });
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchAllBlossomServers = async (
  nostr: NostrManager,
  signer: NostrSigner | undefined,
  relays: string[],
  editBlossomContext: (blossomServers: string[], isLoading: boolean) => void
): Promise<{
  blossomServers: string[];
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    try {
      const blossomServers: string[] = [];
      const blossomSet: Set<string> = new Set();

      const userPubkey = await signer?.getPubKey?.();
      if (!userPubkey) {
        resolve({
          blossomServers: [],
        });
        return;
      }

      // Load from database first
      try {
        const response = await fetch(
          `/api/db/fetch-blossom?pubkey=${userPubkey}`
        );
        if (!response.ok) throw new Error("Failed to fetch blossom config");
        const blossomEventsFromDb = await response.json();

        for (const event of blossomEventsFromDb) {
          const validBlossomServers = event.tags.filter(
            (tag: string[]) => tag[0] === "server"
          );
          validBlossomServers.forEach((tag: string[]) =>
            blossomSet.add(tag[1]!)
          );
          blossomServers.push(
            ...validBlossomServers
              .map((tag: string[]) => tag[1]!)
              .filter((tag: string[]) => tag !== undefined)
          );
        }

        if (blossomServers.length > 0) {
          editBlossomContext(blossomServers, false);
        }
      } catch (error) {
        console.error("Failed to fetch blossom config from database: ", error);
      }

      const blossomServerfilter: Filter = {
        kinds: [10063],
        authors: [userPubkey],
      };

      const fetchedEvents = await nostr.fetch(
        [blossomServerfilter],
        {},
        relays
      );

      // Cache blossom server config events to database
      const validBlossomEvents = fetchedEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 10063
      );
      if (validBlossomEvents.length > 0) {
        cacheEventsToDatabase(validBlossomEvents).catch((error) =>
          console.error(
            "Failed to cache blossom config events to database:",
            error
          )
        );
      }

      for (const event of fetchedEvents) {
        const validBlossomServers = event.tags.filter(
          (tag) => tag[0] === "server"
        );

        validBlossomServers.forEach((tag) => {
          if (tag[1] && !blossomSet.has(tag[1])) {
            blossomSet.add(tag[1]);
            blossomServers.push(tag[1]);
          }
        });
      }
      editBlossomContext(blossomServers, false);
      resolve({
        blossomServers: blossomServers,
      });
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchCashuWallet = async (
  nostr: NostrManager,
  signer: NostrSigner | undefined,
  relays: string[],
  editCashuWalletContext: (
    proofEvents: any[],
    cashuMints: string[],
    cashuProofs: Proof[],
    isLoading: boolean
  ) => void
): Promise<{
  proofEvents: any[];
  cashuMints: string[];
  cashuProofs: Proof[];
}> => {
  return promiseFromAsync(async function (resolve, reject) {
    const { tokens } = getLocalStorageData();
    const userPubkey = await signer?.getPubKey?.();
    if (!userPubkey) {
      editCashuWalletContext([], [], [], false);
      resolve({
        proofEvents: [],
        cashuMints: [],
        cashuProofs: [],
      });
      return;
    }

    try {
      const enc = new TextEncoder();
      let mostRecentWalletEvent: NostrEvent | null = null;
      const proofEvents: any[] = [];
      const cashuRelays: string[] = [];
      const cashuMints: string[] = [];
      const cashuMintSet: Set<string> = new Set();
      // Escrow-locked proofs must NEVER count as spendable balance — not
      // even ones an old version leaked into localStorage["tokens"] before
      // the lock path stopped writing them there. Resolve the locked-secret
      // set ASYNC so legacy records (no lockedSecrets, v2-keyset tokens that
      // need a mint keyset fetch to decode) are recognized too. If a legacy
      // record can't be decoded this pass (mint unreachable), fail CLOSED:
      // P2PK-shaped secrets — the shape every escrow-locked proof carries
      // and no legitimately-stored wallet proof ever has — are treated as
      // locked, so unresolved escrow material still can't render spendable.
      let escrowResolution: EscrowLockedSecretsResolution = {
        secrets: new Set<string>(),
        hasUnresolvedLegacy: false,
      };
      try {
        escrowResolution = await listEscrowLockedSecretsAsync();
      } catch {
        // Even a wholesale failure here must not break wallet hydration;
        // the empty resolution simply strips nothing this pass.
      }
      const isEscrowLocked = (p: Proof): boolean =>
        isEscrowLockedProof(p, escrowResolution);
      // Reconcile the stored token list so the next refresh can't resurrect
      // a leaked locked proof. CONCURRENCY-SAFE: re-read current storage
      // immediately before the write and remove only locked entries from
      // THAT value — a send/swap that persisted fresh change proofs while
      // the async resolution above was in flight keeps them.
      try {
        const rawTokens = localStorage.getItem("tokens");
        const currentTokens: unknown = rawTokens ? JSON.parse(rawTokens) : [];
        if (
          Array.isArray(currentTokens) &&
          currentTokens.some(isEscrowLocked)
        ) {
          localStorage.setItem(
            "tokens",
            JSON.stringify(
              currentTokens.filter((p: Proof) => !isEscrowLocked(p))
            )
          );
        }
      } catch {
        // Persisting the cleanup is hygiene; the in-memory strip below
        // already keeps the locked proofs out of this run's balance.
      }
      let cashuProofs: Proof[] = [...tokens].filter(
        (p: Proof) => !isEscrowLocked(p)
      ); // Start with existing tokens, minus escrow-locked
      const incomingSpendingHistory: [][] = [];
      // Secrets we positively determine SPENT during this run (mint state +
      // spending history). Used by the pre-resolve localStorage delta-merge so
      // a proof spent here can never be re-introduced as phantom balance.
      const spentSecrets = new Set<string>();

      // Load wallet events from database first
      try {
        const response = await fetch(
          `/api/db/fetch-wallet?pubkey=${userPubkey}`
        );
        if (!response.ok) throw new Error("Failed to fetch wallet events");
        const walletEventsFromDb = await response.json();

        for (const event of walletEventsFromDb) {
          if (event.kind === 17375) {
            try {
              const decrypted = await signer!.decrypt(
                userPubkey,
                event.content
              );
              const walletContent: string[][] = JSON.parse(decrypted);
              walletContent
                .filter((entry) => entry[0] === "mint")
                .forEach((entry) => {
                  if (entry[1] && !cashuMintSet.has(entry[1])) {
                    cashuMintSet.add(entry[1]);
                    cashuMints.push(entry[1]);
                  }
                });
            } catch (error) {
              console.error(
                // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
                `Failed to decrypt wallet config event from DB ${event.id}:`,
                error
              );
            }
          } else if (event.kind === 37375) {
            if (
              !mostRecentWalletEvent ||
              event.created_at > mostRecentWalletEvent.created_at
            ) {
              mostRecentWalletEvent = event;
            }
          } else if (event.kind === 7375 || event.kind === 7376) {
            // Process proof and spending history from DB
            try {
              const eventContent = await signer!.decrypt(
                userPubkey,
                event.content
              );
              if (eventContent) {
                const cashuWalletEventContent = JSON.parse(eventContent);
                if (
                  event.kind === 7375 &&
                  cashuWalletEventContent?.mint &&
                  cashuWalletEventContent?.proofs
                ) {
                  proofEvents.push({
                    id: event.id,
                    mint: cashuWalletEventContent.mint,
                    proofs: cashuWalletEventContent.proofs,
                    created_at: event.created_at,
                    // Preserve the escrow marker (utils/cashu/escrow-backup.ts)
                    // so restore can rebuild the buyer's escrow records from
                    // the database copy — the publish path caches backups to
                    // the DB before relays, so this branch may be the only
                    // place a fresh backup is visible.
                    ...(cashuWalletEventContent.escrow
                      ? { escrow: cashuWalletEventContent.escrow }
                      : {}),
                  });
                  if (!cashuMintSet.has(cashuWalletEventContent.mint)) {
                    cashuMintSet.add(cashuWalletEventContent.mint);
                    cashuMints.push(cashuWalletEventContent.mint);
                  }
                  // Escrow-marked backups are NOT spendable wallet balance
                  // (P2PK-locked proofs) — keep them out of cashuProofs.
                  if (!cashuWalletEventContent.escrow) {
                    cashuProofs = getUniqueProofs([
                      ...cashuProofs,
                      ...cashuWalletEventContent.proofs,
                    ]);
                  }
                } else if (event.kind === 7376 && cashuWalletEventContent) {
                  incomingSpendingHistory.push(cashuWalletEventContent);
                }
              }
            } catch (error) {
              console.error(
                // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
                `Failed to decrypt wallet event from DB ${event.id}:`,
                error
              );
            }
          }
        }

        if (mostRecentWalletEvent) {
          const relayTags = mostRecentWalletEvent.tags.filter(
            (tag: string[]) => tag[0] === "relay"
          );
          relayTags.forEach((tag) => {
            if (tag[1] && !cashuRelays.includes(tag[1])) {
              cashuRelays.push(tag[1]);
            }
          });

          const mintTags = mostRecentWalletEvent.tags.filter(
            (tag: string[]) => tag[0] === "mint"
          );
          mintTags.forEach((tag) => {
            if (tag[1] && !cashuMintSet.has(tag[1])) {
              cashuMintSet.add(tag[1]);
              cashuMints.push(tag[1]);
            }
          });
        }
      } catch (error) {
        console.error("Failed to fetch wallet events from database: ", error);
      }

      // Fetch wallet configuration events (17375) and wallet state events (37375)
      const walletConfigFilter: Filter = {
        kinds: [17375, 37375],
        authors: [userPubkey],
      };

      const hEvents: NostrEvent[] = await nostr.fetch(
        [walletConfigFilter],
        {},
        relays
      );

      // Cache wallet config events to database
      const validWalletConfigEvents = hEvents.filter(
        (e) =>
          e.id && e.sig && e.pubkey && (e.kind === 17375 || e.kind === 37375)
      );
      if (validWalletConfigEvents.length > 0) {
        cacheEventsToDatabase(validWalletConfigEvents).catch((error) =>
          console.error(
            "Failed to cache wallet config events to database:",
            error
          )
        );
      }

      // Process wallet configuration events
      for (const event of hEvents) {
        try {
          if (event.kind === 17375) {
            // Mints are stored in the encrypted content, not in tags
            try {
              const decrypted = await signer!.decrypt(
                userPubkey,
                event.content
              );
              const walletContent: string[][] = JSON.parse(decrypted);
              walletContent
                .filter((entry) => entry[0] === "mint")
                .forEach((entry) => {
                  if (entry[1] && !cashuMintSet.has(entry[1])) {
                    cashuMintSet.add(entry[1]);
                    cashuMints.push(entry[1]);
                  }
                });
            } catch (decryptError) {
              console.error(
                // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
                `Failed to decrypt wallet config event ${event.id}:`,
                decryptError
              );
            }
          } else if (event.kind === 37375) {
            // Find the most recent wallet state event
            if (
              !mostRecentWalletEvent ||
              event.created_at > mostRecentWalletEvent.created_at
            ) {
              mostRecentWalletEvent = event;
            }
          }
        } catch (error) {
          console.error(
            // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
            `Failed to process wallet config event ${event.id}:`,
            error
          );
        }
      }

      // Extract relay and mint information from most recent wallet event
      if (mostRecentWalletEvent) {
        try {
          const relayTags = mostRecentWalletEvent.tags.filter(
            (tag: string[]) => tag[0] === "relay"
          );
          relayTags.forEach((tag) => {
            if (tag[1] && !cashuRelays.includes(tag[1])) {
              cashuRelays.push(tag[1]);
            }
          });

          const mintTags = mostRecentWalletEvent.tags.filter(
            (tag: string[]) => tag[0] === "mint"
          );
          mintTags.forEach((tag) => {
            if (tag[1] && !cashuMintSet.has(tag[1])) {
              cashuMintSet.add(tag[1]);
              cashuMints.push(tag[1]);
            }
          });
        } catch (error) {
          console.error("Failed to process most recent wallet event:", error);
        }
      }

      // Use cashu-specific relays if available, otherwise use default relays
      const effectiveRelays = cashuRelays.length > 0 ? cashuRelays : relays;

      // Fetch proof events (7375) and spending history events (7376)
      const proofFilter: Filter = {
        kinds: [7375, 7376],
        authors: [userPubkey],
      };

      const proofEvents_raw: NostrEvent[] = await nostr.fetch(
        [proofFilter],
        {},
        effectiveRelays
      );

      // Cache wallet proof events to database
      const validWalletProofEvents = proofEvents_raw.filter(
        (e) => e.id && e.sig && e.pubkey && (e.kind === 7375 || e.kind === 7376)
      );
      if (validWalletProofEvents.length > 0) {
        cacheEventsToDatabase(validWalletProofEvents).catch((error) =>
          console.error(
            "Failed to cache wallet proof events to database:",
            error
          )
        );
      }

      // Process proof and spending history events
      for (const event of proofEvents_raw) {
        try {
          const eventContent = await signer!.decrypt(userPubkey, event.content);
          if (!eventContent) {
            console.warn(`Failed to decrypt event content for ${event.id}`);
            continue;
          }

          const cashuWalletEventContent = JSON.parse(eventContent);

          if (event.kind === 7375) {
            // Process proof events
            if (
              cashuWalletEventContent?.mint &&
              cashuWalletEventContent?.proofs
            ) {
              proofEvents.push({
                id: event.id,
                mint: cashuWalletEventContent.mint,
                proofs: cashuWalletEventContent.proofs,
                created_at: event.created_at,
                // Escrow backups (utils/cashu/escrow-backup.ts) carry an
                // `escrow` marker. Keep it so restore can rebuild the
                // buyer's escrow records — but never merge these proofs
                // into the spendable wallet below: they are P2PK-locked
                // escrow funds, not balance.
                ...(cashuWalletEventContent.escrow
                  ? { escrow: cashuWalletEventContent.escrow }
                  : {}),
              });

              // Add mint to our set if not already present
              if (!cashuMintSet.has(cashuWalletEventContent.mint)) {
                cashuMintSet.add(cashuWalletEventContent.mint);
                cashuMints.push(cashuWalletEventContent.mint);
              }

              // Add proofs to our collection (will be filtered later).
              // Escrow-marked backups are excluded — locked proofs are not
              // spendable wallet balance.
              if (!cashuWalletEventContent.escrow) {
                cashuProofs = getUniqueProofs([
                  ...cashuProofs,
                  ...cashuWalletEventContent.proofs,
                ]);
              }
            }
          } else if (event.kind === 7376 && cashuWalletEventContent) {
            // Process spending history events
            incomingSpendingHistory.push(cashuWalletEventContent);
          }
        } catch (error) {
          // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
          console.error(`Failed to process wallet event ${event.id}:`, error);
        }
      }

      // Remove spent proofs and handle spending history
      const eventsToDelete: string[] = [];

      for (const mint of cashuMints) {
        try {
          const wallet = new CashuWallet(new CashuMint(mint));
          await wallet.loadMint();

          // Filter proofs for this specific mint
          const mintProofs = cashuProofs.filter((proof) => {
            // Check if this proof belongs to this mint by checking keyset compatibility
            return proofEvents.some(
              (pe) =>
                pe.mint === mint &&
                pe.proofs.some((p: Proof) => p.id === proof.id)
            );
          });

          if (mintProofs.length > 0) {
            // Check proof states for this mint
            const Ys = mintProofs.map((p: Proof) =>
              hashToCurve(enc.encode(p.secret)).toHex(true)
            );

            const proofsStates = await wallet.checkProofsStates(mintProofs);
            const spentYs = new Set(
              proofsStates
                .filter((state) => state.state === "SPENT")
                .map((state) => state.Y)
            );

            // Remove spent proofs (compare by secret, not reference)
            cashuProofs = cashuProofs.filter((proof) => {
              const mintProofIndex = mintProofs.findIndex(
                (mp) => mp.secret === proof.secret
              );
              if (mintProofIndex !== -1) {
                return !spentYs.has(Ys[mintProofIndex]!);
              }
              return true;
            });

            // Record spent secrets so the pre-resolve localStorage delta-merge
            // below can never re-introduce them as phantom balance.
            mintProofs.forEach((mp, idx) => {
              if (spentYs.has(Ys[idx]!)) spentSecrets.add(mp.secret);
            });

            // Mark fully spent proof events for deletion. Escrow backups are
            // exempt: they are the buyer's recovery material for unresolved
            // escrows (custody rule — records are never truncated), so a
            // boot-time cleanup must not delete them.
            for (const proofEvent of proofEvents) {
              if (proofEvent.mint === mint && !proofEvent.escrow) {
                const eventYs = proofEvent.proofs.map((p: Proof) =>
                  hashToCurve(enc.encode(p.secret)).toHex(true)
                );
                const allSpent = eventYs.every((y: string) => spentYs.has(y));
                if (allSpent && eventYs.length > 0) {
                  eventsToDelete.push(proofEvent.id);
                }
              }
            }
          }
        } catch (error) {
          // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
          console.error(`Failed to check proofs for mint ${mint}:`, error);
        }
      }

      // Process spending history to determine which proofs to add/remove
      try {
        const outProofIds = incomingSpendingHistory
          .filter((eventTags) =>
            eventTags.some((tag) => tag[0] === "direction" && tag[1] === "out")
          )
          .flatMap((eventTags) =>
            eventTags
              .filter((tag) => tag[0] === "e" && tag[3] === "destroyed")
              .map((tag) => tag[1])
          )
          .filter((eventId) => eventId !== "") as string[];

        const inProofIds = incomingSpendingHistory
          .filter((eventTags) =>
            eventTags.some(
              (tag) =>
                tag[0] === "direction" && (tag[1] === "in" || tag[1] === "out")
            )
          )
          .map((eventTags) => {
            const createdTag = eventTags.find(
              (tag) => tag[0] === "e" && tag[3] === "created"
            );
            return createdTag ? createdTag[1] : "";
          })
          .filter((eventId) => eventId !== "") as string[];

        // Remove proofs from events that were spent (out direction)
        const destroyedProofs = proofEvents
          .filter((event) => outProofIds.includes(event.id))
          .flatMap((event) => event.proofs);

        cashuProofs = cashuProofs.filter(
          (proof) =>
            !destroyedProofs.some(
              (destroyed: Proof) => destroyed.secret === proof.secret
            )
        );

        // Track history-destroyed secrets for the pre-resolve delta-merge.
        destroyedProofs.forEach((d: Proof) => {
          if (d?.secret) spentSecrets.add(d.secret);
        });

        // Add back proofs that were created but not spent
        const proofIdsToAddBack = inProofIds.filter(
          (id) => !outProofIds.includes(id)
        );

        // Escrow-marked backups publish no spending history, so their ids
        // never appear here — the `!event.escrow` guard is belt-and-braces
        // against a foreign client having written history for them.
        const proofsToAddBack = proofEvents
          .filter(
            (event) => proofIdsToAddBack.includes(event.id) && !event.escrow
          )
          .flatMap((event) => event.proofs);

        cashuProofs = getUniqueProofs([...cashuProofs, ...proofsToAddBack]);

        // Add spent event IDs to deletion list
        eventsToDelete.push(...outProofIds);
      } catch (error) {
        console.error("Failed to process spending history:", error);
      }

      // Delete spent events — but only those we haven't already asked the
      // signer to delete in a prior boot. Without this guard, every page
      // refresh re-issues a deletion request for the same SPENT kind:7375
      // events (relays may not honor the deletion, or a remote signer like
      // NIP-46 requires per-event approval), which surfaces as an endless
      // "approve this deletion" prompt loop after the recent wallet recovery
      // work added more spent events to history.
      if (eventsToDelete.length > 0) {
        const uniqueIds = Array.from(new Set(eventsToDelete));
        const newIds = filterUnrequestedEventIds(uniqueIds);
        if (newIds.length > 0) {
          try {
            await deleteEvent(nostr, signer!, newIds);
            markEventsRequestedForDeletion(newIds);
          } catch (error) {
            console.error("Failed to delete spent events:", error);
          }
        }
      }

      // Final deduplication
      cashuProofs = getUniqueProofs(cashuProofs);

      // Delta-merge with the CURRENT localStorage tokens before publishing.
      // This run snapshotted localStorage at the top and then did seconds of
      // async work (DB/relay fetch + per-mint checkProofsStates + deleteEvent).
      // If a send/melt completed during that window it spent the old proofs and
      // wrote fresh change proofs to localStorage that this run never saw. Add
      // back any current-localStorage proof we did NOT prove spent, so resolving
      // can't clobber fresh post-send change with a stale/empty set.
      try {
        const { tokens: freshTokens } = getLocalStorageData();
        if (Array.isArray(freshTokens) && freshTokens.length > 0) {
          const known = new Set(cashuProofs.map((p) => p.secret));
          const additions = freshTokens.filter(
            (p: Proof) =>
              p &&
              p.secret &&
              !known.has(p.secret) &&
              !spentSecrets.has(p.secret) &&
              !isEscrowLocked(p)
          );
          if (additions.length > 0) {
            cashuProofs = getUniqueProofs([...cashuProofs, ...additions]);
          }
        }
      } catch (mergeError) {
        console.error(
          "Failed to delta-merge localStorage tokens before resolve:",
          mergeError
        );
      }

      editCashuWalletContext(proofEvents, cashuMints, cashuProofs, false);

      resolve({
        proofEvents: proofEvents,
        cashuMints: cashuMints,
        cashuProofs: cashuProofs,
      });
    } catch (error) {
      console.error("Fatal error in fetchCashuWallet:", error);
      editCashuWalletContext([], [], [], false);
      reject(error);
    }
  });
};

export const fetchAllCommunities = async (
  nostr: NostrManager,
  relays: string[],
  editCommunityContext: (
    communities: Map<string, Community>,
    isLoading: boolean
  ) => void
): Promise<Map<string, Community>> => {
  return promiseFromAsync(async (resolve, reject) => {
    try {
      const dbCommunityMap = new Map<string, Community>();
      try {
        const response = await fetch("/api/db/fetch-communities");
        if (response.ok) {
          const communitiesFromDb = await response.json();
          if (communitiesFromDb.length > 0) {
            for (const event of communitiesFromDb) {
              const community = parseCommunityEvent(event);
              if (community) {
                dbCommunityMap.set(community.id, community);
              }
            }
            if (dbCommunityMap.size > 0) {
              editCommunityContext(new Map(dbCommunityMap), false);
            }
          }
        }
      } catch (error) {
        console.error("Failed to fetch communities from database: ", error);
      }

      const filter: Filter = {
        kinds: [34550],
        // Pre-rebrand communities carry the legacy milkmarket tag; fetch both.
        "#t": ["selfsown", "milkmarket"],
      };

      const fetchedEvents = await nostr.fetch([filter], {}, relays);

      const communityMap = new Map(dbCommunityMap);

      for (const event of fetchedEvents) {
        const community = parseCommunityEvent(event);
        if (community) {
          const existing = communityMap.get(community.id);
          if (!existing || community.createdAt >= existing.createdAt) {
            communityMap.set(community.id, community);
          }
        }
      }

      editCommunityContext(communityMap, false);

      // Cache communities to database via API (only valid events)
      const validCommunities = fetchedEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 34550
      );
      if (validCommunities.length > 0) {
        cacheEventsToDatabase(validCommunities).catch((error) =>
          console.error("Failed to cache communities to database:", error)
        );
      }

      resolve(communityMap);
    } catch (error) {
      reject(error);
    }
  });
};

type ApprovalInfo = {
  approvalId: string;
  approver: string;
  created_at: number;
};

function buildApprovalMap(approvals: NostrEvent[]): Map<string, ApprovalInfo> {
  const approvalByPostId = new Map<string, ApprovalInfo>();
  for (const ap of approvals) {
    const eTags = ap.tags
      .filter((t) => t[0] === "e")
      .map((t) => t[1])
      .filter((id): id is string => !!id);
    for (const approvedId of eTags) {
      const existing = approvalByPostId.get(approvedId);
      if (!existing || ap.created_at > existing.created_at) {
        approvalByPostId.set(approvedId, {
          approvalId: ap.id,
          approver: ap.pubkey,
          created_at: ap.created_at,
        });
      }
    }
  }
  return approvalByPostId;
}

function annotatePosts(
  posts: NostrEvent[],
  approvalByPostId: Map<string, ApprovalInfo>
): NostrEvent[] {
  const annotated = posts.map((post) => {
    const approval = approvalByPostId.get(post.id);
    const a: any = { ...post };
    if (approval) {
      a.approved = true;
      a.approvalEventId = approval.approvalId;
      a.approvedBy = approval.approver;
    } else {
      a.approved = false;
    }
    return a as NostrEvent;
  });
  annotated.sort((a, b) => b.created_at - a.created_at);
  return annotated;
}

// returns CommunityPost[] (posts augmented with approval metadata)
export const fetchCommunityPosts = async (
  nostr: NostrManager,
  community: Community,
  limit: number = 20,
  onCachedPosts?: (posts: NostrEvent[]) => void
): Promise<NostrEvent[]> => {
  return promiseFromAsync(async (resolve, _reject) => {
    if (!community) {
      resolve([]);
      return;
    }
    // DB-cached posts/approvals are hoisted above the try so the resilient
    // fallback (below) can surface them even if the relay fetch throws. The
    // DB cache already holds the approved posts, so a cold/slow relay pool —
    // common on the storefront fast-path, unlike the marketplace full-load that
    // keeps the pool warm — must never strand the feed on a perpetual
    // "Loading posts..." spinner by rejecting and discarding the cache.
    const dbPostsMap = new Map<string, NostrEvent>();
    const dbApprovalsMap = new Map<string, NostrEvent>();
    const annotateFromCache = (): NostrEvent[] => {
      const approvals = Array.from(dbApprovalsMap.values()).filter((ap) =>
        community.moderators.includes(ap.pubkey)
      );
      const approvalByPostId = buildApprovalMap(approvals);
      return annotatePosts(Array.from(dbPostsMap.values()), approvalByPostId);
    };
    const resolveFromCache = () => {
      resolve(annotateFromCache());
    };
    try {
      const communityAddress = `${community.kind}:${community.pubkey}:${community.d}`;
      const { relays: userRelays } = getLocalStorageData();
      const combinedRelays = Array.from(
        new Set([...community.relays.all, ...userRelays])
      );

      try {
        const response = await fetch("/api/db/fetch-community-posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ communityAddress, includeApprovals: true }),
        });
        if (response.ok) {
          const { posts: postsFromDb, approvals: approvalsFromDb } =
            await response.json();
          for (const post of postsFromDb) {
            dbPostsMap.set(post.id, post);
          }
          for (const approval of approvalsFromDb) {
            dbApprovalsMap.set(approval.id, approval);
          }
        }
      } catch (error) {
        console.error("Failed to fetch community data from database:", error);
      }

      // Progressive render: surface the DB-cached approved posts immediately so
      // the feed paints without waiting on relays (mirrors the community-metadata
      // DB-seed-then-relay-update pattern). Relay results below enrich/replace
      // this set; if relays are cold/slow on the storefront fast-path the feed
      // still shows content instead of an indefinite "Loading posts..." spinner.
      if (onCachedPosts) {
        const cached = annotateFromCache();
        if (cached.length > 0) {
          onCachedPosts(cached);
        }
      }

      if (combinedRelays.length === 0) {
        resolveFromCache();
        return;
      }

      const approvalRelays = community.relays.approvals.length
        ? community.relays.approvals
        : combinedRelays;

      const approvalFilter: Filter = {
        kinds: [4550],
        "#a": [communityAddress],
        limit: limit * 4,
      };

      const approvalEvents = await nostr.fetch(
        [approvalFilter],
        {},
        approvalRelays,
        { resolveOnTimeout: true, timeout: 10000 }
      );

      for (const ap of approvalEvents) {
        dbApprovalsMap.set(ap.id, ap);
      }

      const allApprovals = Array.from(dbApprovalsMap.values());
      const validApprovals = allApprovals.filter((ap) =>
        community.moderators.includes(ap.pubkey)
      );

      const approvalByPostId = buildApprovalMap(validApprovals);

      const approvedEventIds = Array.from(approvalByPostId.keys());
      if (approvedEventIds.length === 0) {
        resolve(Array.from(dbPostsMap.values()));
        return;
      }

      const requestRelays = community.relays.requests.length
        ? community.relays.requests
        : combinedRelays;
      const batchSize = 50;
      const postEvents: NostrEvent[] = [];
      for (let i = 0; i < approvedEventIds.length; i += batchSize) {
        const batchIds = approvedEventIds.slice(i, i + batchSize);
        if (batchIds.length > 0) {
          const postsFilter: Filter = {
            kinds: [1111],
            ids: batchIds,
          };
          const batchEvents = await nostr.fetch(
            [postsFilter],
            {},
            requestRelays,
            { resolveOnTimeout: true, timeout: 10000 }
          );
          postEvents.push(...batchEvents);
        }
      }

      for (const post of postEvents) {
        dbPostsMap.set(post.id, post);
      }

      const validPostsToCache = postEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 1111
      );
      const validApprovalsToCache = approvalEvents.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 4550
      );
      const eventsToCache = [...validPostsToCache, ...validApprovalsToCache];
      if (eventsToCache.length > 0) {
        cacheEventsToDatabase(eventsToCache).catch((error) =>
          console.error(
            "Failed to cache community posts/approvals to database:",
            error
          )
        );
      }

      const allPosts = Array.from(dbPostsMap.values());
      resolve(annotatePosts(allPosts, approvalByPostId));
    } catch (error) {
      console.error("Failed to fetch community posts:", error);
      resolveFromCache();
    }
  });
};

export const fetchPendingPosts = async (
  nostr: NostrManager,
  community: Community,
  limit: number = 20
): Promise<NostrEvent[]> => {
  return promiseFromAsync(async (resolve, reject) => {
    try {
      const { relays: userRelays } = getLocalStorageData();
      const communityAddress = `${community.kind}:${community.pubkey}:${community.d}`;
      const approvedPostEvents = await fetchCommunityPosts(
        nostr,
        community,
        limit * 2
      );
      const approvedPostIds = new Set(approvedPostEvents.map((p) => p.id));

      // Fetch post requests using 'requests' relays (or fallback to all)
      const requestRelays = Array.from(
        new Set([
          ...community.relays.requests,
          ...community.relays.all,
          ...userRelays,
        ])
      );
      if (requestRelays.length === 0) {
        resolve([]);
        return;
      }
      const postRequestFilter: Filter = {
        kinds: [1111],
        "#a": [communityAddress],
        limit: limit,
      };

      const allPostRequests = await nostr.fetch(
        [postRequestFilter],
        {},
        requestRelays,
        { resolveOnTimeout: true, timeout: 10000 }
      );

      const validPostsToCache = allPostRequests.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 1111
      );
      if (validPostsToCache.length > 0) {
        cacheEventsToDatabase(validPostsToCache).catch((error) =>
          console.error(
            "Failed to cache pending community posts to database:",
            error
          )
        );
      }

      const pendingPosts = allPostRequests.filter(
        (post) => !approvedPostIds.has(post.id)
      );
      pendingPosts.sort((a, b) => b.created_at - a.created_at);
      resolve(pendingPosts);
    } catch (error) {
      console.error("Failed to fetch pending posts:", error);
      reject(error);
    }
  });
};

export const fetchStorefrontData = async (
  nostr: NostrManager,
  relays: string[],
  shopPubkey: string,
  editProductContext: (productEvents: NostrEvent[], isLoading: boolean) => void,
  editShopContext: (
    shopEvents: Map<string, ShopProfile>,
    isLoading: boolean
  ) => void,
  editProfileContext: (
    profileData: Map<string, any>,
    isLoading: boolean
  ) => void,
  editReviewsContext: (
    merchantReviewsData: Map<string, number[]>,
    productReviewsData: Map<string, Map<string, Map<string, string[][]>>>,
    isLoading: boolean
  ) => void,
  editCommunityContext: (
    communities: Map<string, Community>,
    isLoading: boolean
  ) => void,
  options?: {
    userPubkey?: string;
  }
): Promise<{
  productEvents: NostrEvent[];
  profileSetFromProducts: Set<string>;
}> => {
  const pubkeysToFetch = [shopPubkey];
  if (options?.userPubkey && options.userPubkey !== shopPubkey) {
    pubkeysToFetch.push(options.userPubkey);
  }

  let productEvents: NostrEvent[] = [];
  const profileSetFromProducts = new Set<string>([shopPubkey]);

  try {
    const profilesFromDb = await fetchProfileEventsFromDb(
      [30019],
      pubkeysToFetch
    );
    const shopProfilesFromDb = profilesFromDb.filter(
      (e: NostrEvent) => e.kind === 30019 && pubkeysToFetch.includes(e.pubkey)
    );
    if (shopProfilesFromDb.length > 0) {
      shopProfilesFromDb.sort(
        (a: NostrEvent, b: NostrEvent) => b.created_at - a.created_at
      );
      const latestEventsMap: Map<string, NostrEvent> = new Map();
      shopProfilesFromDb.forEach((event: NostrEvent) => {
        if (!latestEventsMap.has(event.pubkey)) {
          latestEventsMap.set(event.pubkey, event);
        }
      });
      const shopProfile: Map<string, ShopProfile | any> = new Map();
      latestEventsMap.forEach((event, pubkey) => {
        try {
          shopProfile.set(pubkey, {
            pubkey: event.pubkey,
            content: JSON.parse(event.content),
            created_at: event.created_at,
            event: event,
          });
        } catch (error) {
          console.error(
            // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
            `Failed to parse shop profile from DB for pubkey: ${pubkey}`,
            error
          );
        }
      });
      if (shopProfile.size > 0) {
        editShopContext(shopProfile, true);
      }
    }
  } catch (error) {
    console.error("Failed to pre-fetch shop profile from DB:", error);
  }

  try {
    const response = await fetch(
      `/api/db/fetch-products?pubkey=${encodeURIComponent(shopPubkey)}`
    );
    if (response.ok) {
      const productsFromDb: NostrEvent[] = await response.json();
      if (productsFromDb.length > 0) {
        editProductContext(productsFromDb, true);
        productEvents = productsFromDb;
      }
    }
  } catch (error) {
    console.error("Failed to fetch storefront products from DB:", error);
  }

  const dbProducts = [...productEvents];

  const profilePromise = fetchProfile(
    nostr,
    relays,
    pubkeysToFetch,
    editProfileContext
  ).catch((error) => {
    // Never reset the context here: the DB-cached profile was already seeded
    // above, and wiping it would blank avatars on a transient relay failure.
    console.error("Error fetching storefront profile:", error);
  });

  const shopPromise = fetchShopProfile(
    nostr,
    relays,
    pubkeysToFetch,
    editShopContext
  ).catch((error) => {
    // Never reset the context here: the DB-cached shop profile was already
    // seeded above, and wiping it would blank the shop logo on a transient
    // relay failure (editShopContext replaces the whole map).
    console.error("Error fetching storefront shop profile:", error);
  });

  const productRelayPromise = (async () => {
    try {
      const productFilter: Filter = {
        kinds: [30402],
        authors: [shopPubkey],
      };
      const fetchedProducts = await nostr.fetch([productFilter], {}, relays, {
        resolveOnTimeout: true,
        timeout: CACHED_FIRST_RELAY_TIMEOUT_MS,
      });

      if (fetchedProducts.length > 0) {
        const getEventKey = (event: NostrEvent): string => {
          if (event.kind === 30402) {
            const dTag = event.tags?.find(
              (tag: string[]) => tag[0] === "d"
            )?.[1];
            if (dTag) return `${event.pubkey}:${dTag}`;
          }
          return event.id;
        };

        const mergedMap = new Map<string, NostrEvent>();
        for (const event of dbProducts) {
          if (event?.id) mergedMap.set(getEventKey(event), event);
        }
        for (const event of fetchedProducts) {
          if (!event?.id) continue;
          const key = getEventKey(event);
          const existing = mergedMap.get(key);
          if (!existing || event.created_at >= existing.created_at) {
            mergedMap.set(key, event);
          }
        }

        productEvents = Array.from(mergedMap.values());
        editProductContext(productEvents, false);

        const validProducts = fetchedProducts.filter(
          (e) => e.id && e.sig && e.pubkey
        );
        if (validProducts.length > 0) {
          cacheEventsToDatabase(validProducts).catch((error) =>
            console.error(
              "Failed to cache storefront products to database:",
              error
            )
          );
        }
      } else {
        editProductContext(
          productEvents.length > 0 ? productEvents : [],
          false
        );
      }
    } catch (error) {
      console.error("Error fetching storefront products from relays:", error);
      editProductContext(productEvents.length > 0 ? productEvents : [], false);
    }
  })();

  const reviewPromise = fetchReviews(
    nostr,
    relays,
    dbProducts,
    editReviewsContext
  ).catch((error) => {
    console.error("Error fetching storefront reviews:", error);
    editReviewsContext(new Map(), new Map(), false);
  });

  const communityPromise = (async () => {
    // Resolve the DB cache FIRST, in its own try/catch, then seed the context
    // before touching relays. This mirrors fetchAllCommunities (the marketplace
    // path) so a transient relay failure can never wipe a community that the
    // marketplace — reading the same cached events — still shows. Previously the
    // relay fetch ran first inside the outer try; if it threw, control jumped to
    // the catch and reset the community to an empty map before the DB fallback
    // ever ran, so the seller's stall reported "no community" while the
    // marketplace listed it. This caused the intermittent, device-dependent
    // blank community tab on custom stalls/domains.
    const communityMap = new Map<string, Community>();

    try {
      const response = await fetch("/api/db/fetch-communities");
      if (response.ok) {
        const communitiesFromDb = await response.json();
        for (const event of communitiesFromDb) {
          if (event.pubkey === shopPubkey) {
            const community = parseCommunityEvent(event);
            if (community) communityMap.set(community.id, community);
          }
        }
      }
    } catch (error) {
      console.error(
        "Failed to fetch storefront communities from database:",
        error
      );
    }

    // Publish the DB seed immediately so the seller's community renders without
    // waiting on relays — but only when the DB actually had a match. If the DB
    // came back empty, stay in the loading state so we don't flash a misleading
    // "no community" for a community that lives only on relays.
    if (communityMap.size > 0) {
      editCommunityContext(new Map(communityMap), false);
    }

    try {
      const communityFilter: Filter = {
        kinds: [34550],
        authors: [shopPubkey],
        // Pre-rebrand communities carry the legacy milkmarket tag; fetch both.
        "#t": ["selfsown", "milkmarket"],
      };
      const fetchedCommunities = await nostr.fetch(
        [communityFilter],
        {},
        relays
      );

      for (const event of fetchedCommunities) {
        const community = parseCommunityEvent(event);
        if (community) {
          const existing = communityMap.get(community.id);
          if (!existing || community.createdAt >= existing.createdAt) {
            communityMap.set(community.id, community);
          }
        }
      }

      editCommunityContext(new Map(communityMap), false);

      const validCommunities = fetchedCommunities.filter(
        (e) => e.id && e.sig && e.pubkey && e.kind === 34550
      );
      if (validCommunities.length > 0) {
        cacheEventsToDatabase(validCommunities).catch((error) =>
          console.error(
            "Failed to cache storefront communities to database:",
            error
          )
        );
      }
    } catch (error) {
      console.error(
        "Error fetching storefront communities from relays:",
        error
      );
      // Keep whatever the DB seed produced (possibly empty) — never clobber it
      // to empty on a transient relay failure.
      editCommunityContext(new Map(communityMap), false);
    }
  })();

  await Promise.all([
    profilePromise,
    shopPromise,
    productRelayPromise,
    reviewPromise,
    communityPromise,
  ]);

  if (profileSetFromProducts.size > pubkeysToFetch.length) {
    const allProfilePubkeys = [
      ...new Set([...pubkeysToFetch, ...profileSetFromProducts]),
    ];
    try {
      await fetchProfile(nostr, relays, allProfilePubkeys, editProfileContext);
    } catch {}
  }

  return { productEvents, profileSetFromProducts };
};

// Fetches and decrypts the signed-in user's gift-wrapped messages for a
// storefront view. This is intentionally separate from fetchStorefrontData so
// it can be deferred until AFTER the storefront has painted — decrypting the
// full message history (two signer.decrypt calls per wrap) is heavy and would
// otherwise block the initial render on custom domains / stall routes.
//
// For the shop owner the full chat map is surfaced; for a regular visitor only
// the messages with this shop (direct or tagged to its listings) are kept.
// Returns the set of counterparty pubkeys whose profiles are worth fetching.
export const fetchStorefrontChats = async (
  nostr: NostrManager,
  signer: NostrSigner,
  relays: string[],
  shopPubkey: string,
  userPubkey: string,
  editChatContext: (chatsMap: ChatsMap, isLoading: boolean) => void
): Promise<Set<string>> => {
  const profileSet = new Set<string>();
  try {
    const isShopOwner = userPubkey === shopPubkey;

    let fullChatsMap: ChatsMap = new Map();
    const capturingEditChat = (chatsMap: ChatsMap, _isLoading: boolean) => {
      fullChatsMap = chatsMap;
    };

    const { profileSetFromChats } = await fetchGiftWrappedChatsAndMessages(
      nostr,
      signer,
      relays,
      capturingEditChat,
      userPubkey
    );

    if (isShopOwner) {
      editChatContext(fullChatsMap, false);
      for (const pk of profileSetFromChats) {
        profileSet.add(pk);
      }
    } else {
      const filteredChatsMap: ChatsMap = new Map();

      for (const [counterpartyPubkey, messages] of fullChatsMap.entries()) {
        if (counterpartyPubkey === shopPubkey) {
          filteredChatsMap.set(counterpartyPubkey, messages);
          profileSet.add(counterpartyPubkey);
          continue;
        }

        const relevantMessages = messages.filter((msg: NostrMessageEvent) => {
          const tagsMap = new Map(
            msg.tags?.map(
              (tag: string[]) =>
                [tag[0] ?? "", tag[1] ?? ""] as [string, string]
            ) || []
          );
          const itemTag = tagsMap.get("item") || tagsMap.get("a") || "";
          if (itemTag) {
            const parts = itemTag.split(":");
            if (parts.length >= 2 && parts[1] === shopPubkey) {
              return true;
            }
          }
          return false;
        });

        if (relevantMessages.length > 0) {
          filteredChatsMap.set(counterpartyPubkey, relevantMessages);
          profileSet.add(counterpartyPubkey);
        }
      }

      editChatContext(filteredChatsMap, false);
    }
  } catch (error) {
    console.error("Error fetching storefront chats:", error);
    editChatContext(new Map(), false);
  }

  return profileSet;
};
