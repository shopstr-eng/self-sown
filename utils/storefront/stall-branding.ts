import type { OgMetaProps } from "@/components/og-head";

type StorefrontSeoMeta = {
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: string;
  keywords?: string;
  locale?: string;
  locationRegion?: string;
  locationCity?: string;
};

type ShopContent = {
  name?: string;
  about?: string;
  ui?: { picture?: string; banner?: string };
  storefront?: { seoMeta?: StorefrontSeoMeta };
};

type ProfileContent = {
  name?: string;
  display_name?: string;
  about?: string;
  picture?: string;
};

export function correctKnownStallCopy(text: string): string {
  return text.replace(
    /\bRearchitecing the food system\b/gi,
    "Rearchitecting the food system"
  );
}

export type ResolvedStallBranding = {
  /** Stall name → user (Nostr profile) name → "Stall". */
  shopName: string;
  /** Stall about → user (Nostr profile) about → "". */
  about: string;
  /**
   * OG/preview image. Custom (seoMeta.ogImage) → stall banner → stall icon →
   * user icon → Self-sown default.
   */
  image: string;
  /**
   * Browser-tab favicon. Stall icon → user icon → "" (empty means the
   * consumer should fall back to the Self-sown default icon). There is no
   * custom favicon field in stall settings, so nothing supersedes the stall
   * icon here.
   */
  favicon: string;
  seo: StorefrontSeoMeta | undefined;
};

/**
 * Resolve a stall's branding values following the fallback hierarchy:
 * custom stall settings (where applicable) → stall icon/info → user (Nostr
 * profile) icon/info → Self-sown default.
 *
 * The resolved values are used for both the favicon and the OG/preview meta
 * tags so they render in the server HTML and are picked up by search engines
 * and social-preview bots.
 */
export function resolveStallBranding(
  shopContent: ShopContent | null | undefined,
  profileContent: ProfileContent | null | undefined
): ResolvedStallBranding {
  const seo = shopContent?.storefront?.seoMeta;

  const stallName = shopContent?.name || "";
  const userName = profileContent?.display_name || profileContent?.name || "";
  const shopName = stallName || userName || "Stall";

  const stallAbout = shopContent?.about || "";
  const userAbout = profileContent?.about || "";
  const about = correctKnownStallCopy(stallAbout || userAbout);

  const stallIcon = shopContent?.ui?.picture || "";
  const stallBanner = shopContent?.ui?.banner || "";
  const userIcon = profileContent?.picture || "";

  const favicon = stallIcon || userIcon || "";
  const image =
    seo?.ogImage ||
    stallBanner ||
    stallIcon ||
    userIcon ||
    "/self-sown-black.png";

  return { shopName, about, image, favicon, seo };
}

/** Builds a storefront title while keeping the platform fallback on Self-sown. */
export function buildStallMetaTitle(params: {
  shopName: string;
  metaTitle?: string;
  subPage?: string;
}): string {
  const { shopName, metaTitle, subPage } = params;
  const pageSuffix = subPage
    ? `: ${subPage.charAt(0).toUpperCase() + subPage.slice(1)}`
    : "";
  if (metaTitle?.trim()) return `${metaTitle.trim()}${pageSuffix}`;
  return subPage
    ? `${shopName}${pageSuffix} | Self-sown`
    : `${shopName}: Farm-Fresh Products | Self-sown`;
}

/**
 * HTML <title> for stall pages. Always names the stall; a custom SEO metaTitle
 * only affects the social preview title (buildStallMetaTitle).
 */
export function buildStallDocumentTitle(
  shopName: string | undefined,
  section?: string
): string {
  const name = typeof shopName === "string" ? shopName.trim() : "";
  if (!name) return "Self-sown Stall";
  const suffix = section
    ? `: ${section.charAt(0).toUpperCase() + section.slice(1)}`
    : "";
  return `${name}${suffix} | Self-sown`;
}

/**
 * Build a unique, crawler-friendly meta description (<= 160 chars) for a stall
 * or seller marketplace page. Falls back through custom SEO description →
 * seller bio → shop name + sample product titles → shop name → platform default
 * so stalls without a bio never emit generic placeholder copy.
 */
export function buildStallMetaDescription(params: {
  metaDescription?: string;
  about?: string;
  shopName?: string;
  productTitles?: string[];
  subPage?: string;
}): string {
  const { metaDescription, about, shopName, productTitles, subPage } = params;
  const clip = (text: string) => {
    if (text.length <= 160) return text;
    const prefix = text
      .slice(0, 157)
      .replace(/\s+\S*$/, "")
      .trimEnd();
    return prefix.replace(/[\uD800-\uDBFF]$/, "") + "...";
  };

  const custom =
    typeof metaDescription === "string" &&
    correctKnownStallCopy(metaDescription).trim();
  if (custom) return clip(custom);

  const bio =
    typeof about === "string" &&
    correctKnownStallCopy(about)
      // A prompt followed only by links (e.g. “Order here:”) adds no context.
      .replace(/^[^\r\n]*:[ \t]*\r?\n(?=[ \t]*(?:https?:\/\/|www\.))/gim, " ")
      .replace(/(?:https?:\/\/|www\.)\S+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  if (bio) return clip(bio);

  const name = typeof shopName === "string" && shopName.trim();
  const titles = (productTitles ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3);

  if (name && titles.length > 0) {
    const list = titles.join(", ");
    const suffix =
      (productTitles?.length ?? 0) > titles.length ? ", and more" : "";
    return clip(`Shop ${list}${suffix} direct from ${name} on Self-sown.`);
  }
  if (name && subPage) {
    return clip(
      `Browse ${subPage} from ${name} on Self-sown. Direct from the producer with zero platform fees.`
    );
  }
  if (name) {
    return clip(
      `Shop farm-fresh products from ${name} on Self-sown. Direct from the producer to your door.`
    );
  }
  return "Shop local food and artisan goods direct from independent producers on Self-sown.";
}

/**
 * Build the `ogMeta` object for a stall page from resolved branding. Each
 * caller supplies the page-specific `url` and `title` (titles differ between
 * the stall landing page and its sub-pages), and a keyword seed slug.
 */
export function buildStallOgMeta(params: {
  branding: ResolvedStallBranding;
  title: string;
  url: string;
  keywordSeed: string;
  productTitles?: string[];
  subPage?: string;
}): OgMetaProps {
  const { branding, title, url, keywordSeed, productTitles, subPage } = params;
  const { shopName, about, image, favicon, seo } = branding;

  const description = buildStallMetaDescription({
    metaDescription: seo?.metaDescription,
    about,
    shopName,
    productTitles,
    subPage,
  });

  return {
    title,
    description,
    image,
    ...(favicon ? { favicon } : {}),
    url,
    keywords:
      seo?.keywords ||
      `${shopName}, farm fresh, local food, artisan goods, local farm, ${keywordSeed}`,
    locale: seo?.locale || "en_US",
    ...(seo?.locationRegion ? { locationRegion: seo.locationRegion } : {}),
    ...(seo?.locationCity ? { locationCity: seo.locationCity } : {}),
    siteName: shopName,
    type: "business.business",
  };
}
