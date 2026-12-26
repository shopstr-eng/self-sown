export interface StorefrontColorScheme {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  text: string;
}

export interface StorefrontNavColors {
  background: string;
  text: string;
  accent: string;
}

export type StorefrontNavLogoPosition = "left" | "center" | "above" | "below";
export type StorefrontNavLinkAlignment = "left" | "center" | "right";
export type StorefrontNavLinkSpacing = "compact" | "normal" | "spacious";
export type StorefrontNavUtilityPosition = "top" | "bottom";

// Controls the layout of the storefront's top navigation bar. All fields are
// optional; an absent field falls back to the historical default render
// (logo left, links right, single row) so existing published events stay
// byte-stable. logoPosition "above"/"below" stack the logo on its own row
// above/below the nav links; utilityPosition then selects which row the
// (always right-justified) cart + profile/sign-in cluster sits on.
export interface StorefrontNavLayout {
  logoPosition?: StorefrontNavLogoPosition;
  linkAlignment?: StorefrontNavLinkAlignment;
  linkSpacing?: StorefrontNavLinkSpacing;
  utilityPosition?: StorefrontNavUtilityPosition;
  // Style/behavior flags, only ever persisted as true. transparent: the nav
  // bleeds into a leading hero/banner at the top of the landing page and
  // solidifies on scroll. hideOnScroll: the nav slides away scrolling down
  // and returns scrolling up. Absent = historical solid, always-visible nav.
  transparent?: boolean;
  hideOnScroll?: boolean;
}

export interface StorefrontFooterColors {
  background: string;
  text: string;
  accent: string;
}

export interface StorefrontSocialLink {
  platform:
    | "instagram"
    | "x"
    | "facebook"
    | "youtube"
    | "tiktok"
    | "telegram"
    | "website"
    | "email"
    | "other";
  url: string;
  label?: string;
}

export interface StorefrontNavLink {
  label: string;
  href: string;
  isPage?: boolean;
}

export interface StorefrontPolicy {
  enabled: boolean;
  content: string;
}

export interface StorefrontPolicies {
  returnPolicy?: StorefrontPolicy;
  termsOfService?: StorefrontPolicy;
  privacyPolicy?: StorefrontPolicy;
  cancellationPolicy?: StorefrontPolicy;
}

export type StorefrontFooterAlignment = "left" | "center" | "right";
export type StorefrontFooterColumnLayout = "spread" | "stacked";

// Layout controls for the storefront footer, mirroring StorefrontNavLayout for
// the top nav. All fields optional; an absent field falls back to the historical
// render (spread row, centered on mobile) so existing published events stay
// byte-stable. columnLayout "stacked" centers every block in a single column.
export interface StorefrontFooterLayout {
  alignment?: StorefrontFooterAlignment;
  linkSpacing?: StorefrontNavLinkSpacing;
  columnLayout?: StorefrontFooterColumnLayout;
}

// Optional email/newsletter capture rendered in the footer. Submissions POST to
// the same /api/storefront/subscribe endpoint the contact-form subscription mode
// uses (adds the visitor to the seller's list + enrolls the welcome series).
export interface StorefrontFooterNewsletter {
  enabled?: boolean;
  headline?: string;
  subtext?: string;
  buttonText?: string;
  placeholder?: string;
  successMessage?: string;
  collectPhone?: boolean;
}

export interface StorefrontFooter {
  text?: string;
  socialLinks?: StorefrontSocialLink[];
  navLinks?: StorefrontNavLink[];
  showPoweredBy?: boolean;
  // Opt-in: show the seller's Nostr address (NIP-05, `<name>@<domain>`) in the
  // footer so buyers can verify or zap them. The footer resolves the address
  // client-side from this host's own /.well-known/nostr.json — the exact file
  // Nostr clients verify against — so it only ever renders on a verified
  // custom domain / self-host instance where that file names this seller.
  showNip05?: boolean;
  policies?: StorefrontPolicies;
  newsletter?: StorefrontFooterNewsletter;
  layout?: StorefrontFooterLayout;
}

export interface StorefrontTestimonial {
  quote: string;
  author: string;
  image?: string;
  rating?: number;
}

export interface StorefrontFaqItem {
  question: string;
  answer: string;
}

export interface StorefrontIngredientItem {
  name: string;
  description?: string;
  image?: string;
  emoji?: string;
}

export interface StorefrontComparisonColumn {
  heading: string;
  values: string[];
}

export interface StorefrontTimelineItem {
  year?: string;
  heading: string;
  body: string;
  image?: string;
}

export type StorefrontSectionType =
  | "hero"
  | "about"
  | "story"
  | "products"
  | "testimonials"
  | "faq"
  | "ingredients"
  | "comparison"
  | "text"
  | "image"
  | "banner_carousel"
  | "announcement"
  | "claims"
  | "editorial"
  | "collections"
  | "marquee"
  | "contact"
  | "contact_form"
  | "reviews"
  | "blog"
  | "social_posts"
  | "product_description"
  | "product_specifications"
  | "product_shipping_returns"
  | "product_gallery"
  | "related_products";

export type StorefrontSocialPostPlatform =
  | "instagram"
  | "x"
  | "facebook"
  | "youtube"
  | "tiktok"
  | "telegram"
  | "website"
  | "other";

export interface StorefrontSocialPost {
  platform: StorefrontSocialPostPlatform;
  url: string;
  caption?: string;
  image?: string;
  author?: string;
}

export interface StorefrontSpecificationItem {
  label: string;
  value: string;
}

// A single slide in a banner_carousel section. Each slide has its own image and
// optional text overlay (heading/subheading/CTA). Overlay styling (opacity,
// colors, outline) and full-bleed vs contained are section-level and shared
// across all slides, mirroring the hero section's text-over-image treatment.
export interface StorefrontBannerSlide {
  image: string;
  heading?: string;
  subheading?: string;
  ctaText?: string;
  ctaLink?: string;
}

// A call-to-action button carried by a section. Buttons render as one group
// placed via the "buttons" token in elementOrder. Hrefs are sanitized at
// render time (http(s)/relative/# only) since storefront events are
// permissionless.
export interface StorefrontSectionButton {
  label: string;
  href?: string;
  variant?: "primary" | "secondary" | "outline";
  size?: "sm" | "md" | "lg";
  align?: "left" | "center" | "right";
}

// Element tokens for element-level layout inside a section. "content" is the
// section's type-specific block (FAQ items, testimonials, timeline, product
// grid, gallery, ...).
export type StorefrontSectionElement =
  | "heading"
  | "subheading"
  | "body"
  | "image"
  | "buttons"
  | "content";

// Which elements each section type supports for arranging, in the section's
// historical default render order. Types not listed (marquee, banner_carousel)
// are structural and don't support element-level arranging. Shared by the
// Arrange editor UI and the renderers so they can't drift.
export const STOREFRONT_SECTION_ELEMENTS: Partial<
  Record<StorefrontSectionType, StorefrontSectionElement[]>
> = {
  hero: ["heading", "subheading", "buttons"],
  about: ["heading", "body", "image", "buttons"],
  story: ["heading", "body", "content", "buttons"],
  products: ["heading", "subheading", "content", "buttons"],
  testimonials: ["heading", "content", "buttons"],
  faq: ["heading", "content", "buttons"],
  ingredients: ["heading", "body", "content", "buttons"],
  comparison: ["heading", "content", "buttons"],
  text: ["heading", "body", "buttons"],
  image: ["image", "buttons"],
  contact: ["heading", "body", "content", "buttons"],
  contact_form: ["heading", "body", "content", "buttons"],
  reviews: ["heading", "content", "buttons"],
  blog: ["heading", "subheading", "body", "content", "buttons"],
  social_posts: ["heading", "subheading", "content", "buttons"],
  product_description: ["heading", "content", "buttons"],
  product_specifications: ["heading", "content", "buttons"],
  product_shipping_returns: ["heading", "content", "buttons"],
  product_gallery: ["heading", "content", "buttons"],
  related_products: ["heading", "content", "buttons"],
};

// Effective element order for a section: the seller's (sanitized) elementOrder
// intersected with the type's supported elements, with any missing supported
// elements appended in default order. Safe for partial/legacy configs.
export function resolveSectionElements(section: {
  type: StorefrontSectionType;
  elementOrder?: StorefrontSectionElement[];
}): StorefrontSectionElement[] {
  const available = STOREFRONT_SECTION_ELEMENTS[section.type];
  if (!available) return [];
  // Dedup here too: per-product pageConfig reaches renderers without the
  // domain sanitizer, so raw input can carry duplicate tokens.
  const ordered: StorefrontSectionElement[] = [];
  for (const el of section.elementOrder || []) {
    if (available.includes(el) && !ordered.includes(el)) ordered.push(el);
  }
  for (const el of available) {
    if (!ordered.includes(el)) ordered.push(el);
  }
  return ordered;
}

export const SECTION_DESIGN_OPTIONS = {
  deviceVisibility: ["mobile", "desktop"],
  sectionFrame: ["outline", "rounded", "elevated"],
  sectionSpacing: ["tight", "relaxed", "airy"],
  heroAlign: ["left", "center", "right"],
  heroHeight: ["compact", "tall", "screen"],
  gridDensity: ["roomy", "compact"],
  productSort: ["newest", "oldest", "alphabetical"],
} as const;
type DesignOption<K extends keyof typeof SECTION_DESIGN_OPTIONS> =
  (typeof SECTION_DESIGN_OPTIONS)[K][number];
const sharedDesignFields = [
  "deviceVisibility",
  "sectionFrame",
  "sectionSpacing",
] as const;

export interface StorefrontSection {
  deviceVisibility?: DesignOption<"deviceVisibility">;
  sectionFrame?: DesignOption<"sectionFrame">;
  sectionSpacing?: DesignOption<"sectionSpacing">;
  heroAlign?: DesignOption<"heroAlign">;
  heroHeight?: DesignOption<"heroHeight">;
  gridDensity?: DesignOption<"gridDensity">;
  productSort?: DesignOption<"productSort">;
  productCategory?: string;
  id: string;
  type: StorefrontSectionType;
  enabled?: boolean;
  heading?: string;
  subheading?: string;
  body?: string;
  image?: string;
  imagePosition?: "left" | "right";
  fullWidth?: boolean;
  ctaText?: string;
  ctaLink?: string;
  overlayOpacity?: number;
  headingColor?: string;
  subheadingColor?: string;
  textOutlineColor?: string;
  items?: StorefrontFaqItem[];
  testimonials?: StorefrontTestimonial[];
  ingredientItems?: StorefrontIngredientItem[];
  comparisonFeatures?: string[];
  comparisonColumns?: StorefrontComparisonColumn[];
  timelineItems?: StorefrontTimelineItem[];
  productLayout?: "grid" | "list" | "featured";
  productLimit?: number;
  productIds?: string[];
  heroProductId?: string;
  email?: string;
  phone?: string;
  address?: string;
  successMessage?: string;
  // Contact-form section behavior. "contact" (default/undefined) emails the
  // seller; "subscription" adds the visitor to the seller's email list and
  // enrolls them in the active welcome series instead. The show* flags toggle
  // individual optional inputs — Email is always shown and required, so it has
  // no flag. Undefined defaults to shown, preserving the legacy contact form.
  contactFormMode?: "contact" | "subscription";
  showNameField?: boolean;
  showPhoneField?: boolean;
  showMessageField?: boolean;
  caption?: string;
  reviewOrder?: string[];
  specifications?: StorefrontSpecificationItem[];
  shippingInfo?: string;
  returnsInfo?: string;
  galleryImages?: string[];
  useProductImages?: boolean;
  excludeCurrentProduct?: boolean;
  mergeAutoSpecs?: boolean;
  socialPosts?: StorefrontSocialPost[];
  socialPostsLayout?: "grid" | "carousel";
  socialPostsAutoplay?: boolean;
  socialPostsSpeed?: number;
  // Blog section: layout + curated/reorderable post references (by `d` tag).
  blogLayout?: "featured" | "grid" | "list";
  blogPostIds?: string[];
  blogPostLimit?: number;
  // How the blog section chooses which posts to show. "latest" (default/
  // undefined) shows newest posts first — blogPostIds may still reorder them and
  // the rest are appended — cut off at blogPostLimit. "selected" shows ONLY the
  // posts listed in blogPostIds, in that order, cut off at blogPostLimit.
  blogPostMode?: "latest" | "selected";
  // Banner carousel section: a set of rotating slides, each with its own image
  // and optional text overlay. Reuses fullWidth (full-bleed vs contained) and
  // overlayOpacity/headingColor/subheadingColor/textOutlineColor for the
  // text-over-image styling shared with the hero section.
  bannerSlides?: StorefrontBannerSlide[];
  bannerAutoplay?: boolean;
  bannerInterval?: number;
  // Marquee section: a full-width strip that continuously scrolls text and/or a
  // logo. `marqueeText` (legacy `heading`) holds the banner text (falls back to the shop/brand name
  // when empty); the shared `image` field holds an optional logo rendered inline
  // with the text; `marqueeTextColor` (legacy `headingColor`) is the text color and `marqueeBackgroundColor`
  // the strip background (both default to the storefront theme). marqueeSpeed is
  // seconds per full scroll loop; marqueeDirection is the scroll direction
  // ("left" = default, content scrolls toward the left).
  marqueeText?: string;
  marqueeTextColor?: string;
  dismissible?: boolean;
  claims?: { icon: string; label: string }[];
  tiles?: { category: string; image: string }[];
  tileRatio?: "1:1" | "4:5" | "16:9";
  marqueeBackgroundColor?: string;
  marqueeSpeed?: number;
  marqueeDirection?: "left" | "right";
  // Per-section layout/styling knobs (all optional; absent = the section's
  // historical default rendering, so legacy configs are unchanged).
  // backgroundColor/textColor paint the section as a full-width color band —
  // used both by sellers (alternating band designs) and by the website importer
  // to mirror a source page's section background colors.
  backgroundColor?: string;
  textColor?: string;
  // Text alignment for heading/body copy in text-like sections.
  textAlign?: "left" | "center" | "right";
  // Content width: "narrow" (max-w-4xl), "normal" (max-w-6xl), "full"
  // (edge-to-edge). Wins over the legacy boolean fullWidth when present.
  contentWidth?: "narrow" | "normal" | "full";
  // Image/banner height for image + banner_carousel sections. "auto" sizes to
  // the image's intrinsic aspect ratio; short/medium/tall map to fixed banner
  // heights (banner_carousel's historical default is "medium"-like 320/460px).
  imageHeight?: "auto" | "short" | "medium" | "tall";
  // How images fill their frame when a fixed height applies.
  imageFit?: "cover" | "contain";
  // Element-level layout (drag-and-drop layout builder). All optional; absent
  // = the section's historical default layout so legacy configs are unchanged.
  // elementOrder lists element tokens in render order; unknown/unsupported
  // tokens are dropped and missing ones appended (resolveSectionElements).
  elementOrder?: StorefrontSectionElement[];
  // Where the section image sits relative to the other elements. Wins over
  // the legacy about-only imagePosition when present. "background" renders the
  // image behind the section content with an overlay for legibility.
  imagePlacement?: "left" | "right" | "top" | "bottom" | "background";
  // Text size steps; undefined = each section's historical classes.
  headingSize?: "sm" | "md" | "lg" | "xl";
  bodySize?: "sm" | "md" | "lg" | "xl";
  // Image width as a percentage of the content area (allowlisted steps).
  imageWidth?: 25 | 33 | 50 | 66 | 75 | 100;
  // Call-to-action buttons rendered as one group at the "buttons" slot.
  buttons?: StorefrontSectionButton[];
}

// ---------------------------------------------------------------------------
// Per-type editable-field contract for the storefront section editors.
//
// Both editors are hand-written per type: the web editor
// (components/settings/storefront/section-editor.tsx) is JSX, and the mobile
// editor (apps/mobile/lib/section-field-specs.ts) is spec-driven. Nothing in
// the StorefrontSection interface ties a field to the editors, so a new field
// silently can't be edited anywhere. The lists below are the shared source of
// truth for which fields each section type's editor must expose:
// - Adding a field to StorefrontSection is a COMPILE error here until it is
//   listed for at least one section type.
// - __tests__/mobile/section-field-specs-parity.test.ts fails at runtime until
//   the mobile spec covers every listed key for that type AND the web editor
//   source touches every listed key.
// The lists mirror the web editor's per-type coverage (including its
// LayoutStyleControls conditionals), and the parity test requires the mobile
// spec to match each type's list EXACTLY — neither editor may expose a field
// the other doesn't. A style field is only listed where the storefront
// renderer honors it for that type (e.g. textAlign is read by the text/about
// renderers only, so it stays off every other type's list).
// `id`/`type` are identity and `enabled` is editor chrome (both apps render a
// visibility toggle outside the field editors), so the three are excluded.
export type StorefrontSectionEditableKey = Exclude<
  keyof StorefrontSection,
  "id" | "type" | "enabled"
>;

const sectionEditableFields = {
  hero: [
    "heroAlign",
    "heroHeight",
    ...sharedDesignFields,
    "heading",
    "subheading",
    "image",
    "ctaText",
    "ctaLink",
    "overlayOpacity",
    "headingColor",
    "subheadingColor",
    "textOutlineColor",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  about: [
    ...sharedDesignFields,
    "heading",
    "body",
    "image",
    "imagePosition",
    "backgroundColor",
    "textColor",
    "textAlign",
    "imageHeight",
    "imageFit",
    "elementOrder",
    "imagePlacement",
    "imageWidth",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  story: [
    ...sharedDesignFields,
    "heading",
    "body",
    "timelineItems",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  products: [
    "gridDensity",
    "productSort",
    "productCategory",
    ...sharedDesignFields,
    "heading",
    "subheading",
    "productLayout",
    "productLimit",
    "heroProductId",
    "productIds",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  testimonials: [
    ...sharedDesignFields,
    "heading",
    "testimonials",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  faq: [
    ...sharedDesignFields,
    "heading",
    "items",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  ingredients: [
    ...sharedDesignFields,
    "heading",
    "body",
    "ingredientItems",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  comparison: [
    ...sharedDesignFields,
    "heading",
    "comparisonFeatures",
    "comparisonColumns",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  text: [
    ...sharedDesignFields,
    "heading",
    "body",
    "backgroundColor",
    "textColor",
    "textAlign",
    "contentWidth",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  // The web editor renders its (generic) Heading input for image sections too,
  // but `heading` is not a renderable element for this type, so editors are
  // not required to expose it.
  image: [
    ...sharedDesignFields,
    "image",
    "caption",
    "fullWidth",
    "backgroundColor",
    "textColor",
    "contentWidth",
    "imageHeight",
    "imageFit",
    "elementOrder",
    "imagePlacement",
    "imageWidth",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  banner_carousel: [
    ...sharedDesignFields,
    "bannerSlides",
    "bannerAutoplay",
    "bannerInterval",
    "fullWidth",
    "overlayOpacity",
    "headingColor",
    "subheadingColor",
    "textOutlineColor",
    "backgroundColor",
    "textColor",
    "contentWidth",
    "imageHeight",
    "imageFit",
  ],
  announcement: [
    ...sharedDesignFields,
    "heading",
    "backgroundColor",
    "textColor",
    "dismissible",
  ],
  claims: [
    ...sharedDesignFields,
    "heading",
    "backgroundColor",
    "textColor",
    "claims",
  ],
  editorial: [
    ...sharedDesignFields,
    "heading",
    "subheading",
    "body",
    "image",
    "imagePosition",
    "ctaText",
    "ctaLink",
    "backgroundColor",
    "textColor",
  ],
  collections: [
    ...sharedDesignFields,
    "heading",
    "tiles",
    "tileRatio",
    "backgroundColor",
    "textColor",
  ],
  marquee: [
    "marqueeText",
    "marqueeTextColor",
    ...sharedDesignFields,
    "heading",
    "image",
    "headingColor",
    "marqueeBackgroundColor",
    "marqueeSpeed",
    "marqueeDirection",
    "backgroundColor",
    "textColor",
  ],
  contact: [
    ...sharedDesignFields,
    "heading",
    "body",
    "email",
    "phone",
    "address",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  contact_form: [
    ...sharedDesignFields,
    "heading",
    "body",
    "ctaText",
    "successMessage",
    "contactFormMode",
    "showNameField",
    "showPhoneField",
    "showMessageField",
    "headingColor",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  reviews: [
    ...sharedDesignFields,
    "heading",
    "reviewOrder",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  blog: [
    ...sharedDesignFields,
    "heading",
    "subheading",
    "body",
    "blogLayout",
    "blogPostMode",
    "blogPostIds",
    "blogPostLimit",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  social_posts: [
    ...sharedDesignFields,
    "heading",
    // The social-posts renderer renders a subheading (and the element list
    // supports arranging it), so both editors expose it.
    "subheading",
    "socialPosts",
    "socialPostsLayout",
    "socialPostsAutoplay",
    "socialPostsSpeed",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  product_description: [
    ...sharedDesignFields,
    "heading",
    "body",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  product_specifications: [
    ...sharedDesignFields,
    "heading",
    "specifications",
    "mergeAutoSpecs",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  product_shipping_returns: [
    ...sharedDesignFields,
    "heading",
    "shippingInfo",
    "returnsInfo",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  product_gallery: [
    ...sharedDesignFields,
    "heading",
    "useProductImages",
    "galleryImages",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
  related_products: [
    ...sharedDesignFields,
    "heading",
    "productLayout",
    "productLimit",
    "excludeCurrentProduct",
    "backgroundColor",
    "textColor",
    "elementOrder",
    "headingSize",
    "bodySize",
    "buttons",
  ],
} as const satisfies Record<
  StorefrontSectionType,
  readonly StorefrontSectionEditableKey[]
>;

// Same trick as ExhaustiveFieldList below, mapped over section types: the
// union of every type's list must cover every editable StorefrontSection key,
// or this type resolves to `never` and the export stops compiling.
type SectionFieldListsCoverAllKeys<
  M extends Record<
    StorefrontSectionType,
    readonly StorefrontSectionEditableKey[]
  >,
> =
  Exclude<
    StorefrontSectionEditableKey,
    M[StorefrontSectionType][number]
  > extends never
    ? M
    : never;

export const STOREFRONT_SECTION_EDITABLE_FIELDS: SectionFieldListsCoverAllKeys<
  typeof sectionEditableFields
> = sectionEditableFields;

export interface StorefrontProductPageConfig {
  sections?: StorefrontSection[];
  themeOverrides?: Partial<StorefrontColorScheme>;
  ogImage?: string;
  metaTitle?: string;
  metaDescription?: string;
}

export interface StorefrontPage {
  id: string;
  title: string;
  slug: string;
  sections: StorefrontSection[];
}

export interface StorefrontBlogPage {
  sections: StorefrontSection[];
}

export interface PopupFlowStep {
  id: string;
  question: string;
  answers: PopupFlowAnswer[];
}

export interface PopupFlowAnswer {
  id: string;
  label: string;
  nextStepId?: string;
}

export interface PopupStyle {
  backgroundColor?: string;
  textColor?: string;
  accentColor?: string;
  buttonColor?: string;
  buttonTextColor?: string;
  backgroundImage?: string;
  overlayOpacity?: number;
  useCustomFonts?: boolean;
}

export interface StorefrontEmailPopup {
  enabled: boolean;
  // How the popup is presented to visitors. "modal" (default) shows a centered
  // card over a dimmed page; "fullscreen" covers the whole viewport with the
  // content (and optional background image) filling the screen.
  displayMode?: "modal" | "fullscreen";
  discountPercentage: number;
  // Optional shipping discount layered on top of the product percentage.
  // 'none' (or omitted) preserves the legacy product-only welcome code.
  // 'free' waives shipping; 'percent' is `shippingDiscountValue` % off
  // shipping; 'fixed' is `shippingDiscountValue` units off shipping
  // (denominated in the buyer's cart display currency at checkout).
  shippingDiscountType?: "none" | "free" | "percent" | "fixed";
  shippingDiscountValue?: number;
  headline?: string;
  subtext?: string;
  collectPhone?: boolean;
  requirePhone?: boolean;
  buttonText?: string;
  successMessage?: string;
  style?: PopupStyle;
  flowSteps?: PopupFlowStep[];
}

// Runtime field lists for the email popup config, compiler-checked against
// the interfaces above. The MCP set_email_popup tool schema is verified
// against these in a drift-guard test
// (__tests__/pages/api/mcp/email-popup-schema-parity.test.ts): adding a field
// to StorefrontEmailPopup/PopupStyle/PopupFlowStep/PopupFlowAnswer without
// updating the list is a compile error here, and a list entry missing from
// the MCP zod schema fails the test — so agent saves can never silently drop
// a popup field.
type ExhaustiveFieldList<T, L extends readonly (keyof T)[]> =
  Exclude<keyof T, L[number]> extends never ? L : never;

const emailPopupFields = [
  "enabled",
  "displayMode",
  "discountPercentage",
  "shippingDiscountType",
  "shippingDiscountValue",
  "headline",
  "subtext",
  "collectPhone",
  "requirePhone",
  "buttonText",
  "successMessage",
  "style",
  "flowSteps",
] as const;
export const STOREFRONT_EMAIL_POPUP_FIELDS: ExhaustiveFieldList<
  StorefrontEmailPopup,
  typeof emailPopupFields
> = emailPopupFields;

const popupStyleFields = [
  "backgroundColor",
  "textColor",
  "accentColor",
  "buttonColor",
  "buttonTextColor",
  "backgroundImage",
  "overlayOpacity",
  "useCustomFonts",
] as const;
export const POPUP_STYLE_FIELDS: ExhaustiveFieldList<
  PopupStyle,
  typeof popupStyleFields
> = popupStyleFields;

const popupFlowStepFields = ["id", "question", "answers"] as const;
export const POPUP_FLOW_STEP_FIELDS: ExhaustiveFieldList<
  PopupFlowStep,
  typeof popupFlowStepFields
> = popupFlowStepFields;

const popupFlowAnswerFields = ["id", "label", "nextStepId"] as const;
export const POPUP_FLOW_ANSWER_FIELDS: ExhaustiveFieldList<
  PopupFlowAnswer,
  typeof popupFlowAnswerFields
> = popupFlowAnswerFields;

// Runtime field lists for the nested record items carried by sections
// (buttons, FAQ entries, testimonials, ...), compiler-checked against the
// interfaces above with the same ExhaustiveFieldList trick: adding a field to
// one of the item interfaces is a compile error until it's listed here.
// __tests__/mobile/section-field-specs-parity.test.ts then fails until BOTH
// the mobile `records` specs (apps/mobile/lib/section-field-specs.ts) and the
// web item editors (components/settings/storefront/section-editor.tsx) handle
// the new field — the nested editors have no other drift guard.
const sectionButtonFields = [
  "label",
  "href",
  "variant",
  "size",
  "align",
] as const;
export const STOREFRONT_SECTION_BUTTON_FIELDS: ExhaustiveFieldList<
  StorefrontSectionButton,
  typeof sectionButtonFields
> = sectionButtonFields;

const testimonialFields = ["quote", "author", "image", "rating"] as const;
export const STOREFRONT_TESTIMONIAL_FIELDS: ExhaustiveFieldList<
  StorefrontTestimonial,
  typeof testimonialFields
> = testimonialFields;

const faqItemFields = ["question", "answer"] as const;
export const STOREFRONT_FAQ_ITEM_FIELDS: ExhaustiveFieldList<
  StorefrontFaqItem,
  typeof faqItemFields
> = faqItemFields;

const ingredientItemFields = ["name", "description", "image", "emoji"] as const;
export const STOREFRONT_INGREDIENT_ITEM_FIELDS: ExhaustiveFieldList<
  StorefrontIngredientItem,
  typeof ingredientItemFields
> = ingredientItemFields;

const timelineItemFields = ["year", "heading", "body", "image"] as const;
export const STOREFRONT_TIMELINE_ITEM_FIELDS: ExhaustiveFieldList<
  StorefrontTimelineItem,
  typeof timelineItemFields
> = timelineItemFields;

const comparisonColumnFields = ["heading", "values"] as const;
export const STOREFRONT_COMPARISON_COLUMN_FIELDS: ExhaustiveFieldList<
  StorefrontComparisonColumn,
  typeof comparisonColumnFields
> = comparisonColumnFields;

const bannerSlideFields = [
  "image",
  "heading",
  "subheading",
  "ctaText",
  "ctaLink",
] as const;
export const STOREFRONT_BANNER_SLIDE_FIELDS: ExhaustiveFieldList<
  StorefrontBannerSlide,
  typeof bannerSlideFields
> = bannerSlideFields;

const socialPostFields = [
  "platform",
  "url",
  "caption",
  "image",
  "author",
] as const;
export const STOREFRONT_SOCIAL_POST_FIELDS: ExhaustiveFieldList<
  StorefrontSocialPost,
  typeof socialPostFields
> = socialPostFields;

const specificationItemFields = ["label", "value"] as const;
export const STOREFRONT_SPECIFICATION_ITEM_FIELDS: ExhaustiveFieldList<
  StorefrontSpecificationItem,
  typeof specificationItemFields
> = specificationItemFields;

// Keyed by the StorefrontSection key that carries the records (the `key` of
// each mobile `records` spec entry), so the parity test can look up which
// item contract a records editor must cover.
export const STOREFRONT_SECTION_ITEM_FIELDS: Record<string, readonly string[]> =
  {
    claims: ["icon", "label"],
    tiles: ["category", "image"],
    buttons: STOREFRONT_SECTION_BUTTON_FIELDS,
    testimonials: STOREFRONT_TESTIMONIAL_FIELDS,
    items: STOREFRONT_FAQ_ITEM_FIELDS,
    ingredientItems: STOREFRONT_INGREDIENT_ITEM_FIELDS,
    timelineItems: STOREFRONT_TIMELINE_ITEM_FIELDS,
    comparisonColumns: STOREFRONT_COMPARISON_COLUMN_FIELDS,
    bannerSlides: STOREFRONT_BANNER_SLIDE_FIELDS,
    socialPosts: STOREFRONT_SOCIAL_POST_FIELDS,
    specifications: STOREFRONT_SPECIFICATION_ITEM_FIELDS,
  };

export interface StorefrontSeoMeta {
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: string;
  keywords?: string;
  locale?: string;
  locationRegion?: string;
  locationCity?: string;
  autoGenerate?: boolean;
}

// The checkout payment-method buttons are grouped into three seller-orderable
// categories: "bitcoin" (Lightning / Cashu / NWC), "card" (Stripe / Square),
// and "fiat" (cash / payment app).
export type StorefrontPaymentMethodGroup = "bitcoin" | "card" | "fiat";

// Card leads the DEFAULT order: it only renders when the seller has card
// payments connected, so crypto-only stalls still show bitcoin first — but
// card-enabled stalls greet first-time buyers with the familiar option.
// Sellers can still reorder explicitly via paymentMethodOrder.
export const DEFAULT_PAYMENT_METHOD_ORDER: StorefrontPaymentMethodGroup[] = [
  "card",
  "bitcoin",
  "fiat",
];

// Returns a complete, de-duplicated ordering of the payment-method groups.
// Unknown or duplicate entries are dropped, and any group the seller omitted is
// appended in the default order — so partial configs (and any groups added in
// the future) still render. Passing undefined yields the default order.
export function orderedPaymentMethodGroups(
  order?: StorefrontPaymentMethodGroup[]
): StorefrontPaymentMethodGroup[] {
  if (!order || order.length === 0) return [...DEFAULT_PAYMENT_METHOD_ORDER];
  const seen = new Set<StorefrontPaymentMethodGroup>();
  const result: StorefrontPaymentMethodGroup[] = [];
  for (const group of order) {
    if (DEFAULT_PAYMENT_METHOD_ORDER.includes(group) && !seen.has(group)) {
      seen.add(group);
      result.push(group);
    }
  }
  for (const group of DEFAULT_PAYMENT_METHOD_ORDER) {
    if (!seen.has(group)) result.push(group);
  }
  return result;
}

export interface StorefrontAssistantVisibility {
  // Show the AI chat assistant to buyers and guests browsing this storefront.
  // Absent/false = hidden (default; the buyer-facing assistant is opt-in).
  buyers?: boolean;
  // Show the AI chat assistant to the seller while they browse their own
  // storefront. Absent = shown (default); false hides it there — it stays
  // available on the main app regardless.
  seller?: boolean;
}

export interface StorefrontConfig {
  colorScheme?: StorefrontColorScheme;
  productLayout?: "grid" | "list" | "featured";
  landingPageStyle?: "classic" | "hero" | "minimal";
  // When set to "product", the stall/custom-domain root serves a single
  // product's page (CheckoutCard + ProductPageRenderer) instead of the normal
  // landing page. `landingProductDTag` references the product by its replaceable
  // 'd' tag (stable across edits, unlike slugs/event ids).
  landingPageMode?: "default" | "product";
  landingProductDTag?: string;
  shopSlug?: string;
  customDomain?: string;
  fontHeading?: string;
  fontBody?: string;
  customFontHeadingUrl?: string;
  customFontHeadingName?: string;
  customFontBodyUrl?: string;
  customFontBodyName?: string;
  designTokens?: import("./design-tokens").DesignTokens;
  neoShadows?: boolean;
  sections?: StorefrontSection[];
  pages?: StorefrontPage[];
  footer?: StorefrontFooter;
  navLinks?: StorefrontNavLink[];
  // Hide the built-in "Shop"/"Stall" link that is otherwise auto-injected into
  // the storefront navigation. Undefined/false = shown (default, backward-compat).
  hideShopLink?: boolean;
  showCommunityPage?: boolean;
  showWalletPage?: boolean;
  // When true, the storefront exposes a "Blog" page: a nav link to /blog plus
  // the /blog route. The /blog index renders blogPage.sections (defaulting to a
  // single blog section) like a custom page; /blog/<slug> renders the article.
  showBlogPage?: boolean;
  blogPage?: StorefrontBlogPage;
  emailPopup?: StorefrontEmailPopup;
  assistantVisibility?: StorefrontAssistantVisibility;
  navColors?: StorefrontNavColors;
  navLayout?: StorefrontNavLayout;
  footerColors?: StorefrontFooterColors;
  seoMeta?: StorefrontSeoMeta;
  productPageDefaults?: StorefrontSection[];
  // Seller-chosen order of the checkout payment-method buttons, by category:
  // "bitcoin" (Lightning/Cashu/NWC), "card" (Stripe/Square), "fiat" (cash /
  // payment app). Categories omitted here are appended in the default order
  // (bitcoin, card, fiat). Undefined = default order.
  paymentMethodOrder?: StorefrontPaymentMethodGroup[];
  // When false, the storefront hides every Bitcoin checkout button (Lightning,
  // Cashu, NWC). This is only honored at checkout when the seller actually has a
  // card or fiat method available (fail-safe: a buyer is never left with no way
  // to pay). Undefined/true = Bitcoin accepted (default, backward-compat).
  acceptBitcoin?: boolean;
  // When true, buyers paying with Cashu may opt into escrow (funds locked to
  // the seller with a buyer refund path after the lock expires). Opt-IN —
  // undefined/false = escrow not offered (default, backward-compat). Checkout
  // also requires the deployment's NEXT_PUBLIC_CASHU_ESCROW_ENABLED flag.
  acceptsEscrow?: boolean;
}

// ---------------------------------------------------------------------------
// StorefrontConfig key partition: every key of the config belongs to exactly
// one of the two lists below. The StorefrontConfigKeyPartitionIsExact type is
// a compile error the moment a key is added to the interface without being
// placed in one list (or is placed in both) — the two apps' editors can never
// silently disagree about what the config carries.
//
// DESIGN keys are edited by the visual storefront editors and must stay
// reachable from BOTH apps: the web settings (components/settings/
// shop-profile-form.tsx, product-page-template-form.tsx, and storefront/*)
// and the mobile design screens (apps/mobile/app/(tabs)/storefront/design/*).
// __tests__/mobile/storefront-config-parity.test.ts fails when either app
// drops one.
//
// NON_DESIGN keys are owned by non-design surfaces: shopSlug by the shop
// basics form, customDomain by the DB-backed domain verification flow (the
// event field is legacy — no current writer sets it, but parse preserves it
// so republishing clients carry it), and paymentMethodOrder/acceptBitcoin/
// acceptsEscrow by the web payment settings (mobile never edits payment
// config). They only have to survive the parse/republish round-trip, which
// packages/domain/src/__tests__/storefront-config-roundtrip.test.ts proves
// for every key at once with a Required<StorefrontConfig> fixture.
const storefrontConfigDesignKeys = [
  "colorScheme",
  "productLayout",
  "landingPageStyle",
  "landingPageMode",
  "landingProductDTag",
  "fontHeading",
  "fontBody",
  "customFontHeadingUrl",
  "customFontHeadingName",
  "customFontBodyUrl",
  "customFontBodyName",
  "designTokens",
  "neoShadows",
  "sections",
  "pages",
  "footer",
  "navLinks",
  "hideShopLink",
  "showCommunityPage",
  "showWalletPage",
  "showBlogPage",
  "blogPage",
  "productPageDefaults",
  "emailPopup",
  "assistantVisibility",
  "navColors",
  "navLayout",
  "footerColors",
  "seoMeta",
] as const satisfies readonly (keyof StorefrontConfig)[];

const storefrontConfigNonDesignKeys = [
  "shopSlug",
  "customDomain",
  "paymentMethodOrder",
  "acceptBitcoin",
  "acceptsEscrow",
] as const satisfies readonly (keyof StorefrontConfig)[];

type AssertTrue<T extends true> = T;
// Fails to compile unless the two lists partition keyof StorefrontConfig
// exactly: no key missing from both, no key in both. Exported so the
// noUnusedLocals check keeps the declaration (and its constraint) live.
export type StorefrontConfigKeyPartitionIsExact = AssertTrue<
  Exclude<
    keyof StorefrontConfig,
    | (typeof storefrontConfigDesignKeys)[number]
    | (typeof storefrontConfigNonDesignKeys)[number]
  > extends never
    ? Extract<
        (typeof storefrontConfigDesignKeys)[number],
        (typeof storefrontConfigNonDesignKeys)[number]
      > extends never
      ? true
      : false
    : false
>;

export const STOREFRONT_CONFIG_DESIGN_KEYS: readonly (keyof StorefrontConfig)[] =
  storefrontConfigDesignKeys;
export const STOREFRONT_CONFIG_NON_DESIGN_KEYS: readonly (keyof StorefrontConfig)[] =
  storefrontConfigNonDesignKeys;

/**
 * The stall as a seller without a paid plan gets it. Design, pages, sections and
 * the community page are free. The other stall-wide switches, including hiding
 * "Powered by Self-sown", are paid. Applied when rendering; the saved config is
 * left alone so the switches come back on re-subscribe.
 */
export function applyFreePlanLimits(sf: StorefrontConfig): StorefrontConfig {
  const limited: StorefrontConfig = { ...sf };
  delete limited.neoShadows;
  delete limited.hideShopLink;
  delete limited.showWalletPage;
  delete limited.showBlogPage;
  delete limited.emailPopup;
  delete limited.assistantVisibility;
  if (limited.navLayout) {
    limited.navLayout = { ...limited.navLayout };
    delete limited.navLayout.transparent;
    delete limited.navLayout.hideOnScroll;
  }
  if (limited.footer) {
    limited.footer = { ...limited.footer, showPoweredBy: true };
    delete limited.footer.showNip05;
  }
  return limited;
}
