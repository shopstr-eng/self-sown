import { useQuery } from "@tanstack/react-query";

import {
  createSellerListingDraftFromEvent,
  selectSellerListingSummaries,
  selectSellerShopProfile,
  withNotificationEmail,
  type NostrEventRecord,
  type SellerSession,
} from "@self-sown/domain";
import {
  createSignedSellerActionAuthEventAsync as createSignedSellerActionAuthEvent,
  createSignedSquareOAuthAuthEventAsync as createSignedSquareOAuthAuthEvent,
  createSignedStripeConnectAuthEventAsync as createSignedStripeConnectAuthEvent,
} from "@self-sown/nostr";

import { mobileApiClient } from "@/lib/api-client";
import { fetchMarketProfile } from "@/lib/market-profile";
import { getNostrProfilePresentation } from "@/lib/nostr-profile-presentation";

export function useSellerProfile(pubkey?: string) {
  return useQuery({
    queryKey: ["seller-profile", pubkey],
    enabled: Boolean(pubkey),
    queryFn: async () => {
      if (!pubkey) {
        throw new Error("Vendor pubkey is required.");
      }
      const profiles = await mobileApiClient.fetchProfiles();
      return selectSellerShopProfile(profiles, pubkey);
    },
  });
}

export function useSellerNostrProfile(pubkey?: string) {
  return useQuery({
    queryKey: ["seller-nostr-profile", pubkey],
    enabled: Boolean(pubkey),
    queryFn: async () => {
      if (!pubkey) {
        throw new Error("Vendor pubkey is required.");
      }
      const profile = await fetchMarketProfile(pubkey);
      return profile ? getNostrProfilePresentation(profile.content) : null;
    },
  });
}

export function useSellerNotificationEmail(session: SellerSession | null) {
  return useQuery({
    queryKey: ["seller-notification-email", session?.pubkey],
    enabled: Boolean(session),
    queryFn: async () => {
      if (!session) {
        throw new Error("Vendor session is required.");
      }

      const signedEvent = await createSignedSellerActionAuthEvent(
        session,
        "notification-email-read"
      );
      return mobileApiClient.fetchSellerNotificationEmail(
        session.pubkey,
        signedEvent
      );
    },
  });
}

export function useSellerListings(pubkey?: string) {
  return useQuery({
    queryKey: ["seller-listings", pubkey],
    enabled: Boolean(pubkey),
    queryFn: async () => {
      if (!pubkey) {
        throw new Error("Vendor pubkey is required.");
      }
      const products = await mobileApiClient.fetchProducts(pubkey);
      return selectSellerListingSummaries(products, pubkey);
    },
  });
}

export function useSellerListingEvents(pubkey?: string) {
  return useQuery({
    queryKey: ["seller-listing-events", pubkey],
    enabled: Boolean(pubkey),
    queryFn: async () => {
      if (!pubkey) {
        throw new Error("Seller pubkey is required.");
      }

      return mobileApiClient.fetchProducts(pubkey);
    },
  });
}

export function findSellerListingDraft(
  events: NostrEventRecord[] | undefined,
  listingId: string
) {
  if (!events) {
    return null;
  }

  const event = events.find((productEvent) => productEvent.id === listingId);
  if (!event) {
    return null;
  }

  return createSellerListingDraftFromEvent(event);
}

export function useStripeConnectStatus(session: SellerSession | null) {
  return useQuery({
    queryKey: ["seller-stripe-status", session?.pubkey],
    enabled: Boolean(session),
    queryFn: async () => {
      if (!session) {
        throw new Error("Vendor session is required.");
      }

      const signedEvent = await createSignedStripeConnectAuthEvent(session);
      return mobileApiClient.getStripeConnectStatus({
        pubkey: session.pubkey,
        signedEvent,
      });
    },
  });
}

export function useSquareConnectionStatus(session: SellerSession | null) {
  return useQuery({
    queryKey: ["seller-square-status", session?.pubkey],
    enabled: Boolean(session),
    queryFn: async () => {
      if (!session) {
        throw new Error("Vendor session is required.");
      }

      const signedEvent = await createSignedSquareOAuthAuthEvent(session, {
        method: "GET",
        path: "/api/square/oauth/status",
      });
      return mobileApiClient.getSquareConnectionStatus({
        pubkey: session.pubkey,
        signedEvent,
      });
    },
  });
}

export function useSellerBootstrap(session: SellerSession | null) {
  const profileQuery = useSellerProfile(session?.pubkey);
  const nostrProfileQuery = useSellerNostrProfile(session?.pubkey);
  const notificationEmailQuery = useSellerNotificationEmail(session);
  const listingsQuery = useSellerListings(session?.pubkey);
  const stripeStatusQuery = useStripeConnectStatus(session);
  const squareStatusQuery = useSquareConnectionStatus(session);

  return {
    profileQuery,
    nostrProfileQuery,
    notificationEmailQuery,
    listingsQuery,
    stripeStatusQuery,
    squareStatusQuery,
    shopProfile: withNotificationEmail(
      profileQuery.data ?? null,
      notificationEmailQuery.data?.email
    ),
  };
}
