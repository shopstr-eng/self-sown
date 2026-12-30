import type { StorefrontConfig } from "@self-sown/domain";
import { Event } from "nostr-tools";

export type {
  BlogPost,
  BlogPostDraft,
  CombinedFormData,
  ContactFormData,
  ProductFormValues,
  ShippingFormData,
  StorefrontColorScheme,
  StorefrontComparisonColumn,
  StorefrontConfig,
  StorefrontPaymentMethodGroup,
  StorefrontNavColors,
  StorefrontNavLayout,
  StorefrontFooterColors,
  StorefrontEmailPopup,
  StorefrontSeoMeta,
  PopupFlowStep,
  PopupFlowAnswer,
  PopupStyle,
  StorefrontFaqItem,
  StorefrontFooter,
  StorefrontFooterLayout,
  StorefrontFooterNewsletter,
  StorefrontBannerSlide,
  StorefrontIngredientItem,
  StorefrontNavLink,
  StorefrontPage,
  StorefrontPolicies,
  StorefrontPolicy,
  StorefrontProductPageConfig,
  StorefrontSection,
  StorefrontSectionType,
  StorefrontSpecificationItem,
  StorefrontSocialLink,
  StorefrontSocialPost,
  StorefrontSocialPostPlatform,
  StorefrontTestimonial,
  StorefrontTimelineItem,
} from "@self-sown/domain";

export type ItemType = "products" | "profiles" | "chats" | "communities";

export type NostrEvent = Event;

export interface NostrMessageEvent extends NostrEvent {
  read: boolean;
  wrappedEventId?: string;
}

export interface ChatObject {
  unreadCount: number;
  decryptedChat: NostrMessageEvent[];
}

export interface CommunityRelays {
  approvals: string[];
  requests: string[];
  metadata: string[];
  all: string[];
}

export interface Community {
  id: string;
  kind: number;
  pubkey: string;
  createdAt: number;
  d: string;
  name: string;
  description: string;
  image: string;
  moderators: string[];
  relays: CommunityRelays;
  relaysList?: string[];
}

export interface CommunityPost extends NostrEvent {
  approved?: boolean;
  approvalEventId?: string;
  approvedBy?: string;
}
export interface ShopProfile {
  pubkey: string;
  content: {
    name: string;
    about: string;
    ui: {
      picture: string;
      banner: string;
      theme: string;
      darkMode: boolean;
    };
    merchants: string[];
    freeShippingThreshold?: number;
    freeShippingCurrency?: string;
    paymentMethodDiscounts?: { [method: string]: number };
    storefront?: StorefrontConfig;
  };
  created_at: number;
  event?: NostrEvent;
}

export interface Nip58ProfileBadge {
  definitionAddress: string;
  awardEventId: string;
  issuerPubkey: string;
  badgeDefinitionDTag: string;
  name: string;
  description?: string;
  image?: string;
  thumbnail?: string;
}

export interface ProfileData {
  pubkey: string;
  content: {
    name?: string;
    display_name?: string;
    picture?: string;
    about?: string;
    banner?: string;
    lud16?: string;
    nip05?: string;
    deleted?: boolean;
    payment_preference?: string;
    fiat_options?: string[];
    ss_donation?: number;
    /** Pre-rebrand donation key; read fallback only, never written. */
    mm_donation?: number;
  };
  created_at: number;
  badges?: Nip58ProfileBadge[];
}

export interface Transaction {
  type: number;
  amount: number;
  date: number;
}

export type FiatOptionsType = {
  [key: string]: string;
};

export interface SavedAddress {
  id: string;
  label: string;
  name: string;
  address: string;
  unit?: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  isDefault: boolean;
}

declare global {
  interface Window {
    nostr: {
      getPublicKey: () => Promise<string>;
      signEvent: (event: any) => Promise<any>;
      nip44: {
        encrypt: (pubkey: string, plainText: string) => Promise<string>;
        decrypt: (pubkey: string, cipherText: string) => Promise<string>;
      };
    };
    webln: any;
  }
}
