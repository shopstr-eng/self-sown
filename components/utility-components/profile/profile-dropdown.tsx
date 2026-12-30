import { LogOut } from "@/utils/nostr/nostr-helper-functions";
import { ProfileMapContext, ShopMapContext } from "@/utils/context/context";
import {
  Dropdown,
  DropdownItem,
  DropdownItemProps,
  DropdownMenu,
  DropdownTrigger,
  User,
  useDisclosure,
} from "@heroui/react";
import { nip19 } from "nostr-tools";
import { useContext, useEffect, useState } from "react";
import { getProfileSlug } from "@/utils/url-slugs";
import {
  ArrowRightStartOnRectangleIcon,
  BuildingStorefrontIcon,
  ChatBubbleBottomCenterIcon,
  CheckIcon,
  ClipboardIcon,
  Cog6ToothIcon,
  ExclamationTriangleIcon,
  UserIcon,
} from "@heroicons/react/24/outline";
import { useRouter } from "next/router";
import NextLink from "next/link";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import SignInModal from "../../sign-in/SignInModal";
import { useStorefrontBranding } from "@/utils/storefront/storefront-branding-context";
import useReportEventFlow from "../use-report-event-flow";
import { copyToClipboard } from "@/utils/clipboard";
import { Nip58ProfileBadge, ProfileData } from "@/utils/types/types";
import { joinClassNames } from "@/utils/class-names";
import {
  isDeletedNostrProfile,
  resolvePublicDisplayName,
  shortPubkeyLabel,
} from "@/utils/profile-display";

import { GlobeAltIcon } from "@heroicons/react/24/outline";

type DropDownKeys =
  | "shop"
  | "shop_profile"
  | "storefront"
  | "inquiry"
  | "settings"
  | "user_profile"
  | "logout"
  | "copy_npub"
  | "report_profile";

type DropdownActionItem = DropdownItemProps & { label: string };

const fetchedProfileContentCache = new Map<string, ProfileData["content"]>();
const inFlightProfileRequests = new Map<
  string,
  Promise<ProfileData["content"] | null>
>();
const MAX_PROFILE_CACHE_ENTRIES = 100;
const MAX_VISIBLE_PROFILE_BADGES = 4;

const trimProfileContentCache = () => {
  while (fetchedProfileContentCache.size > MAX_PROFILE_CACHE_ENTRIES) {
    const oldestKey = fetchedProfileContentCache.keys().next().value;
    if (!oldestKey) break;
    fetchedProfileContentCache.delete(oldestKey);
  }
};

// Cache of pubkey -> verified custom domain (or null when none). Avoids
// re-querying /api/storefront/custom-domain for every dropdown render.
const customDomainCache = new Map<string, string | null>();
const inFlightDomainRequests = new Map<string, Promise<string | null>>();

const clearProfileRequestCaches = () => {
  fetchedProfileContentCache.clear();
  inFlightProfileRequests.clear();
  customDomainCache.clear();
  inFlightDomainRequests.clear();
};

const fetchProfileContent = async (pubkey: string) => {
  try {
    const response = await fetch(
      `/api/db/fetch-profile?pubkey=${encodeURIComponent(pubkey)}`
    );
    if (!response.ok) return null;

    const responseText = await response.text();
    if (!responseText) return null;

    const data = JSON.parse(responseText) as {
      profile?: {
        content?: ProfileData["content"];
      };
    };

    return data?.profile?.content || null;
  } catch {
    return null;
  }
};

const fetchVerifiedCustomDomain = async (
  pubkey: string
): Promise<string | null> => {
  try {
    const response = await fetch(
      `/api/storefront/custom-domain?pubkey=${encodeURIComponent(pubkey)}`
    );
    if (!response.ok) return null;

    const data = await response.json();
    if (
      data &&
      data.verified === true &&
      data.live !== false &&
      typeof data.domain === "string"
    ) {
      return data.domain;
    }
    return null;
  } catch {
    return null;
  }
};

export const ProfileWithDropdown = ({
  pubkey,
  baseClassname,
  nameClassname = "block",
  dropDownKeys,
  bg,
}: {
  baseClassname?: string;
  nameClassname?: string;
  pubkey: string;
  dropDownKeys: DropDownKeys[];
  bg?: string;
}) => {
  const [fetchedProfileContent, setFetchedProfileContent] = useState<
    ProfileData["content"] | null
  >(null);
  const [profileLookupDone, setProfileLookupDone] = useState(false);
  const [isNPubCopied, setIsNPubCopied] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [customDomain, setCustomDomain] = useState<string | null>(null);
  const profileContext = useContext(ProfileMapContext);
  const shopMapContext = useContext(ShopMapContext);
  const npub = pubkey ? nip19.npubEncode(pubkey) : "";
  const router = useRouter();
  const { isLoggedIn } = useContext(SignerContext);
  const { isOpen, onOpen, onClose } = useDisclosure();
  const sellerBranding = useStorefrontBranding();

  const { openReportFlow, reportFlowUi } = useReportEventFlow({
    targetLabel: "Profile",
    reportedPubkey: pubkey,
    onRequireLogin: onOpen,
  });

  const handleDropdownAction = (action: () => void) => {
    setIsDropdownOpen(false);
    action();
  };

  const handleCopyNpub = async () => {
    try {
      const npub = nip19.npubEncode(pubkey);
      const ok = await copyToClipboard(npub);
      if (!ok) {
        throw new Error("Clipboard API is not available");
      }
      setIsNPubCopied(true);
      setTimeout(() => {
        setIsNPubCopied(false);
      }, 2100);
    } catch (error) {
      console.error("Failed to copy npub to clipboard", error);
    }
  };

  const handleReportDropdownAction = () => {
    setIsDropdownOpen(false);
    setTimeout(() => {
      openReportFlow();
    }, 0);
  };

  useEffect(() => {
    let isCancelled = false;

    if (!pubkey) return;
    if (typeof fetch !== "function") return;

    setProfileLookupDone(false);

    const contextProfileContent =
      profileContext.profileData.get(pubkey)?.content;
    if (contextProfileContent) {
      setFetchedProfileContent(contextProfileContent);
      setProfileLookupDone(true);
      return;
    }

    const cachedProfileContent = fetchedProfileContentCache.get(pubkey);
    if (cachedProfileContent) {
      setFetchedProfileContent(cachedProfileContent);
      setProfileLookupDone(true);
      return;
    }

    setFetchedProfileContent(null);
    let request = inFlightProfileRequests.get(pubkey);
    if (!request) {
      request = fetchProfileContent(pubkey)
        .then((content) => {
          if (content) {
            fetchedProfileContentCache.set(pubkey, content);
            trimProfileContentCache();
          }
          return content;
        })
        .finally(() => {
          inFlightProfileRequests.delete(pubkey);
        });
      inFlightProfileRequests.set(pubkey, request);
    }

    request
      .then((content) => {
        if (isCancelled) return;
        if (content) setFetchedProfileContent(content);
        setProfileLookupDone(true);
      })
      .catch(() => {
        if (!isCancelled) setProfileLookupDone(true);
      });

    return () => {
      isCancelled = true;
    };
  }, [pubkey, profileContext.profileData]);

  // Only the "shop" (Visit Vendor) item routes to a custom domain, so skip the
  // lookup entirely for dropdowns that don't render it.
  const hasShopKey = dropDownKeys.includes("shop");

  useEffect(() => {
    if (!pubkey || !hasShopKey) return;
    if (typeof fetch !== "function") return;

    if (customDomainCache.has(pubkey)) {
      setCustomDomain(customDomainCache.get(pubkey) ?? null);
      return;
    }

    let isCancelled = false;
    let request = inFlightDomainRequests.get(pubkey);
    if (!request) {
      request = fetchVerifiedCustomDomain(pubkey)
        .then((domain) => {
          customDomainCache.set(pubkey, domain);
          return domain;
        })
        .finally(() => {
          inFlightDomainRequests.delete(pubkey);
        });
      inFlightDomainRequests.set(pubkey, request);
    }

    request
      .then((domain) => {
        if (!isCancelled) setCustomDomain(domain);
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, [pubkey, hasShopKey]);

  const profile = profileContext.profileData.get(pubkey);
  const profileContent = profile?.content ?? fetchedProfileContent;
  const shopProfile = shopMapContext.shopData.get(pubkey);
  const stallSlug = shopProfile?.content?.storefront?.shopSlug ?? null;
  const sellerDeleted = isDeletedNostrProfile(profileContent);
  const displayName = resolvePublicDisplayName({
    shopName: shopProfile?.content?.name,
    displayName: profileContent?.display_name,
    name: profileContent?.name,
    fallback:
      profileLookupDone || profileContent || shopProfile
        ? npub
          ? shortPubkeyLabel(npub)
          : ""
        : "",
    deleted: sellerDeleted,
  });
  const pfp = sellerDeleted
    ? "/no-avatar.png"
    : profileContent?.picture || "/no-avatar.png";
  const isNip05Verified = !sellerDeleted && (profile?.nip05Verified || false);
  const profileBadges = (profile?.badges || [])
    .filter((badge: Nip58ProfileBadge) => badge.thumbnail || badge.image)
    .slice(0, MAX_VISIBLE_PROFILE_BADGES);
  const displayNameWithBadges = (
    <span className="inline-flex max-w-[14rem] min-w-0 items-center gap-1 sm:max-w-[18rem]">
      <span className="overflow-hidden text-ellipsis whitespace-nowrap">
        {displayName}
      </span>
      {isNip05Verified ? (
        <span className="inline-flex shrink-0" title="Verified">
          <CheckIcon className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">Verified</span>
        </span>
      ) : null}
      {profileBadges.map((badge: Nip58ProfileBadge) => (
        <img
          key={`${badge.definitionAddress}:${badge.awardEventId}`}
          src={badge.thumbnail || badge.image || ""}
          alt={`${badge.name} badge`}
          title={
            badge.description
              ? `${badge.name}: ${badge.description}`
              : badge.name
          }
          className="h-4 w-4 shrink-0 rounded-full border border-white bg-white object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ))}
    </span>
  );

  const shopHref = (() => {
    if (customDomain) return `https://${customDomain}`;
    if (stallSlug) return `/stall/${stallSlug}`;
    const slug = getProfileSlug(pubkey, profileContext.profileData);
    return `/marketplace/${slug}`;
  })();
  const storefrontHref = (() => {
    const shopData = shopMapContext.shopData.get(pubkey);
    const shopSlug = shopData?.content?.storefront?.shopSlug;
    if (shopSlug) return `/stall/${shopSlug}`;
    const slug = getProfileSlug(pubkey, profileContext.profileData);
    return `/marketplace/${slug}`;
  })();
  const inquiryHref = isLoggedIn
    ? `/orders?pk=${encodeURIComponent(npub)}&isInquiry=true`
    : "";

  const DropDownItems: {
    [key in DropDownKeys]: DropdownActionItem;
  } = {
    shop: {
      key: "shop",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: (
        <BuildingStorefrontIcon className={"h-5 w-5 !text-black"} />
      ),
      as: NextLink as unknown as DropdownItemProps["as"],
      href: shopHref,
      onPress: () => {
        handleDropdownAction(() => {
          // Custom domains are external URLs: open them in a new tab so Milk
          // Market stays open. Internal routes use the Next router as usual.
          if (shopHref.startsWith("http")) {
            if (typeof window !== "undefined") {
              window.open(shopHref, "_blank", "noopener,noreferrer");
            }
          } else {
            router.push(shopHref);
          }
        });
      },
      label: stallSlug ? "Visit Stall" : "Visit Vendor",
    },
    storefront: {
      key: "storefront",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: <GlobeAltIcon className={"h-5 w-5 !text-black"} />,
      as: NextLink as unknown as DropdownItemProps["as"],
      href: storefrontHref,
      onPress: () => {
        handleDropdownAction(() => {
          router.push(storefrontHref);
        });
      },
      label: "Visit Stall",
    },
    shop_profile: {
      key: "shop_profile",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: (
        <BuildingStorefrontIcon className={"h-5 w-5 !text-black"} />
      ),
      as: NextLink as unknown as DropdownItemProps["as"],
      href: "/settings/stall",
      onPress: () => {
        handleDropdownAction(() => {
          router.push("/settings/stall");
        });
      },
      label: "Manage Stall",
    },
    inquiry: {
      key: "inquiry",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: (
        <ChatBubbleBottomCenterIcon className={"h-5 w-5 !text-black"} />
      ),
      ...(isLoggedIn
        ? {
            as: NextLink as unknown as DropdownItemProps["as"],
            href: inquiryHref,
          }
        : {}),
      onPress: () => {
        handleDropdownAction(() => {
          if (isLoggedIn) {
            router.push({
              pathname: "/orders",
              query: { pk: npub, isInquiry: true },
            });
          } else {
            onOpen();
          }
        });
      },
      label: "Send Inquiry",
    },
    user_profile: {
      key: "user_profile",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: <UserIcon className={"h-5 w-5 !text-black"} />,
      as: NextLink as unknown as DropdownItemProps["as"],
      href: "/settings/market-profile",
      onPress: () => {
        handleDropdownAction(() => {
          router.push("/settings/market-profile");
        });
      },
      label: "Edit Profile",
    },
    settings: {
      key: "settings",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: <Cog6ToothIcon className={"h-5 w-5 !text-black"} />,
      as: NextLink as unknown as DropdownItemProps["as"],
      href: "/settings",
      onPress: () => {
        handleDropdownAction(() => {
          router.push("/settings");
        });
      },
      label: "View Settings",
    },
    logout: {
      key: "logout",
      color: "danger",
      className:
        "!text-red-600 hover:!bg-red-600 hover:!text-black font-bold data-[hover=true]:!bg-red-600 data-[hover=true]:!text-black",
      startContent: (
        <ArrowRightStartOnRectangleIcon
          className={"h-5 w-5 !text-red-600 group-hover:!text-black"}
        />
      ),
      onPress: () => {
        handleDropdownAction(() => {
          clearProfileRequestCaches();
          LogOut();
          router.push("/marketplace");
        });
      },
      label: "Log Out",
    },
    copy_npub: {
      key: "copy_npub",
      color: "default",
      className:
        "!text-black hover:!bg-gray-100 hover:!text-black font-bold data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black",
      startContent: isNPubCopied ? (
        <CheckIcon className="h-5 w-5 !text-green-600" />
      ) : (
        <ClipboardIcon className="h-5 w-5 !text-black" />
      ),
      onPress: () => {
        handleDropdownAction(() => void handleCopyNpub());
      },
      label: isNPubCopied ? "Copied!" : "Copy public key",
    },
    report_profile: {
      key: "report_profile",
      color: "danger",
      className:
        "!text-red-600 hover:!bg-red-600 hover:!text-black font-bold data-[hover=true]:!bg-red-600 data-[hover=true]:!text-black",
      startContent: (
        <ExclamationTriangleIcon
          className={"h-5 w-5 !text-red-600 group-hover:!text-black"}
        />
      ),
      onPress: () => {
        handleReportDropdownAction();
      },
      label: "Report Profile",
    },
  };

  return (
    <>
      <div
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Dropdown
          isOpen={isDropdownOpen}
          onOpenChange={setIsDropdownOpen}
          className="rounded-md border-4 border-black bg-white shadow-[8px_8px_0px_0px_rgba(0,0,0,1)]"
          placement="bottom-start"
          classNames={{
            content:
              "bg-white border-4 border-black rounded-md p-0 min-w-[200px]",
          }}
        >
          <DropdownTrigger>
            <User
              as="button"
              data-slot="trigger"
              avatarProps={{
                src: pfp,
                className: "border-2 border-black",
              }}
              className={
                "group cursor-pointer rounded-md px-1 py-0.5 transition-all duration-200 hover:bg-white/10 hover:shadow-xs"
              }
              classNames={{
                name: joinClassNames(
                  "overflow-hidden text-ellipsis whitespace-nowrap",
                  bg && bg === "dark" ? "text-white" : "text-black",
                  "hidden",
                  nameClassname,
                  isNip05Verified ? "text-primary-yellow" : "",
                  "group-hover:underline group-hover:underline-offset-2"
                ),
                base: `${baseClassname}`,
              }}
              name={displayNameWithBadges}
            />
          </DropdownTrigger>
          <DropdownMenu
            aria-label="User Actions"
            variant="flat"
            items={dropDownKeys.map((key) => DropDownItems[key])}
            classNames={{
              base: "bg-white p-1",
              list: "bg-white gap-1",
            }}
            itemClasses={{
              base: "!text-black data-[hover=true]:!bg-gray-100 data-[hover=true]:!text-black rounded-xs",
            }}
          >
            {(item) => {
              return (
                <DropdownItem
                  key={item.key}
                  color={item.color}
                  className={item.className}
                  startContent={item.startContent}
                  onPress={item.onPress}
                >
                  {item.label}
                </DropdownItem>
              );
            }}
          </DropdownMenu>
        </Dropdown>
      </div>
      <SignInModal
        isOpen={isOpen}
        onClose={onClose}
        sellerBranding={sellerBranding ?? undefined}
      />
      {reportFlowUi}
    </>
  );
};
