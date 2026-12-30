import {
  applyFreePlanLimits,
  sanitizeStorefrontConfigLinks,
} from "@self-sown/domain";
import type { StorefrontConfig } from "@/utils/types/types";
import {
  fetchProfileByPubkeyFromDb,
  fetchShopProfileByPubkeyFromDb,
} from "@/utils/db/db-service";
import { getMembershipView } from "@/utils/pro/membership";

export type ListingStorefrontChrome = {
  storefront: StorefrontConfig;
  shopName: string;
  pictureUrl: string;
};

function readShopContent(content: string): {
  name?: unknown;
  ui?: { picture?: unknown; banner?: unknown };
  storefront?: StorefrontConfig;
} | null {
  try {
    const parsed = JSON.parse(content) as {
      name?: unknown;
      ui?: { picture?: unknown; banner?: unknown };
      storefront?: StorefrontConfig;
    };
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadListingStorefrontChrome(
  pubkey: string
): Promise<ListingStorefrontChrome | null> {
  try {
    const shopEvent = await fetchShopProfileByPubkeyFromDb(pubkey);
    const shop = shopEvent?.content ? readShopContent(shopEvent.content) : null;
    if (!shop?.storefront) return null;

    let isPro = false;
    try {
      isPro = (await getMembershipView(pubkey)).isPro === true;
    } catch {
      isPro = false;
    }

    const sanitized = sanitizeStorefrontConfigLinks(shop.storefront);
    const storefront = isPro ? sanitized : applyFreePlanLimits(sanitized);

    let shopName =
      typeof shop.name === "string" && shop.name.trim() ? shop.name.trim() : "";
    let pictureUrl =
      (typeof shop.ui?.picture === "string" && shop.ui.picture) ||
      (typeof shop.ui?.banner === "string" && shop.ui.banner) ||
      "";

    if (!shopName || !pictureUrl) {
      try {
        const profileEvent = await fetchProfileByPubkeyFromDb(pubkey);
        if (profileEvent?.content) {
          const profile = JSON.parse(profileEvent.content) as {
            display_name?: unknown;
            name?: unknown;
            picture?: unknown;
          };
          if (!shopName) {
            const name =
              (typeof profile.display_name === "string" &&
                profile.display_name) ||
              (typeof profile.name === "string" && profile.name) ||
              "";
            shopName = name.trim();
          }
          if (!pictureUrl && typeof profile.picture === "string") {
            pictureUrl = profile.picture;
          }
        }
      } catch {
        // Keep the shop fields we already have.
      }
    }

    return {
      // Next.js cannot serialize `undefined` values from Nostr shop JSON.
      storefront: JSON.parse(JSON.stringify(storefront)) as StorefrontConfig,
      shopName: shopName || "Stall",
      pictureUrl,
    };
  } catch {
    return null;
  }
}
