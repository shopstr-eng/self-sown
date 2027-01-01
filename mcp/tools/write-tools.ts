import {
  brandSectionError,
  TOKEN_CHOICES,
  TOKEN_FLAGS,
  TOKEN_COLORS,
  hexPattern,
  familyPattern,
} from "@self-sown/domain";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getInternalBaseUrl } from "@/utils/deployment-url";
import {
  customDomainCnameTarget,
  vercelCustomDomainsEnabled,
} from "@/utils/custom-domain-config";
import {
  attachDomainOnVercel,
  checkDomainOnVercel,
  detachDomainOnVercel,
} from "@/utils/custom-domain-vercel";
import {
  McpNostrSigner,
  McpRelayManager,
  signAndPublishEvent,
} from "@/utils/mcp/nostr-signing";
import {
  ApiKeyRecord,
  canUseSellerWriteTools,
  getAgentSigner,
} from "@/utils/mcp/auth";
import { EventTemplate } from "nostr-tools";
import {
  buildHandlingTimeTag,
  buildShipsToTags,
  normalizeMarketplaceDiscoveryTag,
} from "@/utils/parsers/product-tag-helpers";
import {
  cacheEvent,
  fetchAllProfilesFromDb,
  fetchCachedEvents,
  fetchCommentsByReviewIds,
  createEmailFlow,
  getEmailFlows,
  getEmailFlow,
  updateEmailFlow,
  deleteEmailFlow,
  createFlowStep,
  getFlowSteps,
  updateFlowStep,
  deleteFlowStep,
  getFlowEnrollments,
  getSubscriptionsBySellerPubkey,
  getStripeConnectAccount,
  getDbPool,
} from "@/utils/db/db-service";
import dns from "dns";
import { promisify } from "util";
import { registerTool } from "./register-tool";
import { createGuardedMintRequest } from "@/utils/x402/guarded-mint-request";
import { sumProofAmounts } from "@/utils/cashu/proof-amount";
import { setStock } from "@/utils/db/inventory-service";
import { derivePaymentPreference } from "@/utils/lightning/direct-lnurl";
import {
  canActorSendShippingUpdate,
  canActorUpdateMcpOrderStatus,
} from "./order-status-auth";
import {
  buildAffiliateClickStatsProof,
  buildAffiliateCodeCreateProof,
  buildAffiliateCodeDeleteProof,
  buildAffiliateCodeUpdateProof,
  buildAffiliateCodesListProof,
  buildAffiliateCreateProof,
  buildAffiliateDeleteProof,
  buildAffiliateMarkPaidProof,
  buildAffiliatePayoutsListProof,
  buildAffiliateReverseReferralProof,
  buildAffiliateUpdateProof,
  buildAffiliatesListProof,
  buildCancelSubscriptionProof,
  buildClearFailedRelayPublishProof,
  buildDiscountCodeCreateProof,
  buildDiscountCodeDeleteProof,
  buildDiscountCodesListProof,
  buildListFailedRelayPublishesProof,
  buildSignedHttpRequestProofTemplate,
  buildUpdateSubscriptionProof,
  SIGNED_EVENT_HEADER,
} from "@/utils/nostr/request-auth";
import {
  buildMcpRequestProofTemplate,
  buildStripeAccountStatusProof,
  buildStripeCreateAccountLinkProof,
  buildStripeCreateAccountProof,
  MCP_SIGNED_EVENT_HEADER,
} from "@/utils/mcp/request-proof";

const resolveCname = promisify(dns.resolveCname);
const resolve4 = promisify(dns.resolve4);
import { getDefaultFlowSteps } from "@/utils/email/flow-email-templates";
import { v4 as uuidv4 } from "uuid";
import { createSellerActionAuthEventTemplate } from "@self-sown/nostr";
import { getSiteUrl, SITE_HOST } from "@/utils/site-url";

function noSignerError() {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error:
            "No signing key configured. Set your nsec via the /api/mcp/set-nsec endpoint or during onboarding to use write tools.",
        }),
      },
    ],
    isError: true,
  };
}

function permissionError() {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error:
            "Insufficient permissions. This action requires a seller API key.",
        }),
      },
    ],
    isError: true,
  };
}

// Percent-type affiliate values follow the documented 0-100 contract; the
// /api/affiliates/codes route does not re-check them, and anything above 100
// produces negative checkout math client-side. The zod raw-shape registration
// can't express this cross-field rule, so enforce it in the callbacks.
function affiliatePercentError(
  label: string,
  type: "percent" | "fixed" | undefined,
  value: number | undefined
): string | null {
  if (type === "percent" && value !== undefined && value > 100) {
    return `${label} must be between 0 and 100 when its type is 'percent'`;
  }
  return null;
}

function successResponse(data: any, startTime: number) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          {
            success: true,
            ...data,
            _meta: {
              responseTimeMs: Date.now() - startTime,
              dataSource: "live",
            },
          },
          null,
          2
        ),
      },
    ],
  };
}

function errorResponse(message: string, details: string, startTime: number) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: message,
          details,
          _meta: {
            responseTimeMs: Date.now() - startTime,
            dataSource: "live",
          },
        }),
      },
    ],
    isError: true,
  };
}

async function getSigner(apiKey: ApiKeyRecord): Promise<McpNostrSigner | null> {
  const result = await getAgentSigner(apiKey);
  if (!result) return null;
  return result.signer as McpNostrSigner;
}

const PAGE_CONFIG_SECTION_TYPES = [
  "hero",
  "about",
  "story",
  "products",
  "testimonials",
  "faq",
  "ingredients",
  "comparison",
  "text",
  "image",
  "contact",
  "contact_form",
  "reviews",
  "banner_carousel",
  "announcement",
  "claims",
  "editorial",
  "collections",
  "marquee",
  "social_posts",
  "blog",
  "product_description",
  "product_specifications",
  "product_shipping_returns",
  "product_gallery",
  "related_products",
] as const;

export const designTokensSchema = z
  .object({
    ...Object.fromEntries(
      Object.entries(TOKEN_CHOICES).map(([key, choices]) => [
        key,
        z.enum(choices).optional(),
      ])
    ),
    ...Object.fromEntries(
      TOKEN_COLORS.map((key) => [key, z.string().regex(hexPattern).optional()])
    ),
    ...Object.fromEntries(
      TOKEN_FLAGS.map((key) => [key, z.boolean().optional()])
    ),
  })
  .strict();
const responsiveSectionFields = {
  marqueeText: z.string().max(500).optional(),
  marqueeTextColor: z.string().regex(hexPattern).optional(),
  dismissible: z.boolean().optional(),
  claims: z
    .array(
      z.object({
        icon: z.string().max(16),
        label: z.string().trim().min(1).max(64),
      })
    )
    .min(3)
    .max(5)
    .optional(),
  tiles: z
    .array(
      z.object({
        category: z.string().trim().min(1).max(120),
        image: z
          .string()
          .url()
          .regex(/^https?:\/\//i),
      })
    )
    .min(2)
    .max(4)
    .optional(),
  tileRatio: z.enum(["1:1", "4:5", "16:9"]).optional(),
  deviceVisibility: z.enum(["mobile", "desktop"]).optional(),
  sectionFrame: z.enum(["outline", "rounded", "elevated"]).optional(),
  sectionSpacing: z.enum(["tight", "relaxed", "airy"]).optional(),
  heroAlign: z.enum(["left", "center", "right"]).optional(),
  heroHeight: z.enum(["compact", "tall", "screen"]).optional(),
  gridDensity: z.enum(["roomy", "compact"]).optional(),
  productSort: z.enum(["newest", "oldest", "alphabetical"]).optional(),
  productCategory: z.string().max(120).optional(),
};
const pageConfigSectionSchema = z
  .object({
    ...responsiveSectionFields,
    id: z.string().describe("Unique section ID"),
    type: z.enum(PAGE_CONFIG_SECTION_TYPES).describe("Section type"),
    enabled: z.boolean().optional(),
    heading: z.string().optional(),
    subheading: z.string().optional(),
    body: z.string().optional(),
    image: z.string().optional(),
    imagePosition: z.enum(["left", "right"]).optional(),
    fullWidth: z.boolean().optional(),
    backgroundColor: z
      .string()
      .optional()
      .describe("Section band background color (hex)"),
    textColor: z.string().optional().describe("Section band text color (hex)"),
    textAlign: z
      .enum(["left", "center", "right"])
      .optional()
      .describe("Text alignment for heading/body copy"),
    contentWidth: z
      .enum(["narrow", "normal", "full"])
      .optional()
      .describe(
        "Section content width: narrow, normal, or full (edge-to-edge); overrides fullWidth when set"
      ),
    imageHeight: z
      .enum(["auto", "short", "medium", "tall"])
      .optional()
      .describe(
        "Image/banner height for image and banner_carousel sections; auto = intrinsic aspect ratio"
      ),
    imageFit: z
      .enum(["cover", "contain"])
      .optional()
      .describe("How images fill a fixed-height frame"),
    elementOrder: z
      .array(
        z.enum(["heading", "subheading", "body", "image", "buttons", "content"])
      )
      .optional()
      .describe(
        "Render order of the section's elements; unsupported tokens for the section type are ignored"
      ),
    imagePlacement: z
      .enum(["left", "right", "top", "bottom", "background"])
      .optional()
      .describe(
        "Where the section image sits relative to the other elements (stacks on mobile)"
      ),
    headingSize: z
      .enum(["sm", "md", "lg", "xl"])
      .optional()
      .describe("Heading size step (unset = section default)"),
    bodySize: z
      .enum(["sm", "md", "lg", "xl"])
      .optional()
      .describe("Body text size step (unset = section default)"),
    imageWidth: z
      .union([
        z.literal(25),
        z.literal(33),
        z.literal(50),
        z.literal(66),
        z.literal(75),
        z.literal(100),
      ])
      .optional()
      .describe("Image width percent on desktop: 25, 33, 50, 66, 75, or 100"),
    buttons: z
      .array(
        z.object({
          label: z.string(),
          href: z.string().optional(),
          variant: z.enum(["primary", "secondary", "outline"]).optional(),
          size: z.enum(["sm", "md", "lg"]).optional(),
          align: z.enum(["left", "center", "right"]).optional(),
        })
      )
      .optional()
      .describe(
        "Call-to-action buttons rendered at the 'buttons' position in the element order"
      ),
    ctaText: z.string().optional(),
    ctaLink: z.string().optional(),
    overlayOpacity: z.number().min(0).max(1).optional(),
    productLayout: z.enum(["grid", "list", "featured"]).optional(),
    productLimit: z.number().int().min(1).max(100).optional(),
    productIds: z.array(z.string()).optional(),
    heroProductId: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    address: z.string().optional(),
    caption: z.string().optional(),
    reviewOrder: z.array(z.string()).optional(),
    specifications: z
      .array(z.object({ label: z.string(), value: z.string() }))
      .optional()
      .describe("Specification rows for product_specifications sections"),
    shippingInfo: z
      .string()
      .optional()
      .describe("Shipping body for product_shipping_returns sections"),
    returnsInfo: z
      .string()
      .optional()
      .describe("Returns body for product_shipping_returns sections"),
    galleryImages: z
      .array(z.string())
      .optional()
      .describe("Additional image URLs for product_gallery sections"),
    useProductImages: z
      .boolean()
      .optional()
      .describe("Include the product's main images in product_gallery"),
    excludeCurrentProduct: z
      .boolean()
      .optional()
      .describe("Exclude the current product from related_products"),
    mergeAutoSpecs: z
      .boolean()
      .optional()
      .describe(
        "Auto-merge specs derived from the product (categories, condition, etc.) with custom specifications"
      ),
    items: z
      .array(z.object({ question: z.string(), answer: z.string() }))
      .optional(),
    testimonials: z
      .array(
        z.object({
          quote: z.string(),
          author: z.string(),
          image: z.string().optional(),
          rating: z.number().min(1).max(5).optional(),
        })
      )
      .optional(),
    headingColor: z
      .string()
      .optional()
      .describe("Hero/banner overlay heading text color (hex)"),
    subheadingColor: z
      .string()
      .optional()
      .describe("Hero/banner overlay subheading text color (hex)"),
    textOutlineColor: z
      .string()
      .optional()
      .describe("Hero/banner overlay text outline color (hex)"),
    ingredientItems: z
      .array(
        z.object({
          name: z.string(),
          description: z.string().optional(),
          image: z.string().optional(),
        })
      )
      .optional()
      .describe("Ingredient items"),
    comparisonFeatures: z
      .array(z.string())
      .optional()
      .describe("Comparison row labels"),
    comparisonColumns: z
      .array(z.object({ heading: z.string(), values: z.array(z.string()) }))
      .optional()
      .describe("Comparison columns"),
    timelineItems: z
      .array(
        z.object({
          year: z.string().optional(),
          heading: z.string(),
          body: z.string(),
          image: z.string().optional(),
        })
      )
      .optional()
      .describe("Timeline items for story sections"),
    successMessage: z
      .string()
      .optional()
      .describe("Success message shown after a contact-form submission"),
    contactFormMode: z
      .enum(["contact", "subscription"])
      .optional()
      .describe(
        "Contact-form section behavior: 'contact' emails the seller (default); 'subscription' adds the visitor to the seller's email list and enrolls them in the active welcome series"
      ),
    showNameField: z
      .boolean()
      .optional()
      .describe(
        "Show the optional Name input on a contact-form section (default true)"
      ),
    showPhoneField: z
      .boolean()
      .optional()
      .describe(
        "Show the optional Phone input on a contact-form section (default true)"
      ),
    showMessageField: z
      .boolean()
      .optional()
      .describe(
        "Show the optional Message input on a contact-form section (default true)"
      ),
    bannerSlides: z
      .array(
        z.object({
          image: z.string(),
          heading: z.string().optional(),
          subheading: z.string().optional(),
          ctaText: z.string().optional(),
          ctaLink: z.string().optional(),
        })
      )
      .optional()
      .describe("Slides for banner_carousel sections"),
    bannerAutoplay: z
      .boolean()
      .optional()
      .describe("Auto-advance slides in a banner_carousel section"),
    bannerInterval: z
      .number()
      .int()
      .min(500)
      .max(600000)
      .optional()
      .describe(
        "Milliseconds between banner_carousel slides when autoplay is on"
      ),
    socialPosts: z
      .array(
        z.object({
          platform: z.enum([
            "instagram",
            "x",
            "facebook",
            "youtube",
            "tiktok",
            "telegram",
            "website",
            "other",
          ]),
          url: z.string(),
          caption: z.string().optional(),
          image: z.string().optional(),
          author: z.string().optional(),
        })
      )
      .optional()
      .describe(
        "Posts/videos to embed in a social_posts section (public post URLs; YouTube/X/Instagram/TikTok/Facebook/Telegram embed inline)"
      ),
    socialPostsLayout: z
      .enum(["grid", "carousel"])
      .optional()
      .describe("Layout for a social_posts section (default grid)"),
    socialPostsAutoplay: z
      .boolean()
      .optional()
      .describe("Auto-advance a social_posts carousel (carousel layout only)"),
    socialPostsSpeed: z
      .number()
      .int()
      .min(1)
      .max(600)
      .optional()
      .describe(
        "Seconds per full scroll loop for a social_posts carousel (default 40; dashboard slider allows 10-120)"
      ),
    marqueeBackgroundColor: z
      .string()
      .optional()
      .describe(
        "Background color of a marquee (moving banner) section (hex; defaults to the theme primary)"
      ),
    marqueeSpeed: z
      .number()
      .min(1)
      .max(600)
      .optional()
      .describe(
        "Seconds per full scroll loop for a marquee section (default 20)"
      ),
    marqueeDirection: z
      .enum(["left", "right"])
      .optional()
      .describe(
        "Scroll direction for a marquee section: 'left' (default) or 'right'"
      ),
    blogLayout: z
      .enum(["featured", "grid", "list"])
      .optional()
      .describe("Layout for a blog section"),
    blogPostIds: z
      .array(z.string())
      .optional()
      .describe("Specific blog post IDs to show in a blog section"),
    blogPostLimit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Max blog posts to show in a blog section"),
    blogPostMode: z
      .enum(["latest", "selected"])
      .optional()
      .describe("Blog section mode: 'latest' posts or 'selected' post IDs"),
  })
  .passthrough();

const productPageConfigSchema = z
  .object({
    sections: z
      .array(pageConfigSectionSchema)
      .optional()
      .describe(
        "Ordered sections for the product detail page. Include product-scoped types like 'product_description', 'product_specifications', 'product_shipping_returns', 'product_gallery', 'related_products', plus every storefront section type ('hero', 'about', 'products', 'comparison', 'banner_carousel', 'announcement', 'editorial', 'claims', 'collections', 'marquee', 'social_posts', 'blog', 'contact', 'contact_form', 'reviews', 'text', 'image', 'faq', 'testimonials', 'ingredients', 'story')."
      ),
    themeOverrides: z
      .object({
        primary: z.string().optional(),
        secondary: z.string().optional(),
        accent: z.string().optional(),
        background: z.string().optional(),
        text: z.string().optional(),
      })
      .partial()
      .optional()
      .describe("Hex color overrides applied only to this product page"),
    metaTitle: z
      .string()
      .optional()
      .describe("SEO meta/OG title override (recommended ≤ 60 chars)"),
    metaDescription: z
      .string()
      .optional()
      .describe("SEO meta/OG description override (recommended ≤ 160 chars)"),
    ogImage: z
      .string()
      .optional()
      .describe("OG image URL override for social sharing"),
  })
  .describe(
    "Per-product page customization. Persists as a 'page_config' tag on the kind 30402 event. Omit to inherit shop-wide product page defaults."
  );

function pageConfigToTag(
  cfg: z.infer<typeof productPageConfigSchema> | undefined
): string[] | null {
  if (!cfg) return null;
  const hasContent =
    (cfg.sections && cfg.sections.length > 0) ||
    (cfg.themeOverrides && Object.keys(cfg.themeOverrides).length > 0) ||
    !!cfg.metaTitle ||
    !!cfg.metaDescription ||
    !!cfg.ogImage;
  if (!hasContent) return null;
  return ["page_config", JSON.stringify(cfg)];
}

// Zod param schema for the set_email_popup tool. Exported for the
// schema-parity drift-guard test
// (__tests__/pages/api/mcp/email-popup-schema-parity.test.ts). Must cover
// every field of the domain StorefrontEmailPopup type, or agents silently
// can't set that field through MCP.
export const emailPopupToolSchema = {
  enabled: z
    .boolean()
    .describe("Enable or disable the email popup on the storefront"),
  displayMode: z
    .enum(["modal", "fullscreen"])
    .optional()
    .describe(
      "How the popup is presented: 'modal' (default) shows a centered card over a dimmed page; 'fullscreen' covers the whole page with the content and optional background image"
    ),
  discountPercentage: z
    .number()
    .min(1)
    .max(100)
    .describe("Discount percentage to offer (e.g. 10 for 10% off)"),
  shippingDiscountType: z
    .enum(["none", "free", "percent", "fixed"])
    .optional()
    .describe(
      "Optional shipping discount layered on the welcome code: 'none' (default) = product discount only, 'free' waives shipping, 'percent' = shippingDiscountValue % off shipping, 'fixed' = shippingDiscountValue units off shipping"
    ),
  shippingDiscountValue: z
    .number()
    .min(0)
    .max(1000000)
    .optional()
    .describe(
      "Shipping discount amount when shippingDiscountType is 'percent' (percentage) or 'fixed' (currency units)"
    ),
  headline: z
    .string()
    .optional()
    .describe("Popup headline text (e.g. 'Get 10% Off Your First Order')"),
  subtext: z.string().optional().describe("Popup subtext below the headline"),
  collectPhone: z
    .boolean()
    .optional()
    .describe("Show a phone number input field"),
  requirePhone: z
    .boolean()
    .optional()
    .describe("Make the phone number field required"),
  buttonText: z
    .string()
    .optional()
    .describe("Text on the submit button (default: 'Get My Discount')"),
  successMessage: z
    .string()
    .optional()
    .describe("Message shown after successful signup"),
  style: z
    .object({
      backgroundColor: z.string().optional().describe("Background color hex"),
      textColor: z.string().optional().describe("Text color hex"),
      accentColor: z.string().optional().describe("Accent color hex"),
      buttonColor: z.string().optional().describe("Button color hex"),
      buttonTextColor: z.string().optional().describe("Button text color hex"),
      backgroundImage: z.string().optional().describe("Background image URL"),
      overlayOpacity: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe(
          "Opacity of the dark overlay over the background image (0-1)"
        ),
      useCustomFonts: z
        .boolean()
        .optional()
        .describe("Use the storefront's custom fonts in the popup"),
    })
    .optional()
    .describe(
      "Visual styling for the popup (colors, background image, overlay). Omit to preserve the existing style."
    ),
  flowSteps: z
    .array(
      z.object({
        id: z.string().describe("Unique step id"),
        question: z.string().describe("Question shown for this step"),
        answers: z
          .array(
            z.object({
              id: z.string().describe("Unique answer id"),
              label: z.string().describe("Answer button label"),
              nextStepId: z
                .string()
                .optional()
                .describe(
                  "Id of the step to show next; omit to finish the flow"
                ),
            })
          )
          .describe("Answer choices for this step"),
      })
    )
    .optional()
    .describe(
      "Optional interactive multi-step question flow shown before the email form. Omit to preserve existing flow steps; pass an empty array to remove them."
    ),
};

export const storefrontSectionSchema = z.object({
  productIds: z.array(z.string()).optional(),
  heroProductId: z.string().optional(),
  ...responsiveSectionFields,
  id: z.string().describe("Unique section ID"),
  type: z
    .enum([
      "hero",
      "about",
      "story",
      "products",
      "testimonials",
      "faq",
      "ingredients",
      "comparison",
      "text",
      "image",
      "contact",
      "contact_form",
      "reviews",
      "banner_carousel",
      "announcement",
      "claims",
      "editorial",
      "collections",
      "marquee",
      "social_posts",
      "blog",
    ])
    .describe("Section type"),
  enabled: z.boolean().optional().describe("Whether section is visible"),
  heading: z.string().optional().describe("Section heading"),
  subheading: z.string().optional().describe("Section subheading"),
  body: z.string().optional().describe("Section body text"),
  image: z.string().optional().describe("Section image URL"),
  imagePosition: z
    .enum(["left", "right"])
    .optional()
    .describe("Image position for about sections"),
  fullWidth: z
    .boolean()
    .optional()
    .describe(
      "Full-width/full-bleed toggle for image and banner_carousel sections"
    ),
  backgroundColor: z
    .string()
    .optional()
    .describe("Section band background color (hex)"),
  textColor: z.string().optional().describe("Section band text color (hex)"),
  textAlign: z
    .enum(["left", "center", "right"])
    .optional()
    .describe("Text alignment for heading/body copy"),
  contentWidth: z
    .enum(["narrow", "normal", "full"])
    .optional()
    .describe(
      "Section content width: narrow, normal, or full (edge-to-edge); overrides fullWidth when set"
    ),
  imageHeight: z
    .enum(["auto", "short", "medium", "tall"])
    .optional()
    .describe(
      "Image/banner height for image and banner_carousel sections; auto = intrinsic aspect ratio"
    ),
  imageFit: z
    .enum(["cover", "contain"])
    .optional()
    .describe("How images fill a fixed-height frame"),
  elementOrder: z
    .array(
      z.enum(["heading", "subheading", "body", "image", "buttons", "content"])
    )
    .optional()
    .describe(
      "Render order of the section's elements; unsupported tokens for the section type are ignored"
    ),
  imagePlacement: z
    .enum(["left", "right", "top", "bottom", "background"])
    .optional()
    .describe(
      "Where the section image sits relative to the other elements (stacks on mobile)"
    ),
  headingSize: z
    .enum(["sm", "md", "lg", "xl"])
    .optional()
    .describe("Heading size step (unset = section default)"),
  bodySize: z
    .enum(["sm", "md", "lg", "xl"])
    .optional()
    .describe("Body text size step (unset = section default)"),
  imageWidth: z
    .union([
      z.literal(25),
      z.literal(33),
      z.literal(50),
      z.literal(66),
      z.literal(75),
      z.literal(100),
    ])
    .optional()
    .describe("Image width percent on desktop: 25, 33, 50, 66, 75, or 100"),
  buttons: z
    .array(
      z.object({
        label: z.string(),
        href: z.string().optional(),
        variant: z.enum(["primary", "secondary", "outline"]).optional(),
        size: z.enum(["sm", "md", "lg"]).optional(),
        align: z.enum(["left", "center", "right"]).optional(),
      })
    )
    .optional()
    .describe(
      "Call-to-action buttons rendered at the 'buttons' position in the element order"
    ),
  ctaText: z.string().optional().describe("Call-to-action button text"),
  ctaLink: z.string().optional().describe("Call-to-action button link"),
  overlayOpacity: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe("Hero/banner overlay opacity 0-1"),
  headingColor: z
    .string()
    .optional()
    .describe("Hero/banner overlay heading text color (hex)"),
  subheadingColor: z
    .string()
    .optional()
    .describe("Hero/banner overlay subheading text color (hex)"),
  textOutlineColor: z
    .string()
    .optional()
    .describe("Hero/banner overlay text outline color (hex)"),
  items: z
    .array(z.object({ question: z.string(), answer: z.string() }))
    .optional()
    .describe("FAQ items"),
  testimonials: z
    .array(
      z.object({
        quote: z.string(),
        author: z.string(),
        image: z.string().optional(),
        rating: z.number().min(1).max(5).optional(),
      })
    )
    .optional()
    .describe("Testimonial items"),
  ingredientItems: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().optional(),
        image: z.string().optional(),
      })
    )
    .optional()
    .describe("Ingredient items"),
  comparisonFeatures: z
    .array(z.string())
    .optional()
    .describe("Comparison row labels"),
  comparisonColumns: z
    .array(z.object({ heading: z.string(), values: z.array(z.string()) }))
    .optional()
    .describe("Comparison columns"),
  timelineItems: z
    .array(
      z.object({
        year: z.string().optional(),
        heading: z.string(),
        body: z.string(),
        image: z.string().optional(),
      })
    )
    .optional()
    .describe("Timeline items for story sections"),
  productLayout: z
    .enum(["grid", "list", "featured"])
    .optional()
    .describe("Product layout for product sections"),
  productLimit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Max products to show (1-100)"),
  email: z.string().optional().describe("Contact email"),
  phone: z.string().optional().describe("Contact phone"),
  address: z.string().optional().describe("Contact address"),
  successMessage: z
    .string()
    .optional()
    .describe("Success message shown after a contact-form submission"),
  contactFormMode: z
    .enum(["contact", "subscription"])
    .optional()
    .describe(
      "Contact-form section behavior: 'contact' emails the seller (default); 'subscription' adds the visitor to the seller's email list and enrolls them in the active welcome series"
    ),
  showNameField: z
    .boolean()
    .optional()
    .describe(
      "Show the optional Name input on a contact-form section (default true)"
    ),
  showPhoneField: z
    .boolean()
    .optional()
    .describe(
      "Show the optional Phone input on a contact-form section (default true)"
    ),
  showMessageField: z
    .boolean()
    .optional()
    .describe(
      "Show the optional Message input on a contact-form section (default true)"
    ),
  caption: z.string().optional().describe("Image caption"),
  bannerSlides: z
    .array(
      z.object({
        image: z.string(),
        heading: z.string().optional(),
        subheading: z.string().optional(),
        ctaText: z.string().optional(),
        ctaLink: z.string().optional(),
      })
    )
    .optional()
    .describe("Slides for banner_carousel sections"),
  bannerAutoplay: z
    .boolean()
    .optional()
    .describe("Auto-advance slides in a banner_carousel section"),
  bannerInterval: z
    .number()
    .int()
    .min(500)
    .max(600000)
    .optional()
    .describe(
      "Milliseconds between banner_carousel slides when autoplay is on"
    ),
  socialPosts: z
    .array(
      z.object({
        platform: z.enum([
          "instagram",
          "x",
          "facebook",
          "youtube",
          "tiktok",
          "telegram",
          "website",
          "other",
        ]),
        url: z.string(),
        caption: z.string().optional(),
        image: z.string().optional(),
        author: z.string().optional(),
      })
    )
    .optional()
    .describe(
      "Posts/videos to embed in a social_posts section (public post URLs; YouTube/X/Instagram/TikTok/Facebook/Telegram embed inline)"
    ),
  socialPostsLayout: z
    .enum(["grid", "carousel"])
    .optional()
    .describe("Layout for a social_posts section (default grid)"),
  socialPostsAutoplay: z
    .boolean()
    .optional()
    .describe("Auto-advance a social_posts carousel (carousel layout only)"),
  socialPostsSpeed: z
    .number()
    .int()
    .min(1)
    .max(600)
    .optional()
    .describe(
      "Seconds per full scroll loop for a social_posts carousel (default 40; dashboard slider allows 10-120)"
    ),
  marqueeBackgroundColor: z
    .string()
    .optional()
    .describe(
      "Background color of a marquee (moving banner) section (hex; defaults to the theme primary)"
    ),
  marqueeSpeed: z
    .number()
    .min(1)
    .max(600)
    .optional()
    .describe(
      "Seconds per full scroll loop for a marquee section (default 20)"
    ),
  marqueeDirection: z
    .enum(["left", "right"])
    .optional()
    .describe(
      "Scroll direction for a marquee section: 'left' (default) or 'right'"
    ),
  blogLayout: z
    .enum(["featured", "grid", "list"])
    .optional()
    .describe("Layout for a blog section"),
  blogPostIds: z
    .array(z.string())
    .optional()
    .describe("Specific blog post IDs to show in a blog section"),
  blogPostLimit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Max blog posts to show in a blog section"),
  blogPostMode: z
    .enum(["latest", "selected"])
    .optional()
    .describe("Blog section mode: 'latest' posts or 'selected' post IDs"),
});

export function registerWriteTools(server: McpServer, apiKey: ApiKeyRecord) {
  const baseUrl = getInternalBaseUrl();
  const context = { apiKeyId: apiKey.id, pubkey: apiKey.pubkey };
  const reg = (
    name: string,
    description: string,
    inputSchema: any,
    cb: (args: any, extra: any) => any
  ) => registerTool(server, name, description, inputSchema, cb, context);

  reg(
    "set_user_profile",
    "Create or update your Nostr user profile (kind 0). Sets metadata like name, about, picture, lightning address, etc.",
    {
      name: z.string().optional().describe("Display name"),
      display_name: z.string().optional().describe("Full display name"),
      about: z.string().optional().describe("Bio/description"),
      picture: z.string().optional().describe("Profile picture URL"),
      banner: z.string().optional().describe("Banner image URL"),
      lud16: z
        .string()
        .optional()
        .describe("Lightning address (e.g. user@getalby.com)"),
      nip05: z
        .string()
        .optional()
        .describe("NIP-05 identifier (e.g. user@domain.com)"),
      website: z.string().optional().describe("Website URL"),
      fiat_options: z
        .record(z.string(), z.string())
        .optional()
        .describe(
          "Fiat payment handles: object mapping method names (venmo, cashapp, zelle, etc.) to usernames/handles"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        let existingContent: Record<string, any> = {};
        try {
          const existingEvents = await fetchCachedEvents(0, {
            pubkey,
            limit: 1,
          });
          if (existingEvents.length > 0 && existingEvents[0]?.content) {
            existingContent = JSON.parse(existingEvents[0].content);
          }
        } catch {}

        const content: Record<string, any> = { ...existingContent };
        if (params.name) content.name = params.name;
        if (params.display_name) content.display_name = params.display_name;
        if (params.about) content.about = params.about;
        if (params.picture) content.picture = params.picture;
        if (params.banner) content.banner = params.banner;
        if (params.lud16) content.lud16 = params.lud16;
        if (params.nip05) content.nip05 = params.nip05;
        if (params.website) content.website = params.website;
        if (params.fiat_options) content.fiat_options = params.fiat_options;
        // payment_preference is derived, never set manually (mirrors the
        // settings UI): fiat when the storefront turns Bitcoin off,
        // lightning when a usable lightning address is set, else ecash.
        let acceptBitcoin = true;
        try {
          const shopEvents = await fetchCachedEvents(30019, {
            pubkey,
            limit: 1,
          });
          const rawShopContent = shopEvents[0]?.content;
          if (rawShopContent) {
            const shopContent = JSON.parse(rawShopContent);
            acceptBitcoin = shopContent?.storefront?.acceptBitcoin !== false;
          }
        } catch {}
        content.payment_preference = derivePaymentPreference(
          content.lud16,
          acceptBitcoin
        );

        const eventTemplate: EventTemplate = {
          created_at: Math.floor(Date.now() / 1000),
          content: JSON.stringify(content),
          kind: 0,
          tags: [],
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            profile: content,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set user profile",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "set_shop_profile",
    "Create or update your shop profile (kind 30019). Sets shop metadata like name, about, picture, banner, and settings.",
    {
      name: z.string().optional().describe("Shop name"),
      about: z.string().optional().describe("Shop description"),
      picture: z.string().optional().describe("Shop logo URL"),
      banner: z.string().optional().describe("Shop banner image URL"),
      theme: z.string().optional().describe("Shop theme color"),
      darkMode: z.boolean().optional().describe("Enable dark mode for shop"),
      freeShippingThreshold: z
        .number()
        .min(0)
        .max(1e12)
        .optional()
        .describe("Minimum order amount for free shipping"),
      freeShippingCurrency: z
        .string()
        .optional()
        .describe("Currency for free shipping threshold"),
      merchants: z
        .array(z.string())
        .optional()
        .describe("Array of merchant pubkeys associated with this shop"),
      paymentMethodDiscounts: z
        .record(z.string(), z.number().min(0).max(100))
        .optional()
        .describe(
          "Per-method discount percentages: object mapping method keys (bitcoin, stripe, venmo, cash, etc.) to discount percentages"
        ),
      storefrontColorScheme: z
        .object({
          primary: z.string().describe("Primary color hex (e.g. '#4a7c59')"),
          secondary: z.string().describe("Secondary color hex"),
          accent: z.string().describe("Accent color hex"),
          background: z.string().describe("Background color hex"),
          text: z.string().describe("Text color hex"),
        })
        .optional()
        .describe("Custom color scheme for the seller's storefront page"),
      storefrontProductLayout: z
        .enum(["grid", "list", "featured"])
        .optional()
        .describe(
          "Product layout style for the storefront: grid, list, or featured"
        ),
      storefrontLandingPageStyle: z
        .enum(["classic", "hero", "minimal"])
        .optional()
        .describe(
          "Landing page style for the storefront: classic, hero, or minimal"
        ),
      storefrontLandingPageMode: z
        .enum(["default", "product"])
        .optional()
        .describe(
          "What the storefront root serves: 'default' (normal landing page) or 'product' (a single product's page at the root). When 'product', also set storefrontLandingProductDTag."
        ),
      storefrontLandingProductDTag: z
        .string()
        .optional()
        .describe(
          "The 'd' tag of the product to feature at the storefront root when storefrontLandingPageMode is 'product'. Must be a product owned by this seller."
        ),
      shopSlug: z
        .string()
        .optional()
        .describe(
          `URL slug for the storefront (e.g. 'fresh-farm' for ${SITE_HOST}/stall/fresh-farm). Must be lowercase alphanumeric with hyphens.`
        ),
      storefrontFontHeading: z
        .string()
        .trim()
        .regex(familyPattern)
        .optional()
        .describe("Google Font name for headings (e.g. 'Playfair Display')"),
      storefrontFontBody: z
        .string()
        .trim()
        .regex(familyPattern)
        .optional()
        .describe("Google Font name for body text (e.g. 'Inter')"),
      storefrontCustomFontHeadingUrl: z
        .string()
        .optional()
        .describe(
          "URL to a self-hosted/custom @font-face stylesheet or font file for headings (overrides the Google Font name)"
        ),
      storefrontCustomFontHeadingName: z
        .string()
        .optional()
        .describe("CSS font-family name to apply for the custom heading font"),
      storefrontCustomFontBodyUrl: z
        .string()
        .optional()
        .describe(
          "URL to a self-hosted/custom @font-face stylesheet or font file for body text (overrides the Google Font name)"
        ),
      storefrontCustomFontBodyName: z
        .string()
        .optional()
        .describe("CSS font-family name to apply for the custom body font"),
      storefrontDesignTokens: designTokensSchema
        .optional()
        .describe(
          "Global card, layout, typography and button styling. Partial updates preserve existing tokens."
        ),
      storefrontNeoShadows: z
        .union([z.boolean(), designTokensSchema])
        .optional()
        .describe(
          "Enable the neo-brutalist hard drop-shadow styling on storefront cards and buttons"
        ),
      storefrontNavColors: z
        .object({
          background: z.string().describe("Nav bar background color hex"),
          text: z.string().describe("Nav bar text color hex"),
          accent: z.string().describe("Nav bar accent/hover color hex"),
        })
        .optional()
        .describe(
          "Custom colors for the storefront top navigation bar (separate from the main color scheme)"
        ),
      storefrontNavLayout: z
        .object({
          logoPosition: z
            .enum(["left", "center", "above", "below"])
            .optional()
            .describe(
              "Where the logo sits: 'left' (default), 'center', 'above' the nav links, or 'below' them ('above'/'below' stack the logo on its own row)"
            ),
          linkAlignment: z
            .enum(["left", "center", "right"])
            .optional()
            .describe(
              "How the nav shortcut links are aligned within their row"
            ),
          linkSpacing: z
            .enum(["compact", "normal", "spacious"])
            .optional()
            .describe("Gap between nav shortcut links (default 'normal')"),
          utilityPosition: z
            .enum(["top", "bottom"])
            .optional()
            .describe(
              "When the logo is stacked ('above'/'below'), which row holds the cart + sign-in cluster; defaults to the logo's row"
            ),
          transparent: z
            .boolean()
            .optional()
            .describe(
              "When true the nav bar is transparent over the top of the landing page (only when it starts with a hero or banner section) and turns solid once the visitor scrolls"
            ),
          hideOnScroll: z
            .boolean()
            .optional()
            .describe(
              "When true the nav bar slides away while the visitor scrolls down and returns when they scroll back up"
            ),
        })
        .optional()
        .describe(
          "Top navigation bar layout: logo position, link alignment/spacing, and (when the logo is stacked) which row holds the cart + sign-in cluster. Cart + account always stay right-justified. Also holds the transparent-over-hero and hide-on-scroll behavior flags."
        ),
      storefrontFooterColors: z
        .object({
          background: z.string().describe("Footer background color hex"),
          text: z.string().describe("Footer text color hex"),
          accent: z.string().describe("Footer accent/link color hex"),
        })
        .optional()
        .describe(
          "Custom colors for the storefront footer (separate from the main color scheme)"
        ),
      storefrontSeoMeta: z
        .object({
          metaTitle: z
            .string()
            .optional()
            .describe("Shop-wide SEO/browser title"),
          metaDescription: z
            .string()
            .optional()
            .describe("Shop-wide SEO meta description"),
          ogImage: z
            .string()
            .optional()
            .describe("Open Graph image URL for social sharing"),
          keywords: z
            .string()
            .optional()
            .describe("Comma-separated SEO keywords"),
          locale: z.string().optional().describe("Locale (e.g. 'en_US')"),
          locationRegion: z
            .string()
            .optional()
            .describe("Region/state for local SEO"),
          locationCity: z.string().optional().describe("City for local SEO"),
          autoGenerate: z
            .boolean()
            .optional()
            .describe(
              "Let Self-sown auto-generate SEO/GEO metadata for the storefront"
            ),
        })
        .optional()
        .describe(
          "Shop-wide SEO/Open Graph metadata for the storefront (kind 30019 storefront.seoMeta)"
        ),
      storefrontSections: z
        .array(storefrontSectionSchema)
        .optional()
        .describe(
          "Ordered homepage sections. announcement uses heading and dismissible above navigation; claims takes 3–5 icon/label pairs; editorial takes image, imagePosition, subheading, heading, body, ctaText and ctaLink; collections takes 2–4 category/image tiles with tileRatio. For marquee use marqueeText and marqueeTextColor."
        ),
      storefrontPages: z
        .array(
          z.object({
            id: z.string().describe("Page ID"),
            title: z.string().describe("Page title"),
            slug: z.string().describe("URL slug for the page"),
            sections: z
              .array(storefrontSectionSchema)
              .describe(
                "Array of sections (same schema as storefrontSections)"
              ),
          })
        )
        .optional()
        .describe("Additional storefront pages (About, Contact, etc.)"),
      storefrontFooter: z
        .object({
          text: z.string().optional().describe("Footer text"),
          socialLinks: z
            .array(
              z.object({
                platform: z.enum([
                  "instagram",
                  "x",
                  "facebook",
                  "youtube",
                  "tiktok",
                  "telegram",
                  "website",
                  "email",
                  "other",
                ]),
                url: z.string(),
                label: z.string().optional(),
              })
            )
            .optional()
            .describe("Social media links"),
          navLinks: z
            .array(
              z.object({
                label: z.string(),
                href: z.string(),
                isPage: z.boolean().optional(),
              })
            )
            .optional()
            .describe("Footer navigation links"),
          showPoweredBy: z
            .boolean()
            .optional()
            .describe("Show 'Powered by Self-sown' in footer"),
          showNip05: z
            .boolean()
            .optional()
            .describe(
              "Show the seller's Nostr address (NIP-05, name@domain) in the footer. Only renders on a verified custom domain / self-host instance where /.well-known/nostr.json resolves to this seller."
            ),
          newsletter: z
            .object({
              enabled: z.boolean().optional(),
              headline: z.string().optional(),
              subtext: z.string().optional(),
              buttonText: z.string().optional(),
              placeholder: z.string().optional(),
              successMessage: z.string().optional(),
              collectPhone: z.boolean().optional(),
            })
            .optional()
            .describe(
              "Footer newsletter / email-capture block (subscribers are added to the seller's email list)"
            ),
          layout: z
            .object({
              alignment: z.enum(["left", "center", "right"]).optional(),
              linkSpacing: z.enum(["compact", "normal", "spacious"]).optional(),
              columnLayout: z.enum(["spread", "stacked"]).optional(),
            })
            .optional()
            .describe(
              "Footer layout: link alignment, spacing, and spread vs stacked (single-column, centered) arrangement"
            ),
        })
        .optional()
        .describe("Footer configuration"),
      storefrontNavLinks: z
        .array(
          z.object({
            label: z.string(),
            href: z.string(),
            isPage: z.boolean().optional(),
          })
        )
        .optional()
        .describe("Top navigation bar links"),
      showCommunityPage: z
        .boolean()
        .optional()
        .describe(
          "Enable a community page on the storefront. When true, a 'Community' link is auto-added to the nav and /stall/{slug}/community shows the seller's community feed."
        ),
      showWalletPage: z
        .boolean()
        .optional()
        .describe(
          "Enable a Bitcoin wallet page on the storefront for Cashu ecash payments. When true, a 'Wallet' link is auto-added to the nav and /stall/{slug}/wallet shows the wallet UI."
        ),
      showBlogPage: z
        .boolean()
        .optional()
        .describe(
          "Enable a blog page on the storefront. When true, a 'Blog' link is auto-added to the nav and /stall/{slug}/blog shows the seller's blog posts. The blog index page itself is section-editable in the seller dashboard."
        ),
      productPageDefaults: productPageConfigSchema
        .optional()
        .describe(
          "Shop-wide defaults for every product detail page. Individual products can override these by setting their own page_config tag. Stored as storefront.productPageDefaults on the kind 30019 event."
        ),
      storefrontPaymentMethodOrder: z
        .array(z.enum(["bitcoin", "card", "fiat"]))
        .optional()
        .describe(
          "Order of the checkout payment-method buttons by category: 'bitcoin' (Lightning/Cashu/NWC), 'card' (Stripe/Square), 'fiat' (cash / payment app). Categories omitted are appended in the default order (bitcoin, card, fiat)."
        ),
      storefrontAcceptBitcoin: z
        .boolean()
        .optional()
        .describe(
          "Whether the storefront accepts Bitcoin (Lightning/Cashu/NWC) at checkout. Set false to hide all Bitcoin buttons — only honored when a card or fiat method is also available (a buyer is never left with no way to pay). Omit/true = accepted (default)."
        ),
      storefrontAcceptsEscrow: z
        .boolean()
        .optional()
        .describe(
          "Whether buyers paying with Cashu may opt into escrow (funds locked to you with a buyer refund path after the lock expires). Opt-IN: omit/false = not offered (default). Checkout only offers escrow when the deployment also enables it."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        let existingContent: Record<string, any> = {};
        try {
          const existingEvents = await fetchCachedEvents(30019, {
            pubkey,
            limit: 1,
          });
          if (existingEvents.length > 0 && existingEvents[0]?.content) {
            existingContent = JSON.parse(existingEvents[0].content);
          }
        } catch {}

        const content: Record<string, any> = { ...existingContent };
        if (params.name) content.name = params.name;
        if (params.about) content.about = params.about;
        if (params.merchants) content.merchants = params.merchants;
        if (params.paymentMethodDiscounts)
          content.paymentMethodDiscounts = params.paymentMethodDiscounts;

        const existingUi = existingContent.ui || {};
        const ui: Record<string, any> = { ...existingUi };
        if (params.picture) ui.picture = params.picture;
        if (params.banner) ui.banner = params.banner;
        if (params.theme) ui.theme = params.theme;
        if (params.darkMode !== undefined) ui.darkMode = params.darkMode;
        if (Object.keys(ui).length > 0) content.ui = ui;

        if (params.freeShippingThreshold)
          content.freeShippingThreshold = params.freeShippingThreshold;
        if (params.freeShippingCurrency)
          content.freeShippingCurrency = params.freeShippingCurrency;

        const existingStorefront = existingContent.storefront || {};
        const storefront: Record<string, any> = { ...existingStorefront };
        if (params.storefrontColorScheme)
          storefront.colorScheme = params.storefrontColorScheme;
        if (params.storefrontProductLayout)
          storefront.productLayout = params.storefrontProductLayout;
        if (params.storefrontLandingPageStyle)
          storefront.landingPageStyle = params.storefrontLandingPageStyle;
        if (params.storefrontLandingPageMode)
          storefront.landingPageMode = params.storefrontLandingPageMode;
        if (params.storefrontLandingProductDTag)
          storefront.landingProductDTag = params.storefrontLandingProductDTag;
        if (params.shopSlug) storefront.shopSlug = params.shopSlug;
        if (params.storefrontFontHeading)
          storefront.fontHeading = params.storefrontFontHeading;
        if (params.storefrontFontBody)
          storefront.fontBody = params.storefrontFontBody;
        if (params.storefrontCustomFontHeadingUrl)
          storefront.customFontHeadingUrl =
            params.storefrontCustomFontHeadingUrl;
        if (params.storefrontCustomFontHeadingName)
          storefront.customFontHeadingName =
            params.storefrontCustomFontHeadingName;
        if (params.storefrontCustomFontBodyUrl)
          storefront.customFontBodyUrl = params.storefrontCustomFontBodyUrl;
        if (params.storefrontCustomFontBodyName)
          storefront.customFontBodyName = params.storefrontCustomFontBodyName;
        const tokens =
          params.storefrontDesignTokens ??
          (typeof params.storefrontNeoShadows === "object"
            ? params.storefrontNeoShadows
            : undefined);
        if (tokens)
          storefront.designTokens = { ...storefront.designTokens, ...tokens };
        if (typeof params.storefrontNeoShadows === "boolean")
          storefront.neoShadows = params.storefrontNeoShadows;
        if (params.storefrontNavColors)
          storefront.navColors = params.storefrontNavColors;
        if (params.storefrontNavLayout)
          storefront.navLayout = params.storefrontNavLayout;
        if (params.storefrontFooterColors)
          storefront.footerColors = params.storefrontFooterColors;
        if (params.storefrontSeoMeta)
          storefront.seoMeta = params.storefrontSeoMeta;
        const designError = brandSectionError([
          ...(params.storefrontSections ?? []),
          ...(params.storefrontPages ?? []).flatMap(
            (page: import("@self-sown/domain").StorefrontPage) => page.sections
          ),
          ...(params.productPageDefaults?.sections ?? []),
        ]);
        if (designError)
          return errorResponse(
            "Invalid storefront section",
            designError,
            startTime
          );
        if (params.storefrontSections)
          storefront.sections = params.storefrontSections;
        if (params.storefrontPages) storefront.pages = params.storefrontPages;
        if (params.storefrontFooter)
          storefront.footer = params.storefrontFooter;
        if (params.storefrontNavLinks)
          storefront.navLinks = params.storefrontNavLinks;
        if (params.showCommunityPage !== undefined)
          storefront.showCommunityPage = params.showCommunityPage;
        if (params.showWalletPage !== undefined)
          storefront.showWalletPage = params.showWalletPage;
        if (params.showBlogPage !== undefined)
          storefront.showBlogPage = params.showBlogPage;
        if (params.productPageDefaults?.sections)
          storefront.productPageDefaults = params.productPageDefaults.sections;
        if (params.storefrontPaymentMethodOrder)
          storefront.paymentMethodOrder = params.storefrontPaymentMethodOrder;
        if (params.storefrontAcceptBitcoin !== undefined)
          storefront.acceptBitcoin = params.storefrontAcceptBitcoin;
        if (params.storefrontAcceptsEscrow !== undefined)
          storefront.acceptsEscrow = params.storefrontAcceptsEscrow;
        if (Object.keys(storefront).length > 0) content.storefront = storefront;

        const eventTemplate: EventTemplate = {
          created_at: Math.floor(Date.now() / 1000),
          content: JSON.stringify(content),
          kind: 30019,
          tags: [["d", pubkey]],
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            shopProfile: content,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set shop profile",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "register_shop_slug",
    `Register, update, or delete your shop's URL slug for the storefront. The slug becomes part of your shop URL (e.g. ${SITE_HOST}/stall/your-slug). Slug must be lowercase alphanumeric with hyphens, 3-50 characters. Reserved words (stall, admin, api, etc.) are not allowed. To delete, set action to 'delete'.`,
    {
      slug: z
        .string()
        .optional()
        .describe(
          "URL slug for the storefront (e.g. 'fresh-farm'). Must be lowercase, alphanumeric with hyphens, 3-50 characters. Required for register/update, not needed for delete."
        ),
      action: z
        .enum(["register", "delete"])
        .optional()
        .describe(
          "Action to perform: 'register' (default) to create/update the slug, 'delete' to remove the slug and any associated custom domain."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        if (params.action === "delete") {
          const dbPool = getDbPool();
          await dbPool.query("DELETE FROM shop_slugs WHERE pubkey = $1", [
            pubkey,
          ]);
          await dbPool.query("DELETE FROM custom_domains WHERE pubkey = $1", [
            pubkey,
          ]);
          return successResponse({ deleted: true, pubkey }, startTime);
        }

        if (!params.slug) {
          return errorResponse(
            "Missing slug",
            "A slug is required when registering. Provide a slug or set action to 'delete'.",
            startTime
          );
        }

        const slug = params.slug.toLowerCase().trim();

        const slugRegex = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
        if (slug.length < 3 || slug.length > 50 || !slugRegex.test(slug)) {
          return errorResponse(
            "Invalid slug",
            "Slug must be 3-50 characters, lowercase alphanumeric with hyphens, and cannot start or end with a hyphen.",
            startTime
          );
        }

        const reserved = [
          "stall",
          "admin",
          "api",
          "www",
          "mail",
          "ftp",
          "app",
          "dashboard",
          "settings",
          "marketplace",
          "login",
          "signup",
          "auth",
          "checkout",
          "orders",
          "cart",
          "help",
          "support",
          "about",
          "contact",
          "blog",
          "news",
          "terms",
          "privacy",
          "legal",
        ];
        if (reserved.includes(slug)) {
          return errorResponse(
            "Reserved slug",
            `The slug '${slug}' is reserved and cannot be used.`,
            startTime
          );
        }

        const dbPool = getDbPool();
        const existing = await dbPool.query(
          "SELECT pubkey FROM shop_slugs WHERE slug = $1 AND pubkey != $2",
          [slug, pubkey]
        );

        if (existing.rows.length > 0 && existing.rows[0].pubkey !== pubkey) {
          return errorResponse(
            "Slug taken",
            `The slug '${slug}' is already registered to another seller.`,
            startTime
          );
        }

        await dbPool.query(
          `INSERT INTO shop_slugs (pubkey, slug, created_at)
           VALUES ($1, $2, NOW())
           ON CONFLICT (pubkey) DO UPDATE SET slug = $2`,
          [pubkey, slug]
        );

        // A verified custom domain always wins over the platform
        // /stall/<slug> URL for share links.
        let storefrontUrl = `/stall/${slug}`;
        try {
          const domainResult = await dbPool.query(
            "SELECT domain, verified FROM custom_domains WHERE pubkey = $1",
            [pubkey]
          );
          if (domainResult.rows[0]?.verified) {
            storefrontUrl = `https://${domainResult.rows[0].domain}`;
          }
        } catch {}

        return successResponse(
          {
            slug,
            storefrontUrl,
            pubkey,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to register shop slug",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "create_product_listing",
    "Publish a new product listing (kind 30402) to the marketplace. Creates a classified listing with title, description, price, images, categories, shipping options, and more.",
    {
      title: z.string().describe("Product title/name"),
      description: z.string().describe("Product description"),
      price: z.string().describe("Price amount as string"),
      currency: z.string().describe("Currency (e.g. 'USD', 'sats', 'BTC')"),
      images: z
        .array(z.string())
        .optional()
        .describe("Array of image URLs for the product"),
      categories: z
        .array(z.string())
        .optional()
        .describe("Array of category tags"),
      location: z.string().optional().describe("Product location"),
      shippingOption: z
        .string()
        .optional()
        .describe(
          "Shipping type: 'N/A', 'Free', 'Added Cost', 'Pickup', 'Free/Pickup'"
        ),
      shippingCost: z
        .string()
        .optional()
        .describe("Shipping cost as string (default '0')"),
      handlingTimeDays: z
        .string()
        .optional()
        .describe(
          "Days until the order ships out ('0' = same day, '1' = next day). Shown to buyers on the product and checkout pages."
        ),
      shipsToCountries: z
        .array(z.string())
        .optional()
        .describe(
          "ISO 3166-1 alpha-2 country codes the seller ships to (e.g. ['US', 'CA']). Invalid codes are dropped; omitted means the destination is inferred from the shipping currency."
        ),
      quantity: z.string().optional().describe("Available quantity"),
      condition: z
        .string()
        .optional()
        .describe("Item condition (e.g. 'new', 'used')"),
      status: z
        .string()
        .optional()
        .describe("Listing status (e.g. 'active', 'draft')"),
      sizes: z
        .array(z.object({ size: z.string(), quantity: z.string() }))
        .optional()
        .describe("Size options with quantities"),
      volumes: z
        .array(z.object({ volume: z.string(), price: z.string() }))
        .optional()
        .describe("Volume/variant options with prices"),
      bulk: z
        .array(
          z.object({
            units: z.string(),
            price: z.string(),
            variant: z.string().optional(),
          })
        )
        .optional()
        .describe(
          "Bulk/bundle pricing tiers. Use 'variant' to tie a tier to a specific volume/weight (e.g. {units: '5', price: '100', variant: '1 Gallon'})"
        ),
      weights: z
        .array(z.object({ weight: z.string(), price: z.string() }))
        .optional()
        .describe(
          "Weight options with prices (e.g. [{weight: '1lb', price: '10'}, {weight: '5lb', price: '45'}])"
        ),
      herdshareAgreement: z
        .string()
        .optional()
        .describe("URL to a herdshare agreement PDF"),
      requiredCustomerInfo: z
        .string()
        .optional()
        .describe("Required buyer info (e.g. 'Email required')"),
      pickupLocations: z
        .array(z.string())
        .optional()
        .describe("Pickup location addresses"),
      expiration: z
        .string()
        .optional()
        .describe("Expiration date (ISO 8601 format)"),
      dTag: z
        .string()
        .optional()
        .describe(
          "Custom d-tag identifier. If omitted, one is generated from the title."
        ),
      subscriptionEnabled: z
        .boolean()
        .optional()
        .describe("Enable subscription purchasing for this product"),
      subscriptionDiscount: z
        .string()
        .optional()
        .describe("Discount percentage for subscribers (e.g. '10' for 10%)"),
      subscriptionFrequencies: z
        .array(z.string())
        .optional()
        .describe(
          "Available subscription frequencies (e.g. ['weekly', 'monthly', 'quarterly'])"
        ),
      pageConfig: productPageConfigSchema
        .optional()
        .describe(
          "Per-product page customization (sections, theme overrides, SEO meta). Persists as a 'page_config' tag. Omit to inherit shop-wide product page defaults."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const { createHash } = await import("crypto");
        const dTag =
          params.dTag ||
          createHash("sha256")
            .update(params.title + Date.now())
            .digest("hex")
            .substring(0, 16);

        const tags: string[][] = [
          ["d", dTag],
          ["alt", `Product listing: ${params.title}`],
          ["title", params.title],
          ["summary", params.description],
          ["price", params.price, params.currency],
          ["location", params.location || ""],
          [
            "shipping",
            params.shippingOption || "N/A",
            params.shippingCost || "0",
            params.currency,
          ],
        ];

        // Blank/invalid means "unset" (Number("") would coerce to 0).
        const handlingTimeTag = buildHandlingTimeTag(params.handlingTimeDays);
        if (handlingTimeTag) {
          tags.push(handlingTimeTag);
        }

        // Explicit ship-to countries; invalid codes are dropped inside.
        const shipsToTags = buildShipsToTags(params.shipsToCountries);
        if (shipsToTags) {
          tags.push(...shipsToTags);
        }

        if (params.images) {
          for (const img of params.images) {
            tags.push(["image", img]);
          }
        }

        if (params.categories) {
          for (const cat of params.categories) {
            tags.push(["t", cat]);
          }
        }
        // Categories are caller-supplied: a legacy "MilkMarket" or duplicate
        // "SelfSown" spelling must not survive into the published event, so
        // the discovery tag goes through the shared normalizer instead of an
        // unconditional append.
        tags.splice(0, tags.length, ...normalizeMarketplaceDiscoveryTag(tags));

        if (params.quantity) {
          tags.push(["quantity", params.quantity]);
        }

        if (params.sizes) {
          for (const s of params.sizes) {
            tags.push(["size", s.size, s.quantity]);
          }
        }

        if (params.volumes) {
          for (const v of params.volumes) {
            tags.push(["volume", v.volume, v.price]);
          }
        }

        if (params.bulk) {
          for (const b of params.bulk) {
            if (b.variant) {
              tags.push(["bulk", b.units, b.price, b.variant]);
            } else {
              tags.push(["bulk", b.units, b.price]);
            }
          }
        }

        if (params.weights) {
          for (const w of params.weights) {
            tags.push(["weight", w.weight, w.price]);
          }
        }

        if (params.herdshareAgreement) {
          tags.push(["herdshare_agreement", params.herdshareAgreement]);
        }

        if (params.requiredCustomerInfo) {
          tags.push(["required_customer_info", params.requiredCustomerInfo]);
        }

        if (params.condition) {
          tags.push(["condition", params.condition]);
        }

        if (params.status) {
          tags.push(["status", params.status]);
        }

        if (params.expiration) {
          const unixTime = Math.floor(
            new Date(params.expiration).getTime() / 1000
          );
          tags.push(["valid_until", unixTime.toString()]);
        }

        if (params.pickupLocations) {
          for (const loc of params.pickupLocations) {
            tags.push(["pickup_location", loc.trim()]);
          }
        }

        if (params.subscriptionEnabled) {
          tags.push(["subscription", "true"]);
          if (params.subscriptionDiscount) {
            tags.push(["subscription_discount", params.subscriptionDiscount]);
          }
          if (
            params.subscriptionFrequencies &&
            params.subscriptionFrequencies.length > 0
          ) {
            tags.push([
              "subscription_frequency",
              ...params.subscriptionFrequencies,
            ]);
          }
        }

        const created_at = Math.floor(Date.now() / 1000);
        tags.push(["published_at", String(created_at)]);

        const pageConfigTag = pageConfigToTag(params.pageConfig);
        if (pageConfigTag) tags.push(pageConfigTag);

        const eventTemplate: EventTemplate = {
          created_at,
          kind: 30402,
          tags,
          content: params.description,
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);

        const handlerDTag = uuidv4();
        const origin = getSiteUrl();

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
            ["a", `31990:${pubkey}:${handlerDTag}`, "", "web"],
          ],
          content: "",
          created_at: Math.floor(Date.now() / 1000),
        };

        await signAndPublishEvent(signer, recEvent).catch(console.error);
        await signAndPublishEvent(signer, handlerEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            dTag,
            listing: {
              title: params.title,
              price: params.price,
              currency: params.currency,
              categories: params.categories || [],
            },
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to create product listing",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "update_product_listing",
    "Update an existing product listing by publishing a new event with the same d-tag. Fetches the current event first and merges in only the fields you provide, so unspecified fields keep their existing values. Multi-value fields (images, categories, sizes, volumes, bulk, weights, pickupLocations) are fully replaced when supplied.",
    {
      dTag: z.string().describe("The d-tag of the listing to update"),
      title: z.string().optional().describe("Updated product title"),
      description: z
        .string()
        .optional()
        .describe("Updated product description"),
      price: z.string().optional().describe("Updated price"),
      currency: z.string().optional().describe("Updated currency"),
      images: z.array(z.string()).optional().describe("Updated image URLs"),
      categories: z.array(z.string()).optional().describe("Updated categories"),
      location: z.string().optional().describe("Updated location"),
      shippingOption: z.string().optional().describe("Updated shipping type"),
      shippingCost: z.string().optional().describe("Updated shipping cost"),
      handlingTimeDays: z
        .string()
        .optional()
        .describe(
          "Updated ship-out promise in days ('0' = same day, '1' = next day). Omit to keep the existing value."
        ),
      shipsToCountries: z
        .array(z.string())
        .optional()
        .describe(
          "Updated ship-to countries as ISO 3166-1 alpha-2 codes (e.g. ['US', 'CA']). Omit to keep the existing value."
        ),
      quantity: z.string().optional().describe("Updated quantity"),
      condition: z.string().optional().describe("Updated condition"),
      status: z.string().optional().describe("Updated status"),
      sizes: z
        .array(z.object({ size: z.string(), quantity: z.string() }))
        .optional()
        .describe("Updated size options with quantities"),
      volumes: z
        .array(z.object({ volume: z.string(), price: z.string() }))
        .optional()
        .describe("Updated volume/variant options with prices"),
      bulk: z
        .array(
          z.object({
            units: z.string(),
            price: z.string(),
            variant: z.string().optional(),
          })
        )
        .optional()
        .describe(
          "Updated bulk/bundle pricing tiers. Use 'variant' to tie a tier to a specific volume/weight"
        ),
      weights: z
        .array(z.object({ weight: z.string(), price: z.string() }))
        .optional()
        .describe("Updated weight options with prices"),
      herdshareAgreement: z
        .string()
        .optional()
        .describe("Updated URL to a herdshare agreement PDF"),
      requiredCustomerInfo: z
        .string()
        .optional()
        .describe("Updated required buyer info (e.g. 'Email required')"),
      pickupLocations: z
        .array(z.string())
        .optional()
        .describe("Updated pickup location addresses"),
      expiration: z
        .string()
        .optional()
        .describe("Updated expiration date (ISO 8601 format)"),
      subscriptionEnabled: z
        .boolean()
        .optional()
        .describe("Enable or disable subscription purchasing for this product"),
      subscriptionDiscount: z
        .string()
        .optional()
        .describe("Discount percentage for subscribers (e.g. '10' for 10%)"),
      subscriptionFrequencies: z
        .array(z.string())
        .optional()
        .describe(
          "Available subscription frequencies (e.g. ['weekly', 'monthly', 'quarterly'])"
        ),
      pageConfig: productPageConfigSchema
        .optional()
        .describe(
          "Updated per-product page customization. Provide a full StorefrontProductPageConfig object to overwrite. Provide an empty object ({}) to clear the existing page_config and revert to shop-wide defaults. Omit to keep the existing page_config tag unchanged."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        let existingEvent: { tags: string[][]; content: string } | null = null;
        try {
          const existingEvents = await fetchCachedEvents(30402, { pubkey });
          const match = existingEvents.find((e) =>
            e.tags.some((t) => t[0] === "d" && t[1] === params.dTag)
          );
          if (match) {
            existingEvent = { tags: match.tags, content: match.content };
          }
        } catch (fetchErr) {
          console.warn(
            "update_product_listing: failed to fetch existing event for merge",
            fetchErr
          );
        }

        const baseTags: string[][] = existingEvent
          ? existingEvent.tags.map((t) => [...t])
          : [["d", params.dTag]];

        const stripKeys = (keys: string[]) => {
          const set = new Set(keys);
          for (let i = baseTags.length - 1; i >= 0; i--) {
            const tag = baseTags[i];
            if (tag?.[0] !== undefined && set.has(tag[0]))
              baseTags.splice(i, 1);
          }
        };

        stripKeys(["published_at"]);

        if (params.title) {
          stripKeys(["alt", "title"]);
          baseTags.push(["alt", `Product listing: ${params.title}`]);
          baseTags.push(["title", params.title]);
        }
        if (params.description) {
          stripKeys(["summary"]);
          baseTags.push(["summary", params.description]);
        }
        if (params.price && params.currency) {
          stripKeys(["price"]);
          baseTags.push(["price", params.price, params.currency]);
        }
        if (params.location !== undefined) {
          stripKeys(["location"]);
          baseTags.push(["location", params.location]);
        }
        if (params.shippingOption) {
          const existingShipping = baseTags.find((t) => t[0] === "shipping");
          const fallbackCurrency =
            params.currency ||
            existingShipping?.[3] ||
            baseTags.find((t) => t[0] === "price")?.[2] ||
            "";
          stripKeys(["shipping"]);
          baseTags.push([
            "shipping",
            params.shippingOption,
            params.shippingCost || existingShipping?.[2] || "0",
            fallbackCurrency,
          ]);
        }
        // Blank or invalid means "keep existing": only strip+replace when a
        // valid value is supplied.
        const handlingTimeTag = buildHandlingTimeTag(params.handlingTimeDays);
        if (handlingTimeTag) {
          stripKeys(["handling_time"]);
          baseTags.push(handlingTimeTag);
        }
        // Same "keep existing" contract: only strip+replace when at least one
        // valid country code is supplied.
        const shipsToTags = buildShipsToTags(params.shipsToCountries);
        if (shipsToTags) {
          stripKeys(["ships_to"]);
          for (const t of shipsToTags) baseTags.push(t);
        }
        if (params.images) {
          stripKeys(["image"]);
          for (const img of params.images) baseTags.push(["image", img]);
        }
        if (params.categories) {
          stripKeys(["t"]);
          for (const cat of params.categories) baseTags.push(["t", cat]);
        }
        if (params.quantity !== undefined) {
          stripKeys(["quantity"]);
          baseTags.push(["quantity", params.quantity]);
        }
        if (params.condition) {
          stripKeys(["condition"]);
          baseTags.push(["condition", params.condition]);
        }
        if (params.status) {
          stripKeys(["status"]);
          baseTags.push(["status", params.status]);
        }
        if (params.sizes) {
          stripKeys(["size"]);
          for (const s of params.sizes)
            baseTags.push(["size", s.size, s.quantity]);
        }
        if (params.volumes) {
          stripKeys(["volume"]);
          for (const v of params.volumes)
            baseTags.push(["volume", v.volume, v.price]);
        }
        if (params.bulk) {
          stripKeys(["bulk"]);
          for (const b of params.bulk) {
            if (b.variant) baseTags.push(["bulk", b.units, b.price, b.variant]);
            else baseTags.push(["bulk", b.units, b.price]);
          }
        }
        if (params.weights) {
          stripKeys(["weight"]);
          for (const w of params.weights)
            baseTags.push(["weight", w.weight, w.price]);
        }
        if (params.herdshareAgreement !== undefined) {
          stripKeys(["herdshare_agreement"]);
          if (params.herdshareAgreement) {
            baseTags.push(["herdshare_agreement", params.herdshareAgreement]);
          }
        }
        if (params.requiredCustomerInfo !== undefined) {
          stripKeys(["required_customer_info"]);
          if (params.requiredCustomerInfo) {
            baseTags.push([
              "required_customer_info",
              params.requiredCustomerInfo,
            ]);
          }
        }
        if (params.pickupLocations) {
          stripKeys(["pickup_location"]);
          for (const loc of params.pickupLocations)
            baseTags.push(["pickup_location", loc.trim()]);
        }
        if (params.expiration) {
          const unixTime = Math.floor(
            new Date(params.expiration).getTime() / 1000
          );
          stripKeys(["valid_until"]);
          baseTags.push(["valid_until", unixTime.toString()]);
        }

        if (params.subscriptionEnabled !== undefined) {
          stripKeys([
            "subscription",
            "subscription_discount",
            "subscription_frequency",
          ]);
          if (params.subscriptionEnabled) {
            baseTags.push(["subscription", "true"]);
            if (params.subscriptionDiscount) {
              baseTags.push([
                "subscription_discount",
                params.subscriptionDiscount,
              ]);
            }
            if (
              params.subscriptionFrequencies &&
              params.subscriptionFrequencies.length > 0
            ) {
              baseTags.push([
                "subscription_frequency",
                ...params.subscriptionFrequencies,
              ]);
            }
          }
        }

        if (params.pageConfig !== undefined) {
          stripKeys(["page_config"]);
          const pageConfigTag = pageConfigToTag(params.pageConfig);
          if (pageConfigTag) baseTags.push(pageConfigTag);
        }

        // Every replacement event carries exactly one canonical discovery
        // tag — never the legacy MilkMarket tag copied from a pre-rebrand
        // listing, and present even when the existing-event fetch failed.
        const mergedTags = normalizeMarketplaceDiscoveryTag(baseTags);

        const created_at = Math.floor(Date.now() / 1000);
        mergedTags.push(["published_at", String(created_at)]);

        const eventTemplate: EventTemplate = {
          created_at,
          kind: 30402,
          tags: mergedTags,
          content:
            params.description !== undefined
              ? params.description
              : existingEvent?.content || "",
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            dTag: params.dTag,
            updated: true,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to update product listing",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "delete_listing",
    "Delete a product listing or any Nostr event by publishing a deletion event (kind 5).",
    {
      eventIds: z.array(z.string()).describe("Array of event IDs to delete"),
      reason: z.string().optional().describe("Reason for deletion"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const eventTemplate: EventTemplate = {
          kind: 5,
          content: params.reason || "Deletion request",
          tags: params.eventIds.map((id: string) => ["e", id]),
          created_at: Math.floor(Date.now() / 1000),
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);

        return successResponse(
          {
            eventId: signedEvent.id,
            deletedEventIds: params.eventIds,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to delete listing",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "publish_review",
    "Publish a review (kind 31555) for a product or seller. Includes content text and ratings.",
    {
      content: z.string().describe("Review text content"),
      productId: z
        .string()
        .optional()
        .describe("Product event ID being reviewed"),
      sellerPubkey: z
        .string()
        .optional()
        .describe("Seller pubkey being reviewed"),
      ratings: z
        .array(
          z.object({
            category: z
              .string()
              .describe(
                "Rating category (e.g. 'quality', 'communication', 'shipping')"
              ),
            value: z.number().min(0).max(5).describe("Rating value (0-5)"),
          })
        )
        .optional()
        .describe("Array of rating categories and values"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        if (!params.productId && !params.sellerPubkey) {
          return errorResponse(
            "Missing target",
            "Either productId or sellerPubkey is required",
            startTime
          );
        }

        const pubkey = signer.getPubKey();
        const dTag = params.productId
          ? `${pubkey}:${params.productId}`
          : `${pubkey}:${params.sellerPubkey}`;

        const tags: string[][] = [["d", dTag]];

        if (params.productId) {
          tags.push(["e", params.productId]);
        }
        if (params.sellerPubkey) {
          tags.push(["p", params.sellerPubkey]);
        }

        if (params.ratings) {
          for (const r of params.ratings) {
            tags.push(["rating", r.value.toString(), r.category]);
          }
        }

        const eventTemplate: EventTemplate = {
          created_at: Math.floor(Date.now() / 1000),
          content: params.content,
          kind: 31555,
          tags,
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            review: {
              content: params.content,
              ratings: params.ratings,
              dTag,
            },
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to publish review",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "reply_to_review",
    "Reply to a product review as the seller (kind 1111, NIP-22 comment). Only the seller whose product was reviewed can reply. Limited to one reply per review.",
    {
      reviewEventId: z
        .string()
        .describe("The Nostr event ID of the review to reply to"),
      content: z.string().describe("Reply text content"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const sellerPubkey = signer.getPubKey();

        const reviewEvents = await fetchCachedEvents(31555);
        const reviewEvent = reviewEvents.find(
          (e) => e.id === params.reviewEventId
        );
        if (!reviewEvent) {
          return errorResponse(
            "Review not found",
            `No review found with event ID: ${params.reviewEventId}`,
            startTime
          );
        }

        const dTag = reviewEvent.tags.find((t: string[]) => t[0] === "d");
        const dTagValue = dTag?.[1] || "";
        const addressParts = dTagValue.split(":");
        let merchantPubkey: string | null = null;
        if (dTagValue.startsWith("a:")) {
          merchantPubkey = addressParts.length >= 3 ? addressParts[2]! : null;
        } else {
          const pTag = reviewEvent.tags.find((t: string[]) => t[0] === "p");
          merchantPubkey = pTag?.[1] || null;
          if (!merchantPubkey && dTagValue.includes(sellerPubkey)) {
            merchantPubkey = sellerPubkey;
          }
        }

        if (!merchantPubkey || merchantPubkey !== sellerPubkey) {
          return errorResponse(
            "Permission denied",
            "You can only reply to reviews on your own products",
            startTime
          );
        }

        const existingReplies = await fetchCommentsByReviewIds([
          params.reviewEventId,
        ]);
        const alreadyReplied = existingReplies.some(
          (e) => e.pubkey === sellerPubkey
        );
        if (alreadyReplied) {
          return errorResponse(
            "Already replied",
            "You have already replied to this review. Only one reply per review is allowed.",
            startTime
          );
        }

        const reviewerPubkey = reviewEvent.pubkey;
        const relayHint = "";

        const eventTemplate: EventTemplate = {
          created_at: Math.floor(Date.now() / 1000),
          content: params.content,
          kind: 1111,
          tags: [
            ["E", params.reviewEventId, relayHint, reviewerPubkey],
            ["K", "31555"],
            ["P", reviewerPubkey, relayHint],
            ["e", params.reviewEventId, relayHint, reviewerPubkey],
            ["k", "31555"],
            ["p", reviewerPubkey, relayHint],
          ],
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            reply: {
              content: params.content,
              reviewEventId: params.reviewEventId,
              reviewerPubkey,
            },
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to reply to review",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "create_community_post",
    "Create a post in a Nostr community (kind 1111). Supports top-level posts and replies.",
    {
      content: z.string().describe("Post content text"),
      communityId: z
        .string()
        .describe(
          "Community address in format 'kind:pubkey:d-tag' (e.g. '34550:<pubkey>:<d-tag>')"
        ),
      communityPubkey: z.string().describe("Community creator's public key"),
      parentEventId: z
        .string()
        .optional()
        .describe("Parent event ID for replies"),
      parentPubkey: z
        .string()
        .optional()
        .describe("Parent event author pubkey (for replies)"),
      parentKind: z
        .number()
        .int()
        .min(0)
        .max(65535)
        .optional()
        .describe("Parent event kind (for replies)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const tags: string[][] = [];

        tags.push(["A", params.communityId]);
        tags.push(["P", params.communityPubkey]);
        tags.push(["K", "34550"]);

        if (params.parentEventId) {
          tags.push(["a", params.communityId]);
          tags.push(["e", params.parentEventId, ""]);
          if (params.parentPubkey) tags.push(["p", params.parentPubkey, ""]);
          if (params.parentKind) tags.push(["k", String(params.parentKind)]);
        } else {
          tags.push(["a", params.communityId]);
          tags.push(["p", params.communityPubkey]);
          tags.push(["k", "34550"]);
        }

        const eventTemplate: EventTemplate = {
          kind: 1111,
          created_at: Math.floor(Date.now() / 1000),
          tags,
          content: params.content,
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            communityId: params.communityId,
            isReply: !!params.parentEventId,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to create community post",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "send_direct_message",
    "Send an encrypted direct message using NIP-17 gift wrap (kind 1059/13/14). Supports plain messages, listing inquiries, and order-related messages.",
    {
      recipientPubkey: z.string().describe("Recipient's public key (hex)"),
      message: z.string().describe("Message content"),
      subject: z
        .string()
        .optional()
        .describe(
          "Message subject (e.g. 'listing-inquiry', 'order-payment', 'shipping-info', 'general')"
        ),
      productAddress: z
        .string()
        .optional()
        .describe(
          "Product address for listing inquiries (format: '30402:<pubkey>:<d-tag>')"
        ),
      orderId: z
        .string()
        .optional()
        .describe("Order ID for order-related messages"),
      isOrder: z
        .boolean()
        .optional()
        .describe("Whether this is an order-related message"),
      orderAmount: z
        .number()
        .min(0)
        .max(1e15)
        .optional()
        .describe("Order amount (for order messages)"),
      status: z
        .string()
        .optional()
        .describe("Order status (for order messages)"),
      tracking: z
        .string()
        .optional()
        .describe("Tracking number (for shipping updates)"),
      carrier: z
        .string()
        .optional()
        .describe("Shipping carrier (for shipping updates)"),
      address: z.string().optional().describe("Shipping address (for orders)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const {
          generateSecretKey,
          getPublicKey,
          finalizeEvent,
          getEventHash,
          nip44,
        } = await import("nostr-tools");

        const senderPubkey = signer.getPubKey();
        const { getDefaultRelays, withBlastr } =
          await import("@/utils/nostr/nostr-helper-functions");

        const defaultRelays = getDefaultRelays();
        // getDefaultRelays() always returns DEFAULT_SELLER_RELAYS (never
        // empty); never hardcode a fallback relay literal here.
        const relayHint = defaultRelays[0]!;

        const innerTags: string[][] = [
          ["p", params.recipientPubkey, relayHint],
          ["subject", params.subject || "general"],
        ];

        if (params.isOrder) {
          innerTags.push(["order", params.orderId || uuidv4()]);
          if (params.orderAmount)
            innerTags.push(["amount", params.orderAmount.toString()]);
          if (params.status) innerTags.push(["status", params.status]);
          if (params.tracking) innerTags.push(["tracking", params.tracking]);
          if (params.carrier) innerTags.push(["carrier", params.carrier]);
          if (params.address) innerTags.push(["address", params.address]);
          if (params.productAddress) {
            innerTags.push(["item", params.productAddress, "1"]);
          }
        } else if (params.productAddress) {
          innerTags.push(["a", params.productAddress, relayHint]);
        }

        const innerEvent = {
          pubkey: senderPubkey,
          created_at: Math.floor(Date.now() / 1000),
          content: params.message,
          kind: 14,
          tags: innerTags,
        };

        const innerEventForHash = {
          ...innerEvent,
          id: "",
          sig: "",
        };
        const innerEventId = getEventHash(innerEventForHash as any);
        const fullInnerEvent = { id: innerEventId, ...innerEvent };

        const randomPrivKey = generateSecretKey();
        const randomPubKey = getPublicKey(randomPrivKey);

        async function createGiftWrap(
          targetPubkey: string,
          sealPubkey: string,
          useRandomKey: boolean
        ) {
          const stringifiedInner = JSON.stringify(fullInnerEvent);
          let encryptedSealContent: string;

          if (useRandomKey) {
            const conversationKey = nip44.getConversationKey(
              randomPrivKey,
              targetPubkey
            );
            encryptedSealContent = nip44.encrypt(
              stringifiedInner,
              conversationKey
            );
          } else {
            encryptedSealContent = signer!.encrypt(
              targetPubkey,
              stringifiedInner
            );
          }

          const now = Math.floor(Date.now() / 1000);
          const randomOffset = Math.floor(Math.random() * 172800);
          const sealTimestamp = now - randomOffset;

          const sealEvent = {
            pubkey: sealPubkey,
            created_at: sealTimestamp,
            content: encryptedSealContent,
            kind: 13,
            tags: [] as string[][],
          };

          let signedSeal;
          if (useRandomKey) {
            signedSeal = finalizeEvent(sealEvent, randomPrivKey);
          } else {
            signedSeal = signer!.sign(sealEvent);
          }

          const wrapPrivKey = generateSecretKey();
          const wrapPubKey = getPublicKey(wrapPrivKey);

          const stringifiedSeal = JSON.stringify(signedSeal);
          const wrapConversationKey = nip44.getConversationKey(
            wrapPrivKey,
            targetPubkey
          );
          const encryptedWrap = nip44.encrypt(
            stringifiedSeal,
            wrapConversationKey
          );

          const wrapTimestamp = now - Math.floor(Math.random() * 172800);
          const giftWrapEvent = {
            pubkey: wrapPubKey,
            created_at: wrapTimestamp,
            content: encryptedWrap,
            kind: 1059,
            tags: [["p", targetPubkey, relayHint]],
          };

          return finalizeEvent(giftWrapEvent, wrapPrivKey);
        }

        const recipientWrap = await createGiftWrap(
          params.recipientPubkey,
          senderPubkey,
          false
        );
        const senderWrap = await createGiftWrap(
          senderPubkey,
          randomPubKey,
          true
        );

        const relayManager = new McpRelayManager(withBlastr(defaultRelays));

        try {
          await cacheEvent(recipientWrap as any);
          await cacheEvent(senderWrap as any);
          await relayManager.publish(recipientWrap as any);
          await relayManager.publish(senderWrap as any);
        } finally {
          relayManager.close();
        }

        return successResponse(
          {
            messageId: innerEventId,
            recipientPubkey: params.recipientPubkey,
            subject: params.subject || "general",
            isOrder: params.isOrder || false,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to send direct message",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "update_order_address",
    "Update the shipping address for an existing order. Sends an encrypted address change request to the seller via NIP-17 gift-wrapped DM and updates the order record.",
    {
      orderId: z.string().describe("The order ID to update"),
      sellerPubkey: z.string().describe("The seller's public key (hex format)"),
      newAddress: z
        .string()
        .describe("The new delivery address as a single string"),
      productTitle: z
        .string()
        .optional()
        .describe("Product title for context in the message to seller"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const { updateMcpOrderAddress } =
          await import("@/mcp/tools/purchase-tools");

        const updatedOrder = await updateMcpOrderAddress(
          params.orderId,
          apiKey.pubkey,
          { address: params.newAddress }
        );

        if (!updatedOrder) {
          return errorResponse(
            "Order not found",
            `No order found with ID "${params.orderId}" for your account`,
            startTime
          );
        }

        const message =
          `Address change request for order ${params.orderId.substring(
            0,
            8
          )}...` +
          (params.productTitle ? ` (${params.productTitle})` : "") +
          `\n\nNew Address: ${params.newAddress}`;

        const { generateSecretKey, finalizeEvent, getEventHash, nip44 } =
          await import("nostr-tools");

        const senderPubkey = signer.getPubKey();
        const { getDefaultRelays, withBlastr } =
          await import("@/utils/nostr/nostr-helper-functions");
        const defaultRelays = getDefaultRelays();

        const innerEvent = {
          pubkey: senderPubkey,
          created_at: Math.floor(Date.now() / 1000),
          content: message,
          kind: 14,
          tags: [
            ["p", params.sellerPubkey],
            ["subject", "address-change"],
            ["order", params.orderId],
            ["address", params.newAddress],
          ] as string[][],
        };

        const innerEventForHash = { ...innerEvent, id: "", sig: "" };
        const innerEventId = getEventHash(innerEventForHash as any);
        const fullInnerEvent = { id: innerEventId, ...innerEvent };

        const randomPrivKey = generateSecretKey();

        async function createAddressChangeWrap(targetPubkey: string) {
          const stringifiedInner = JSON.stringify(fullInnerEvent);
          const conversationKey = nip44.getConversationKey(
            randomPrivKey,
            targetPubkey
          );
          const encryptedSealContent = nip44.encrypt(
            stringifiedInner,
            conversationKey
          );

          const now = Math.floor(Date.now() / 1000);
          const randomOffset = Math.floor(Math.random() * 172800);
          const sealTimestamp = now - randomOffset;

          const sealEvent = {
            created_at: sealTimestamp,
            kind: 13,
            tags: [],
            content: encryptedSealContent,
          };

          const signedSeal = finalizeEvent(sealEvent, randomPrivKey);

          const wrapPrivKey = generateSecretKey();
          const wrapConversationKey = nip44.getConversationKey(
            wrapPrivKey,
            targetPubkey
          );
          const wrapContent = nip44.encrypt(
            JSON.stringify(signedSeal),
            wrapConversationKey
          );

          const wrapTimestamp = now - Math.floor(Math.random() * 172800);

          const wrapEvent = {
            created_at: wrapTimestamp,
            kind: 1059,
            tags: [["p", targetPubkey]],
            content: wrapContent,
          };

          return finalizeEvent(wrapEvent, wrapPrivKey);
        }

        const sellerWrap = await createAddressChangeWrap(params.sellerPubkey);

        const relayManager = new McpRelayManager(withBlastr(defaultRelays));

        try {
          await cacheEvent(sellerWrap as any);
          await relayManager.publish(sellerWrap as any);
        } finally {
          relayManager.close();
        }

        return successResponse(
          {
            orderId: params.orderId,
            newAddress: params.newAddress,
            addressChangeMessageSent: true,
            sellerPubkey: params.sellerPubkey,
            orderUpdated: true,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to update order address",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "send_shipping_update",
    "Send a shipping update to a buyer via encrypted NIP-17 gift-wrapped DM. Includes tracking number, carrier, and estimated delivery time. Also updates the order status to 'shipped' in the database.",
    {
      orderId: z.string().describe("The order ID this shipment is for"),
      buyerPubkey: z.string().describe("The buyer's public key (hex format)"),
      trackingNumber: z.string().describe("Shipping tracking number"),
      shippingCarrier: z
        .string()
        .describe("Shipping carrier name (e.g. 'USPS', 'FedEx', 'UPS', 'DHL')"),
      deliveryDays: z
        .number()
        .int()
        .min(0)
        .max(3650)
        .describe("Estimated number of days until delivery"),
      productAddress: z
        .string()
        .optional()
        .describe("Product address (format: 30402:pubkey:dTag) for context"),
      productTitle: z
        .string()
        .optional()
        .describe("Product title for the message text"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const { getMcpOrder, updateMcpOrderStatus } =
          await import("@/mcp/tools/purchase-tools");
        const order = await getMcpOrder(params.orderId);

        if (!order) {
          return errorResponse(
            "Order not found",
            `No order found with ID "${params.orderId}"`,
            startTime
          );
        }

        if (
          !canActorSendShippingUpdate(order, apiKey.pubkey, params.buyerPubkey)
        ) {
          return errorResponse(
            "Unauthorized order update",
            "Only the seller for this order can send shipping updates to the recorded buyer.",
            startTime
          );
        }

        const { generateSecretKey, finalizeEvent, getEventHash, nip44 } =
          await import("nostr-tools");
        const { getDefaultRelays, withBlastr } =
          await import("@/utils/nostr/nostr-helper-functions");

        const senderPubkey = signer.getPubKey();
        const defaultRelays = getDefaultRelays();
        // getDefaultRelays() always returns DEFAULT_SELLER_RELAYS (never
        // empty); never hardcode a fallback relay literal here.
        const relayHint: string = defaultRelays[0]!;

        const currentTimestamp = Math.floor(Date.now() / 1000);
        const etaTimestamp =
          currentTimestamp + params.deliveryDays * 24 * 60 * 60;
        const humanReadableDate = new Date(
          etaTimestamp * 1000
        ).toLocaleDateString("en-US", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        });

        const message = params.productTitle
          ? `Your order${
              params.productTitle ? ` of "${params.productTitle}"` : ""
            } is expected to arrive on ${humanReadableDate}. Your ${
              params.shippingCarrier
            } tracking number is: ${params.trackingNumber}`
          : `Your order is expected to arrive on ${humanReadableDate}. Your ${params.shippingCarrier} tracking number is: ${params.trackingNumber}`;

        const innerTags: string[][] = [
          ["p", order.buyer_pubkey, relayHint],
          ["subject", "shipping-info"],
          ["order", params.orderId],
          ["b", order.buyer_pubkey],
          ["type", "4"],
          ["status", "shipped"],
          ["tracking", params.trackingNumber],
          ["carrier", params.shippingCarrier],
          ["eta", etaTimestamp.toString()],
        ];

        if (params.productAddress) {
          innerTags.push(["item", params.productAddress, "1"]);
        }

        const innerEvent = {
          pubkey: senderPubkey,
          created_at: currentTimestamp,
          content: message,
          kind: 14,
          tags: innerTags,
        };

        const innerEventForHash = { ...innerEvent, id: "", sig: "" };
        const innerEventId = getEventHash(innerEventForHash as any);
        const fullInnerEvent = { id: innerEventId, ...innerEvent };

        const randomPrivKey = generateSecretKey();

        async function createWrap(targetPubkey: string) {
          const stringifiedInner = JSON.stringify(fullInnerEvent);
          const conversationKey = nip44.getConversationKey(
            randomPrivKey,
            targetPubkey
          );
          const encryptedContent = nip44.encrypt(
            stringifiedInner,
            conversationKey
          );

          const now = Math.floor(Date.now() / 1000);
          const sealEvent = {
            created_at: now - Math.floor(Math.random() * 172800),
            kind: 13,
            tags: [],
            content: encryptedContent,
          };
          const signedSeal = finalizeEvent(sealEvent, randomPrivKey);

          const wrapPrivKey = generateSecretKey();
          const wrapConversationKey = nip44.getConversationKey(
            wrapPrivKey,
            targetPubkey
          );
          const wrapContent = nip44.encrypt(
            JSON.stringify(signedSeal),
            wrapConversationKey
          );

          return finalizeEvent(
            {
              created_at: now - Math.floor(Math.random() * 172800),
              kind: 1059,
              tags: [["p", targetPubkey]],
              content: wrapContent,
            },
            wrapPrivKey
          );
        }

        const buyerWrap = await createWrap(order.buyer_pubkey);

        const relayManager = new McpRelayManager(withBlastr(defaultRelays));

        try {
          await cacheEvent(buyerWrap as any);
          await relayManager.publish(buyerWrap as any);
        } finally {
          relayManager.close();
        }

        const updatedOrder = await updateMcpOrderStatus(
          params.orderId,
          "shipped",
          apiKey.pubkey
        );

        if (!updatedOrder) {
          return errorResponse(
            "Unauthorized order update",
            "Unable to mark this order as shipped for your account.",
            startTime
          );
        }

        return successResponse(
          {
            orderId: params.orderId,
            buyerPubkey: order.buyer_pubkey,
            trackingNumber: params.trackingNumber,
            carrier: params.shippingCarrier,
            estimatedDelivery: humanReadableDate,
            etaTimestamp,
            status: "shipped",
            messageSent: true,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to send shipping update",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "update_order_status",
    "Update the status of an order and optionally notify the buyer via encrypted DM. Sellers can confirm, ship, or complete orders. Buyers can cancel orders.",
    {
      orderId: z.string().describe("The order ID to update"),
      status: z
        .enum(["confirmed", "shipped", "delivered", "completed", "cancelled"])
        .describe("New order status (completed is stored as delivered)"),
      buyerPubkey: z
        .string()
        .optional()
        .describe(
          "Buyer's pubkey (hex format), required to send a notification DM"
        ),
      message: z
        .string()
        .optional()
        .describe(
          "Custom message to include in the notification DM to the buyer/seller"
        ),
      productAddress: z
        .string()
        .optional()
        .describe("Product address for context in the notification"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const { getMcpOrder, updateMcpOrderStatus } =
          await import("@/mcp/tools/purchase-tools");
        const order = await getMcpOrder(params.orderId);

        if (!order) {
          return errorResponse(
            "Order not found",
            `No order found with ID "${params.orderId}"`,
            startTime
          );
        }

        if (
          !canActorUpdateMcpOrderStatus(order, params.status, apiKey.pubkey)
        ) {
          return errorResponse(
            "Unauthorized order update",
            params.status === "cancelled"
              ? "Only the buyer for this order can cancel it."
              : `Only the seller for this order can mark it as ${params.status}.`,
            startTime
          );
        }

        if (params.buyerPubkey && params.buyerPubkey !== order.buyer_pubkey) {
          return errorResponse(
            "Buyer mismatch",
            `Provided buyer pubkey does not match order "${params.orderId}"`,
            startTime
          );
        }

        const updatedOrder = await updateMcpOrderStatus(
          params.orderId,
          params.status,
          apiKey.pubkey
        );

        if (!updatedOrder) {
          return errorResponse(
            "Unauthorized order update",
            `Unable to update order "${params.orderId}" for your account`,
            startTime
          );
        }

        let notificationSent = false;
        const buyerPubkey = order.buyer_pubkey;

        if (params.buyerPubkey && params.message) {
          try {
            const { generateSecretKey, finalizeEvent, getEventHash, nip44 } =
              await import("nostr-tools");
            const { getDefaultRelays, withBlastr } =
              await import("@/utils/nostr/nostr-helper-functions");

            const senderPubkey = signer.getPubKey();
            const defaultRelays = getDefaultRelays();
            // getDefaultRelays() always returns DEFAULT_SELLER_RELAYS (never
            // empty); never hardcode a fallback relay literal here.
            const relayHint: string = defaultRelays[0]!;

            const subjectMap: Record<string, string> = {
              confirmed: "order-info",
              shipped: "shipping-info",
              delivered: "order-completed",
              completed: "order-completed",
              cancelled: "order-info",
            };

            const innerTags: string[][] = [
              ["p", order.buyer_pubkey, relayHint],
              ["subject", subjectMap[params.status] || "order-info"],
              ["order", params.orderId],
              ["status", updatedOrder.order_status],
              ["b", order.buyer_pubkey],
            ];
            if (params.productAddress) {
              innerTags.push(["item", params.productAddress, "1"]);
            }

            const innerEvent = {
              pubkey: senderPubkey,
              created_at: Math.floor(Date.now() / 1000),
              content: params.message,
              kind: 14,
              tags: innerTags,
            };

            const innerEventForHash = { ...innerEvent, id: "", sig: "" };
            const innerEventId = getEventHash(innerEventForHash as any);
            const fullInnerEvent = { id: innerEventId, ...innerEvent };

            const randomPrivKey = generateSecretKey();

            const stringifiedInner = JSON.stringify(fullInnerEvent);
            const conversationKey = nip44.getConversationKey(
              randomPrivKey,
              buyerPubkey
            );
            const encryptedContent = nip44.encrypt(
              stringifiedInner,
              conversationKey
            );

            const now = Math.floor(Date.now() / 1000);
            const sealEvent = {
              created_at: now - Math.floor(Math.random() * 172800),
              kind: 13,
              tags: [],
              content: encryptedContent,
            };
            const signedSeal = finalizeEvent(sealEvent, randomPrivKey);

            const wrapPrivKey = generateSecretKey();
            const wrapConversationKey = nip44.getConversationKey(
              wrapPrivKey,
              buyerPubkey
            );
            const wrapContent = nip44.encrypt(
              JSON.stringify(signedSeal),
              wrapConversationKey
            );

            const wrapEvent = finalizeEvent(
              {
                created_at: now - Math.floor(Math.random() * 172800),
                kind: 1059,
                tags: [["p", buyerPubkey]],
                content: wrapContent,
              },
              wrapPrivKey
            );

            const relayManager = new McpRelayManager(withBlastr(defaultRelays));
            try {
              await cacheEvent(wrapEvent as any);
              await relayManager.publish(wrapEvent as any);
              notificationSent = true;
            } finally {
              relayManager.close();
            }
          } catch (dmError) {
            console.error("Failed to send status notification DM:", dmError);
          }
        }

        return successResponse(
          {
            orderId: params.orderId,
            status: updatedOrder.order_status,
            orderUpdated: true,
            notificationSent,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to update order status",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "list_messages",
    "Fetch and decrypt your incoming messages (NIP-17 gift-wrapped DMs). Returns decrypted message content, sender, subject, and read status. Use to check inquiries, order messages, address changes, and other DMs.",
    {
      unreadOnly: z
        .boolean()
        .optional()
        .describe("Only return unread messages (default false)"),
      subject: z
        .string()
        .optional()
        .describe(
          "Filter by subject tag: 'listing-inquiry', 'order-payment', 'order-info', 'address-change', 'shipping-info', 'order-completed', or any custom subject"
        ),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Max number of messages to return (default 20, max 100)"),
      senderPubkey: z
        .string()
        .optional()
        .describe("Filter by sender pubkey (hex format)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const { fetchAllMessagesFromDb } =
          await import("@/utils/db/db-service");

        const allMessages = await fetchAllMessagesFromDb(apiKey.pubkey);

        let filtered = allMessages;
        if (params.unreadOnly) {
          filtered = filtered.filter((m) => !m.is_read);
        }

        const limit = params.limit || 20;
        filtered = filtered.slice(0, limit * 3);

        const decryptedMessages: any[] = [];

        for (const msg of filtered) {
          if (decryptedMessages.length >= limit) break;

          try {
            const innerContent = signer.decrypt(msg.pubkey, msg.content);
            let sealEvent: any;
            try {
              sealEvent = JSON.parse(innerContent);
            } catch {
              continue;
            }

            if (!sealEvent || !sealEvent.content) continue;

            let innerMessage: any;
            try {
              const sealContent = signer.decrypt(
                sealEvent.pubkey,
                sealEvent.content
              );
              innerMessage = JSON.parse(sealContent);
            } catch {
              continue;
            }

            if (!innerMessage) continue;

            const tags = innerMessage.tags || [];
            const tagsMap = new Map<string, string>();
            for (const tag of tags) {
              if (tag.length >= 2) {
                tagsMap.set(tag[0], tag[1]);
              }
            }

            const msgSubject = tagsMap.get("subject") || "general";

            if (params.subject && msgSubject !== params.subject) continue;
            if (
              params.senderPubkey &&
              innerMessage.pubkey !== params.senderPubkey
            )
              continue;

            decryptedMessages.push({
              eventId: msg.id,
              senderPubkey: innerMessage.pubkey,
              content: innerMessage.content,
              subject: msgSubject,
              orderId: tagsMap.get("order") || null,
              productAddress: tagsMap.get("a") || null,
              address: tagsMap.get("address") || null,
              createdAt: innerMessage.created_at,
              isRead: msg.is_read,
            });
          } catch {
            continue;
          }
        }

        return successResponse(
          {
            messages: decryptedMessages,
            total: decryptedMessages.length,
            hasMore: filtered.length > limit,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list messages",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "mark_messages_read",
    "Mark specific messages as read by their event IDs.",
    {
      messageIds: z
        .array(z.string())
        .describe("Array of message event IDs to mark as read"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();

      try {
        // Scope to the key owner's messages: a full_access key must not flip
        // read-state on another seller's rows.
        const { markMessagesAsRead } = await import("@/utils/db/db-service");
        const markedRead = await markMessagesAsRead(
          params.messageIds,
          apiKey.pubkey
        );

        return successResponse(
          {
            markedRead,
            messageIds: params.messageIds,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to mark messages as read",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "set_relay_list",
    "Publish your relay list (kind 10002, NIP-65). Configures which relays you read from and write to.",
    {
      relays: z
        .array(
          z.object({
            url: z.string().describe("Relay WebSocket URL (wss://...)"),
            type: z
              .enum(["read", "write", "both"])
              .optional()
              .describe("Relay type: 'read', 'write', or 'both' (default)"),
          })
        )
        .describe("Array of relay configurations"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const tags: string[][] = [];
        for (const relay of params.relays) {
          if (relay.type === "read") {
            tags.push(["r", relay.url, "read"]);
          } else if (relay.type === "write") {
            tags.push(["r", relay.url, "write"]);
          } else {
            tags.push(["r", relay.url]);
          }
        }

        const eventTemplate: EventTemplate = {
          kind: 10002,
          created_at: Math.floor(Date.now() / 1000),
          tags,
          content: "",
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            relayCount: params.relays.length,
            relays: params.relays,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set relay list",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "set_blossom_servers",
    "Publish your Blossom media server list (kind 10063). Configures which servers to use for media uploads.",
    {
      servers: z.array(z.string()).describe("Array of Blossom server URLs"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const tags: string[][] = params.servers.map((s: string) => [
          "server",
          s,
        ]);

        const eventTemplate: EventTemplate = {
          kind: 10063,
          created_at: Math.floor(Date.now() / 1000),
          tags,
          content: "",
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            serverCount: params.servers.length,
            servers: params.servers,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set blossom servers",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "upload_media",
    "Upload media to a Blossom server. Creates a signed authorization event (kind 24242) and uploads the file. Returns the URL of the uploaded media.",
    {
      fileBase64: z.string().describe("Base64-encoded file content"),
      fileName: z.string().describe("File name with extension"),
      mimeType: z
        .string()
        .describe("MIME type of the file (e.g. 'image/jpeg', 'image/png')"),
      serverUrl: z
        .string()
        .optional()
        .describe(
          "Blossom server URL to upload to (default: https://cdn.nostrcheck.me)"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const fileBuffer = Buffer.from(params.fileBase64, "base64");
        const binaryData = new Uint8Array(
          fileBuffer.buffer as ArrayBuffer,
          fileBuffer.byteOffset,
          fileBuffer.byteLength
        );
        const { createHash: cryptoCreateHash } = await import("node:crypto");
        const hash = cryptoCreateHash("sha256")
          .update(binaryData)
          .digest("hex");

        const authEvent: EventTemplate = {
          kind: 24242,
          content: `Upload ${params.fileName}`,
          created_at: Math.floor(Date.now() / 1000),
          tags: [
            ["t", "upload"],
            ["x", hash],
            ["size", binaryData.length.toString()],
            [
              "expiration",
              Math.floor((Date.now() + 24 * 60 * 60 * 1000) / 1000).toString(),
            ],
          ],
        };

        const signedAuth = signer.sign(authEvent);
        const authBase64 = Buffer.from(JSON.stringify(signedAuth)).toString(
          "base64"
        );
        const authorization = `Nostr ${authBase64}`;

        const serverUrl = params.serverUrl || "https://cdn.nostrcheck.me";
        const uploadUrl = new URL("/upload", serverUrl);

        const uploadBody = new Blob([binaryData], {
          type: params.mimeType,
        });

        const response = await fetch(uploadUrl.toString(), {
          method: "PUT",
          body: uploadBody,
          headers: {
            authorization,
            "content-type": params.mimeType,
          },
        });

        if (!response.ok) {
          const errorText = await response.text();
          return errorResponse(
            "Upload failed",
            `Server responded with ${response.status}: ${errorText}`,
            startTime
          );
        }

        const result = await response.json();

        return successResponse(
          {
            url: result.url,
            sha256: result.sha256 || hash,
            size: result.size || binaryData.length,
            serverUrl,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to upload media",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "create_discount_code",
    "Create a discount code for your shop. Codes are percentage-based and can have optional expiration dates.",
    {
      code: z.string().describe("Discount code string (e.g. 'SUMMER20')"),
      discountPercentage: z
        .number()
        .min(0)
        .max(100)
        .describe("Discount percentage (0-100)"),
      expiration: z
        .number()
        .int()
        .min(0)
        .max(4102444800)
        .optional()
        .describe("Expiration as Unix timestamp (optional)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildDiscountCodeCreateProof({
              code: params.code,
              pubkey,
              discountPercentage: params.discountPercentage,
              expiration: params.expiration,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/db/discount-codes`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            code: params.code,
            pubkey,
            discountPercentage: params.discountPercentage,
            expiration: params.expiration,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to create discount code",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          {
            code: params.code,
            discountPercentage: params.discountPercentage,
            expiration: params.expiration,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to create discount code",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "delete_discount_code",
    "Delete one of your discount codes.",
    {
      code: z.string().describe("Discount code to delete"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildDiscountCodeDeleteProof({
              code: params.code,
              pubkey,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/db/discount-codes`, {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ code: params.code, pubkey }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to delete discount code",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse({ code: params.code, deleted: true }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to delete discount code",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "list_discount_codes",
    "List your shop's discount codes.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildDiscountCodesListProof(pubkey)
          )
        );
        const res = await fetch(
          `${baseUrl}/api/db/discount-codes?pubkey=${pubkey}`,
          {
            headers: {
              [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
            },
          }
        );
        const data = await res.json();
        return successResponse(
          {
            count: Array.isArray(data) ? data.length : 0,
            codes: data,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list discount codes",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "get_cashu_balance",
    "Check your Cashu wallet balance by querying stored proof events.",
    {
      mintUrl: z.string().optional().describe("Filter by specific mint URL"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const { fetchCachedEvents } = await import("@/utils/db/db-service");
        const pubkey = signer.getPubKey();
        const proofEvents = await fetchCachedEvents(7375);
        const myProofEvents = proofEvents.filter(
          (e: any) => e.pubkey === pubkey
        );

        let totalBalance = 0;
        const mintBalances: Record<string, number> = {};

        for (const event of myProofEvents) {
          try {
            const decryptedContent = signer.decrypt(pubkey, event.content);
            const parsed = JSON.parse(decryptedContent);
            const mintUrl = parsed.mint;
            const proofs = parsed.proofs || [];
            // Stored proofs may carry string amounts (Amount instances
            // serialize as strings in the kind-7375 JSON).
            const amount = sumProofAmounts(proofs);

            if (!params.mintUrl || mintUrl === params.mintUrl) {
              totalBalance += amount;
              mintBalances[mintUrl] = (mintBalances[mintUrl] || 0) + amount;
            }
          } catch {
            continue;
          }
        }

        return successResponse(
          {
            totalBalance,
            unit: "sats",
            mintBalances,
            proofEventCount: myProofEvents.length,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to get Cashu balance",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "receive_cashu_tokens",
    "Receive Cashu tokens and store them as a proof event (kind 7375). Publishes the encrypted proof event to your Nostr relays.",
    {
      token: z.string().describe("Serialized Cashu token string to receive"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        // Keyset-aware decode (v2 keyset IDs, Nutshell >= 0.20). The server
        // adapter routes the fallback keyset fetch through the SSRF guard
        // (public mints only).
        const { decodeTokenWithKeysets } =
          await import("@/utils/cashu/token-decode-server");
        const decoded = await decodeTokenWithKeysets(params.token);
        const mintUrl = decoded.mint;
        const proofs = decoded.proofs;
        // v4 decodes amounts as Amount instances — `sum + (p.amount || 0)`
        // string-concatenated them ("0100"), corrupting reported totals.
        const totalAmount = sumProofAmounts(proofs);

        const pubkey = signer.getPubKey();

        const proofData = JSON.stringify({
          mint: mintUrl,
          proofs,
        });
        const encryptedContent = signer.encrypt(pubkey, proofData);

        const { getDefaultRelays, withBlastr } =
          await import("@/utils/nostr/nostr-helper-functions");

        const relays = withBlastr(getDefaultRelays());
        const tags: string[][] = [["mint", mintUrl]];
        for (const relay of relays) {
          tags.push(["relay", relay]);
        }

        const eventTemplate: EventTemplate = {
          kind: 7375,
          created_at: Math.floor(Date.now() / 1000),
          tags,
          content: encryptedContent,
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);

        return successResponse(
          {
            eventId: signedEvent.id,
            amount: totalAmount,
            mint: mintUrl,
            proofCount: proofs.length,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to receive Cashu tokens",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "set_cashu_mints",
    "Configure your Cashu wallet mints by publishing a wallet configuration event (kind 17375).",
    {
      mints: z
        .array(z.string())
        .describe(
          "Array of Cashu mint URLs (e.g. ['https://mint.minibits.cash/Bitcoin'])"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const mintTags = params.mints.map((m: string) => ["mint", m]);
        const encryptedContent = signer.encrypt(
          pubkey,
          JSON.stringify(mintTags)
        );

        const { getDefaultRelays, withBlastr } =
          await import("@/utils/nostr/nostr-helper-functions");

        const relays = withBlastr(getDefaultRelays());
        const tags: string[][] = [["d", pubkey]];
        for (const relay of relays) {
          tags.push(["relay", relay]);
        }

        const eventTemplate: EventTemplate = {
          kind: 17375,
          created_at: Math.floor(Date.now() / 1000),
          tags,
          content: encryptedContent,
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);

        return successResponse(
          {
            eventId: signedEvent.id,
            mints: params.mints,
            mintCount: params.mints.length,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set Cashu mints",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  reg(
    "send_cashu_payment",
    "Send a Cashu payment by melting tokens to pay a Lightning invoice. Uses proofs from your stored Cashu wallet.",
    {
      invoice: z.string().describe("Lightning invoice (bolt11) to pay"),
      mintUrl: z
        .string()
        .optional()
        .describe(
          "Cashu mint URL to use for melting (default: https://mint.minibits.cash/Bitcoin)"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const mintUrl = params.mintUrl || "https://mint.minibits.cash/Bitcoin";
        // SSRF guard: the caller supplies mintUrl and the Cashu SDK fetches
        // it directly, so it must be https on a safe public hostname before
        // any request is made to it (same pre-check as pay_x402_request).
        const { parseHttpUrl, isSafePublicHostname } =
          await import("@/utils/url-safety");
        const mintParsed = parseHttpUrl(mintUrl);
        if (
          !mintParsed ||
          mintParsed.protocol !== "https:" ||
          !(await isSafePublicHostname(mintParsed.hostname))
        ) {
          return errorResponse(
            "Unsafe mint URL",
            "mintUrl must be an https:// URL on a public hostname.",
            startTime
          );
        }

        const {
          Mint: CashuMint,
          Wallet: CashuWallet,
          HttpResponseError,
          MintOperationError,
          JSONInt,
        } = await import("@cashu/cashu-ts");
        // SSRF guard for the SDK's own HTTP: every mint call is routed
        // through safeFetch, which re-resolves and pins the destination IP
        // per hop (DNS-rebinding safe) and never follows redirects into
        // unvalidated hosts. The pre-check above alone would be bypassable —
        // the SDK's fetch resolves DNS itself.
        const guardedMintRequest = createGuardedMintRequest({
          JSONInt,
          HttpResponseError,
          MintOperationError,
        });
        const mint = new CashuMint(mintUrl, {
          customRequest: guardedMintRequest,
        });
        const wallet = new CashuWallet(mint);
        await wallet.loadMint();

        const { fetchCachedEvents } = await import("@/utils/db/db-service");
        const pubkey = signer.getPubKey();
        const proofEvents = await fetchCachedEvents(7375);
        const myProofEvents = proofEvents.filter(
          (e: any) => e.pubkey === pubkey
        );

        const availableProofs: any[] = [];
        for (const event of myProofEvents) {
          try {
            const decryptedContent = signer.decrypt(pubkey, event.content);
            const parsed = JSON.parse(decryptedContent);
            if (parsed.mint === mintUrl && parsed.proofs) {
              availableProofs.push(...parsed.proofs);
            }
          } catch {
            continue;
          }
        }

        if (availableProofs.length === 0) {
          return errorResponse(
            "No available proofs",
            `No Cashu proofs found for mint ${mintUrl}`,
            startTime
          );
        }

        const { withMintRetry } =
          await import("@/utils/cashu/mint-retry-service");
        const { safeMeltProofs } =
          await import("@/utils/cashu/melt-retry-service");
        const meltQuote = await withMintRetry(
          () => wallet.createMeltQuoteBolt11(params.invoice),
          { maxAttempts: 4, perAttemptTimeoutMs: 15000, totalTimeoutMs: 60000 }
        );
        const totalNeeded =
          (meltQuote.amount as any).toNumber() +
          ((meltQuote.fee_reserve as any)?.toNumber?.() || 0);
        const totalAvailable = sumProofAmounts(availableProofs);

        if (totalAvailable < totalNeeded) {
          return errorResponse(
            "Insufficient balance",
            `Need ${totalNeeded} sats but only have ${totalAvailable} sats`,
            startTime
          );
        }

        const meltOutcome = await safeMeltProofs(
          wallet,
          meltQuote,
          availableProofs
        );
        if (meltOutcome.status !== "paid") {
          return errorResponse(
            meltOutcome.status === "pending"
              ? "Mint payment pending"
              : meltOutcome.status === "unknown"
                ? "Cashu payment outcome unknown"
                : "Cashu payment failed",
            meltOutcome.errorMessage ??
              `Mint reported melt status: ${meltOutcome.status}`,
            startTime
          );
        }

        return successResponse(
          {
            paid: true,
            amount: (meltQuote.amount as any).toNumber(),
            fee: (meltQuote.fee_reserve as any)?.toNumber?.() || 0,
            mintUrl,
            change: sumProofAmounts(meltOutcome.changeProofs),
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to send Cashu payment",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_seller_subscriptions",
    "List all subscriptions to your products. Shows subscriber details, frequency, status, pricing, and shipping info for each subscription.",
    {
      status: z
        .string()
        .optional()
        .describe(
          "Filter by subscription status: 'active', 'paused', or 'canceled'"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        let subscriptions = await getSubscriptionsBySellerPubkey(pubkey);

        if (params.status) {
          subscriptions = subscriptions.filter(
            (s: any) => s.status === params.status
          );
        }

        return successResponse(
          {
            count: subscriptions.length,
            subscriptions: subscriptions.map((s: any) => ({
              id: s.id,
              stripeSubscriptionId: s.stripe_subscription_id,
              buyerEmail: s.buyer_email,
              buyerPubkey: s.buyer_pubkey,
              productEventId: s.product_event_id,
              quantity: s.quantity,
              variantInfo: s.variant_info,
              frequency: s.frequency,
              discountPercent: s.discount_percent,
              basePrice: s.base_price,
              subscriptionPrice: s.subscription_price,
              currency: s.currency,
              shippingAddress: s.shipping_address,
              status: s.status,
              nextBillingDate: s.next_billing_date,
              nextShippingDate: s.next_shipping_date,
              createdAt: s.created_at,
              updatedAt: s.updated_at,
            })),
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list seller subscriptions",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "set_notification_email",
    "Set or update the notification email for order updates, subscription reminders, etc. Supports both buyer and seller roles.",
    {
      email: z.string().describe("Email address for notifications"),
      role: z
        .enum(["buyer", "seller"])
        .describe("Role for the notification email (buyer or seller)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          createSellerActionAuthEventTemplate(
            pubkey,
            "notification-email-write"
          )
        );
        const response = await fetch(
          `${baseUrl}/api/email/notification-email`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: params.email,
              role: params.role,
              pubkey,
              signedEvent,
            }),
          }
        );

        const data = await response.json();
        if (!response.ok) {
          return errorResponse(
            "Failed to set notification email",
            data.error || "Unknown error",
            startTime
          );
        }

        return successResponse(
          {
            email: params.email,
            role: params.role,
            pubkey,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set notification email",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "get_notification_email",
    "Retrieve the notification email configured for a given pubkey and role (buyer or seller).",
    {
      role: z
        .enum(["buyer", "seller"])
        .optional()
        .describe(
          "Role to query (buyer or seller). Defaults to checking both."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          createSellerActionAuthEventTemplate(pubkey, "notification-email-read")
        );
        const response = await fetch(
          `${baseUrl}/api/email/notification-email/read`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              pubkey,
              role: params.role,
              signedEvent,
            }),
          }
        );

        const data = await response.json();
        if (!response.ok) {
          return errorResponse(
            "Failed to get notification email",
            data.error || "Unknown error",
            startTime
          );
        }

        return successResponse(
          {
            email: data.email,
            pubkey,
            role: params.role || "any",
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to get notification email",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "create_email_flow",
    "Create an automated email flow (welcome series, abandoned cart, post-purchase, or winback). Optionally include default template steps or provide custom steps.",
    {
      name: z.string().describe("Name for the email flow"),
      flow_type: z
        .enum(["welcome_series", "abandoned_cart", "post_purchase", "winback"])
        .describe("Type of email flow"),
      from_name: z
        .string()
        .optional()
        .describe(
          "Custom sender display name for emails sent from this flow (e.g. 'Fresh Farm Dairy')"
        ),
      reply_to: z
        .string()
        .optional()
        .describe(
          "Custom reply-to email address for emails sent from this flow"
        ),
      use_defaults: z
        .boolean()
        .optional()
        .describe(
          "Whether to populate the flow with default template steps (default true)"
        ),
      steps: z
        .array(
          z.object({
            step_order: z
              .number()
              .int()
              .min(1)
              .max(1000)
              .describe("Order of the step (1-based)"),
            subject: z
              .string()
              .describe(
                "Email subject line (supports merge tags like {{shop_name}}, {{buyer_name}})"
              ),
            body_html: z
              .string()
              .describe("Email body HTML (supports merge tags)"),
            delay_hours: z
              .number()
              .min(0)
              .max(87600)
              .describe("Hours to delay after enrollment or previous step"),
          })
        )
        .optional()
        .describe("Custom steps to add to the flow (overrides use_defaults)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const flow = await createEmailFlow({
          seller_pubkey: pubkey,
          name: params.name,
          flow_type: params.flow_type,
        });

        if (params.from_name || params.reply_to) {
          await updateEmailFlow(flow.id, {
            from_name: params.from_name || null,
            reply_to: params.reply_to || null,
          });
        }

        let stepsCreated = 0;

        if (params.steps && params.steps.length > 0) {
          for (const step of params.steps) {
            await createFlowStep({
              flow_id: flow.id,
              step_order: step.step_order,
              subject: step.subject,
              body_html: step.body_html,
              delay_hours: step.delay_hours,
            });
            stepsCreated++;
          }
        } else if (params.use_defaults !== false) {
          const defaultSteps = getDefaultFlowSteps(params.flow_type);
          for (const step of defaultSteps) {
            await createFlowStep({
              flow_id: flow.id,
              step_order: step.step_order,
              subject: step.subject,
              body_html: step.body_html,
              delay_hours: step.delay_hours,
            });
            stepsCreated++;
          }
        }

        return successResponse(
          {
            flow,
            stepsCreated,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to create email flow",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_email_flows",
    "List all email flows for your shop. Returns flow definitions with their type, status, and metadata.",
    {},
    async () => {
      const startTime = Date.now();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const flows = await getEmailFlows(pubkey);

        return successResponse(
          {
            flows,
            total: flows.length,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list email flows",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "update_email_flow",
    "Update an email flow's name, sender settings, steps, or any combination. Can add, update, or remove individual steps.",
    {
      flow_id: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("The ID of the flow to update"),
      name: z.string().optional().describe("Updated flow name"),
      from_name: z
        .string()
        .optional()
        .describe("Custom sender display name (set to empty string to clear)"),
      reply_to: z
        .string()
        .optional()
        .describe(
          "Custom reply-to email address (set to empty string to clear)"
        ),
      steps: z
        .array(
          z.object({
            id: z
              .number()
              .int()
              .min(1)
              .max(2147483647)
              .optional()
              .describe("Step ID (omit to create a new step)"),
            step_order: z
              .number()
              .int()
              .min(1)
              .max(1000)
              .describe("Order of the step (1-based)"),
            subject: z.string().describe("Email subject line"),
            body_html: z.string().describe("Email body HTML"),
            delay_hours: z
              .number()
              .min(0)
              .max(87600)
              .describe("Hours to delay"),
            delete: z
              .boolean()
              .optional()
              .describe("Set to true to delete this step (requires id)"),
          })
        )
        .optional()
        .describe("Steps to add, update, or delete"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const flow = await getEmailFlow(params.flow_id);
        if (!flow) {
          return errorResponse(
            "Flow not found",
            `No flow found with ID ${params.flow_id}`,
            startTime
          );
        }
        if (flow.seller_pubkey !== pubkey) {
          return errorResponse(
            "Not authorized",
            "You do not own this flow",
            startTime
          );
        }

        const updateData: any = {};
        if (params.name !== undefined) updateData.name = params.name;
        if (params.from_name !== undefined)
          updateData.from_name = params.from_name || null;
        if (params.reply_to !== undefined)
          updateData.reply_to = params.reply_to || null;
        if (Object.keys(updateData).length > 0) {
          await updateEmailFlow(params.flow_id, updateData);
        }

        let stepsUpdated = 0;
        let stepsCreated = 0;
        let stepsDeleted = 0;

        if (params.steps) {
          const existingSteps = await getFlowSteps(params.flow_id);
          const existingStepIds = new Set(existingSteps.map((s) => s.id));

          for (const step of params.steps) {
            if (step.id && !existingStepIds.has(step.id)) {
              continue;
            }
            if (step.delete && step.id) {
              await deleteFlowStep(step.id);
              stepsDeleted++;
            } else if (step.id) {
              await updateFlowStep(step.id, {
                step_order: step.step_order,
                subject: step.subject,
                body_html: step.body_html,
                delay_hours: step.delay_hours,
              });
              stepsUpdated++;
            } else {
              await createFlowStep({
                flow_id: params.flow_id,
                step_order: step.step_order,
                subject: step.subject,
                body_html: step.body_html,
                delay_hours: step.delay_hours,
              });
              stepsCreated++;
            }
          }
        }

        const updatedFlow = await getEmailFlow(params.flow_id);
        const updatedSteps = await getFlowSteps(params.flow_id);

        return successResponse(
          {
            flow: updatedFlow,
            steps: updatedSteps,
            stepsCreated,
            stepsUpdated,
            stepsDeleted,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to update email flow",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "delete_email_flow",
    "Delete an email flow and all its steps, enrollments, and executions.",
    {
      flow_id: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("The ID of the flow to delete"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const flow = await getEmailFlow(params.flow_id);
        if (!flow) {
          return errorResponse(
            "Flow not found",
            `No flow found with ID ${params.flow_id}`,
            startTime
          );
        }
        if (flow.seller_pubkey !== pubkey) {
          return errorResponse(
            "Not authorized",
            "You do not own this flow",
            startTime
          );
        }

        await deleteEmailFlow(params.flow_id);

        return successResponse(
          {
            deletedFlowId: params.flow_id,
            deletedFlowName: flow.name,
            deletedFlowType: flow.flow_type,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to delete email flow",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "toggle_email_flow",
    "Activate or pause an email flow. Active flows will process enrollments and send emails. Paused flows stop sending.",
    {
      flow_id: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("The ID of the flow to toggle"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const flow = await getEmailFlow(params.flow_id);
        if (!flow) {
          return errorResponse(
            "Flow not found",
            `No flow found with ID ${params.flow_id}`,
            startTime
          );
        }
        if (flow.seller_pubkey !== pubkey) {
          return errorResponse(
            "Not authorized",
            "You do not own this flow",
            startTime
          );
        }

        const newStatus = flow.status === "active" ? "paused" : "active";
        const updated = await updateEmailFlow(params.flow_id, {
          status: newStatus,
        });

        return successResponse(
          {
            flow: updated,
            previousStatus: flow.status,
            newStatus,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to toggle email flow",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "get_email_flow_stats",
    "Get enrollment and send statistics for an email flow, including total enrollments, active/completed/cancelled counts, and per-step send/fail/pending counts.",
    {
      flow_id: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("The ID of the flow to get stats for"),
    },
    async (params) => {
      const startTime = Date.now();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const flow = await getEmailFlow(params.flow_id);
        if (!flow) {
          return errorResponse(
            "Flow not found",
            `No flow found with ID ${params.flow_id}`,
            startTime
          );
        }
        if (flow.seller_pubkey !== pubkey) {
          return errorResponse(
            "Not authorized",
            "You do not own this flow",
            startTime
          );
        }

        const enrollments = await getFlowEnrollments(params.flow_id);
        const steps = await getFlowSteps(params.flow_id);

        const enrollmentStats = {
          total: enrollments.length,
          active: enrollments.filter((e) => e.status === "active").length,
          completed: enrollments.filter((e) => e.status === "completed").length,
          cancelled: enrollments.filter((e) => e.status === "cancelled").length,
        };

        const dbPool = getDbPool();
        let client;
        let stepStats: any[] = [];

        try {
          client = await dbPool.connect();
          for (const step of steps) {
            const result = await client.query(
              `SELECT 
                COUNT(*) FILTER (WHERE status = 'sent') as sent,
                COUNT(*) FILTER (WHERE status = 'failed') as failed,
                COUNT(*) FILTER (WHERE status = 'pending') as pending,
                COUNT(*) FILTER (WHERE status = 'skipped') as skipped,
                COUNT(*) as total
              FROM email_flow_executions WHERE step_id = $1`,
              [step.id]
            );
            const row = result.rows[0] || {};
            stepStats.push({
              step_id: step.id,
              step_order: step.step_order,
              subject: step.subject,
              delay_hours: step.delay_hours,
              sent: parseInt(row.sent || "0"),
              failed: parseInt(row.failed || "0"),
              pending: parseInt(row.pending || "0"),
              skipped: parseInt(row.skipped || "0"),
              total: parseInt(row.total || "0"),
            });
          }
        } finally {
          if (client) client.release();
        }

        return successResponse(
          {
            flow: {
              id: flow.id,
              name: flow.name,
              flow_type: flow.flow_type,
              status: flow.status,
            },
            enrollments: enrollmentStats,
            steps: stepStats,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to get email flow stats",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  const DOMAIN_CNAME_TARGET = customDomainCnameTarget();
  // The pre-rebrand replit.app host stays accepted: existing sellers already
  // CNAME to it and it still resolves to the deployment.
  const VALID_DOMAIN_TARGETS = [
    SITE_HOST,
    DOMAIN_CNAME_TARGET,
    "milk-market.replit.app",
    "cname.vercel-dns.com",
  ];

  registerTool(
    server,
    "manage_custom_domain",
    "Register, verify, get, or delete a custom domain for your storefront. You must have a shop slug set up first. After registering, add a CNAME record pointing your domain to the deployment host shown after registering, then use the 'verify' action to check DNS propagation.",
    {
      action: z
        .enum(["register", "get", "verify", "delete"])
        .describe(
          "Action to perform: 'register' to set a custom domain, 'get' to check current domain status, 'verify' to check DNS and mark as verified, 'delete' to remove the custom domain"
        ),
      domain: z
        .string()
        .optional()
        .describe(
          "The custom domain to register (e.g. 'shop.example.com'). Required for 'register' action."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const dbPool = getDbPool();

        if (params.action === "register") {
          if (!params.domain) {
            return errorResponse(
              "Domain is required for register action",
              "Provide a domain parameter",
              startTime
            );
          }

          const cleanDomain = params.domain.toLowerCase().trim();

          const slugResult = await dbPool.query(
            "SELECT slug FROM shop_slugs WHERE pubkey = $1",
            [pubkey]
          );
          if (slugResult.rows.length === 0) {
            return errorResponse(
              "You must set up a shop slug first",
              "Use register_shop_slug to create a slug before adding a custom domain",
              startTime
            );
          }

          const result = await dbPool.query(
            `INSERT INTO custom_domains (pubkey, domain, shop_slug, verified, verified_at)
             VALUES ($1, $2, $3, false, NOW())
             ON CONFLICT (domain) DO UPDATE
               SET shop_slug = EXCLUDED.shop_slug,
                   verified_at = NOW()
             WHERE custom_domains.pubkey = EXCLUDED.pubkey`,
            [pubkey, cleanDomain, slugResult.rows[0].slug]
          );
          if (result.rowCount === 0) {
            return errorResponse(
              "Domain already registered",
              `Domain ${cleanDomain} is already registered to another account.`,
              startTime
            );
          }

          const vercelState = vercelCustomDomainsEnabled()
            ? await attachDomainOnVercel(pubkey, cleanDomain, true)
            : null;

          return successResponse(
            {
              domain: cleanDomain,
              verified: Boolean(vercelState?.verified),
              providerStatus: vercelState
                ? vercelState.verified
                  ? "verified"
                  : "pending"
                : null,
              instructions: vercelState
                ? vercelState.records
                : {
                    type: "CNAME",
                    host: cleanDomain,
                    value: DOMAIN_CNAME_TARGET,
                    note: `Add a CNAME record pointing your domain to ${DOMAIN_CNAME_TARGET}. Verification may take up to 48 hours after DNS propagation.`,
                  },
              providerError: vercelState?.error || null,
            },
            startTime
          );
        }

        if (params.action === "get") {
          const result = await dbPool.query(
            "SELECT domain, verified, created_at FROM custom_domains WHERE pubkey = $1",
            [pubkey]
          );
          if (result.rows.length === 0) {
            return successResponse(
              { customDomain: null, message: "No custom domain configured" },
              startTime
            );
          }
          return successResponse({ customDomain: result.rows[0] }, startTime);
        }

        if (params.action === "verify") {
          const result = await dbPool.query(
            "SELECT domain FROM custom_domains WHERE pubkey = $1",
            [pubkey]
          );
          if (result.rows.length === 0) {
            return errorResponse(
              "No custom domain found",
              "Register a domain first using the 'register' action",
              startTime
            );
          }

          const domain = result.rows[0].domain;
          if (vercelCustomDomainsEnabled()) {
            const state = await checkDomainOnVercel(pubkey, domain);
            return successResponse(
              {
                domain,
                verified: Boolean(state?.verified && !state.misconfigured),
                providerStatus: state?.verified ? "verified" : "pending",
                records: state?.records || [],
                message:
                  state?.error ||
                  (state?.verified
                    ? "Domain verified successfully!"
                    : "DNS is not verified yet."),
              },
              startTime
            );
          }
          let verified = false;

          try {
            const cnameRecords = await resolveCname(domain);
            verified = cnameRecords.some((record: string) =>
              VALID_DOMAIN_TARGETS.some((target) =>
                record.toLowerCase().endsWith(target.toLowerCase())
              )
            );
          } catch {
            try {
              const siteHostIps = await resolve4(SITE_HOST);
              const domainIps = await resolve4(domain);
              verified = domainIps.some((ip: string) =>
                siteHostIps.includes(ip)
              );
            } catch {
              verified = false;
            }
          }

          if (verified) {
            await dbPool.query(
              "UPDATE custom_domains SET verified = true, updated_at = NOW() WHERE pubkey = $1",
              [pubkey]
            );
          }

          return successResponse(
            {
              domain,
              verified,
              message: verified
                ? "Domain verified successfully!"
                : "DNS records not found yet. Make sure your CNAME record points to the deployment host and wait for DNS propagation (can take up to 48 hours).",
            },
            startTime
          );
        }

        if (params.action === "delete") {
          const existing = await dbPool.query(
            "SELECT domain FROM custom_domains WHERE pubkey = $1",
            [pubkey]
          );
          if (existing.rows[0]?.domain) {
            await detachDomainOnVercel(existing.rows[0].domain);
          }
          await dbPool.query("DELETE FROM custom_domains WHERE pubkey = $1", [
            pubkey,
          ]);
          return successResponse(
            { message: "Custom domain removed" },
            startTime
          );
        }

        return errorResponse(
          "Invalid action",
          "Use register, get, verify, or delete",
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to manage custom domain",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "set_storefront_policies",
    "Set or update storefront policies (return & refund, terms of service, privacy, cancellation). Each policy can be enabled/disabled and has markdown content. This merges with your existing shop profile; only specified policies are changed.",
    {
      returnPolicy: z
        .object({
          enabled: z
            .boolean()
            .describe("Whether this policy page is visible on the storefront"),
          content: z
            .string()
            .describe("Markdown content for the return & refund policy"),
        })
        .optional()
        .describe("Return & refund policy"),
      termsOfService: z
        .object({
          enabled: z
            .boolean()
            .describe("Whether this policy page is visible on the storefront"),
          content: z
            .string()
            .describe("Markdown content for the terms of service"),
        })
        .optional()
        .describe("Terms of service"),
      privacyPolicy: z
        .object({
          enabled: z
            .boolean()
            .describe("Whether this policy page is visible on the storefront"),
          content: z
            .string()
            .describe("Markdown content for the privacy policy"),
        })
        .optional()
        .describe("Privacy policy"),
      cancellationPolicy: z
        .object({
          enabled: z
            .boolean()
            .describe("Whether this policy page is visible on the storefront"),
          content: z
            .string()
            .describe("Markdown content for the cancellation policy"),
        })
        .optional()
        .describe("Cancellation policy"),
      useDefaults: z
        .boolean()
        .optional()
        .describe(
          "If true, generate and apply default policies for all policy types not explicitly provided. Requires a shop name to be set."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const profileEvents = await fetchAllProfilesFromDb();
        const existingProfile = profileEvents
          .filter((e) => e.kind === 30019 && e.pubkey === pubkey)
          .sort((a, b) => b.created_at - a.created_at)[0];

        let content: Record<string, any> = {};
        if (existingProfile) {
          try {
            content = JSON.parse(existingProfile.content);
          } catch {}
        }

        if (!content.storefront) content.storefront = {};
        if (!content.storefront.footer) content.storefront.footer = {};

        const existingPolicies = content.storefront.footer.policies || {};
        const newPolicies: Record<string, any> = { ...existingPolicies };

        if (params.returnPolicy) newPolicies.returnPolicy = params.returnPolicy;
        if (params.termsOfService)
          newPolicies.termsOfService = params.termsOfService;
        if (params.privacyPolicy)
          newPolicies.privacyPolicy = params.privacyPolicy;
        if (params.cancellationPolicy)
          newPolicies.cancellationPolicy = params.cancellationPolicy;

        if (params.useDefaults) {
          const shopName = content.name || "this shop";
          const { getDefaultPolicies } =
            await import("@/utils/storefront-policies");
          const defaults = getDefaultPolicies(shopName);
          if (!params.returnPolicy && !existingPolicies.returnPolicy)
            newPolicies.returnPolicy = defaults.returnPolicy;
          if (!params.termsOfService && !existingPolicies.termsOfService)
            newPolicies.termsOfService = defaults.termsOfService;
          if (!params.privacyPolicy && !existingPolicies.privacyPolicy)
            newPolicies.privacyPolicy = defaults.privacyPolicy;
          if (
            !params.cancellationPolicy &&
            !existingPolicies.cancellationPolicy
          )
            newPolicies.cancellationPolicy = defaults.cancellationPolicy;
        }

        content.storefront.footer.policies = newPolicies;

        const eventTemplate: EventTemplate = {
          created_at: Math.floor(Date.now() / 1000),
          content: JSON.stringify(content),
          kind: 30019,
          tags: [["d", pubkey]],
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            policies: newPolicies,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set storefront policies",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "set_email_popup",
    "Configure the email popup for your storefront. When enabled, visitors see a popup offering a discount in exchange for their email address. This merges with your existing popup config: fields you omit are preserved, including styling (background image/colors) and any interactive flow steps set in the dashboard. Use get_email_popup first to inspect the current config before changing it.",
    emailPopupToolSchema,
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      // Mirror the popup-capture validation (pages/api/storefront/popup-capture.ts)
      // so MCP can't save a welcome-code config buyers cannot redeem.
      if (
        params.shippingDiscountType === "percent" &&
        params.shippingDiscountValue !== undefined &&
        (params.shippingDiscountValue <= 0 ||
          params.shippingDiscountValue > 100)
      ) {
        return errorResponse(
          "Invalid email popup config",
          "Percent shipping discount must be between 1 and 100",
          startTime
        );
      }
      if (
        params.shippingDiscountType === "fixed" &&
        params.shippingDiscountValue !== undefined &&
        params.shippingDiscountValue <= 0
      ) {
        return errorResponse(
          "Invalid email popup config",
          "Fixed shipping discount must be greater than 0",
          startTime
        );
      }
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const profileEvents = await fetchAllProfilesFromDb();
        const existingProfile = profileEvents
          .filter((e) => e.kind === 30019 && e.pubkey === pubkey)
          .sort((a, b) => b.created_at - a.created_at)[0];

        let content: Record<string, any> = {};
        if (existingProfile) {
          try {
            content = JSON.parse(existingProfile.content);
          } catch {}
        }

        if (!content.storefront) content.storefront = {};

        const existingPopup =
          content.storefront.emailPopup &&
          typeof content.storefront.emailPopup === "object"
            ? content.storefront.emailPopup
            : {};

        const emailPopup: Record<string, any> = {
          ...existingPopup,
          enabled: params.enabled,
          discountPercentage: params.discountPercentage,
        };
        if (params.displayMode !== undefined)
          emailPopup.displayMode = params.displayMode;
        if (params.headline !== undefined)
          emailPopup.headline = params.headline;
        if (params.subtext !== undefined) emailPopup.subtext = params.subtext;
        if (params.collectPhone !== undefined)
          emailPopup.collectPhone = params.collectPhone;
        if (params.requirePhone !== undefined)
          emailPopup.requirePhone = params.requirePhone;
        if (params.buttonText !== undefined)
          emailPopup.buttonText = params.buttonText;
        if (params.successMessage !== undefined)
          emailPopup.successMessage = params.successMessage;
        if (params.shippingDiscountType !== undefined)
          emailPopup.shippingDiscountType = params.shippingDiscountType;
        if (params.shippingDiscountValue !== undefined)
          emailPopup.shippingDiscountValue = params.shippingDiscountValue;
        if (params.style !== undefined) emailPopup.style = params.style;
        if (params.flowSteps !== undefined)
          emailPopup.flowSteps = params.flowSteps;

        content.storefront.emailPopup = emailPopup;

        const eventTemplate: EventTemplate = {
          created_at: Math.floor(Date.now() / 1000),
          content: JSON.stringify(content),
          kind: 30019,
          tags: [["d", pubkey]],
        };

        const signedEvent = await signAndPublishEvent(signer, eventTemplate);
        await cacheEvent(signedEvent).catch(console.error);

        return successResponse(
          {
            eventId: signedEvent.id,
            pubkey: signedEvent.pubkey,
            emailPopup,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to set email popup",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "get_email_popup",
    "Get the current email popup configuration for your storefront (enabled state, discount, headline, styling, flow steps, shipping discount). Use this before set_email_popup to read-modify-write deliberately instead of relying on merge behavior.",
    {},
    async () => {
      const startTime = Date.now();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();

        const profileEvents = await fetchAllProfilesFromDb();
        const existingProfile = profileEvents
          .filter((e) => e.kind === 30019 && e.pubkey === pubkey)
          .sort((a, b) => b.created_at - a.created_at)[0];

        let content: Record<string, any> = {};
        if (existingProfile) {
          try {
            content = JSON.parse(existingProfile.content);
          } catch {}
        }

        const emailPopup =
          content.storefront?.emailPopup &&
          typeof content.storefront.emailPopup === "object"
            ? content.storefront.emailPopup
            : null;

        return successResponse(
          {
            pubkey,
            configured: emailPopup !== null,
            emailPopup,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to get email popup",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_email_captures",
    "List all emails captured from the storefront email popup. Returns subscriber emails, phone numbers, discount codes issued, and capture timestamps.",
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Maximum number of results to return (default: 50, max 500)"),
      offset: z
        .number()
        .int()
        .min(0)
        .max(10000000)
        .optional()
        .describe("Number of results to skip for pagination (default: 0)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const dbPool = getDbPool();
        const limit = params.limit || 50;
        const offset = params.offset || 0;

        const countResult = await dbPool.query(
          "SELECT COUNT(*) FROM popup_email_captures WHERE seller_pubkey = $1",
          [pubkey]
        );
        const totalCount = parseInt(countResult.rows[0].count);

        const result = await dbPool.query(
          `SELECT email, phone, discount_code, discount_percentage, created_at
           FROM popup_email_captures
           WHERE seller_pubkey = $1
           ORDER BY created_at DESC
           LIMIT $2 OFFSET $3`,
          [pubkey, limit, offset]
        );

        return successResponse(
          {
            captures: result.rows,
            pagination: {
              total: totalCount,
              limit,
              offset,
              hasMore: offset + limit < totalCount,
            },
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list email captures",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_affiliates",
    "List all affiliates (referral partners) registered to your shop.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(buildAffiliatesListProof(pubkey))
        );
        const res = await fetch(
          `${baseUrl}/api/affiliates/manage?pubkey=${pubkey}`,
          {
            headers: { [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent) },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to list affiliates",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { count: Array.isArray(data) ? data.length : 0, affiliates: data },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list affiliates",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "create_affiliate",
    "Register a new affiliate (referral partner) for your shop. Returns the created record including a unique invite_token the affiliate uses to claim their account.",
    {
      name: z.string().describe("Affiliate display name"),
      email: z.string().optional().describe("Contact email (optional)"),
      lightningAddress: z
        .string()
        .optional()
        .describe("Lightning address for payouts (optional)"),
      stripeAccountId: z
        .string()
        .optional()
        .describe("Stripe Connect account id for payouts (optional)"),
      notes: z.string().optional().describe("Internal notes (optional)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateCreateProof({ pubkey, name: params.name })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/manage`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ pubkey, ...params }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to create affiliate",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse({ affiliate: data }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to create affiliate",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "update_affiliate",
    "Update an existing affiliate's metadata (name, email, payout details, notes).",
    {
      affiliateId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate id to update"),
      name: z.string().optional(),
      email: z.string().optional(),
      lightningAddress: z.string().optional(),
      stripeAccountId: z.string().optional(),
      notes: z.string().optional(),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateUpdateProof({
              pubkey,
              affiliateId: params.affiliateId,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/manage`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ pubkey, ...params }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to update affiliate",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse({ affiliate: data }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to update affiliate",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "delete_affiliate",
    "Delete an affiliate. Fails with a 409 if the affiliate has an unsettled balance unless `force` is true.",
    {
      affiliateId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate id to delete"),
      force: z
        .boolean()
        .optional()
        .describe("Force delete even if there is an unsettled balance"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateDeleteProof({
              pubkey,
              affiliateId: params.affiliateId,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/manage`, {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            pubkey,
            affiliateId: params.affiliateId,
            force: params.force ?? false,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to delete affiliate",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { affiliateId: params.affiliateId, deleted: true },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to delete affiliate",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "regenerate_affiliate_invite_token",
    "Rotate the invite token for an affiliate. Useful if the previous link was leaked or needs to be reissued.",
    {
      affiliateId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate id"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateUpdateProof({
              pubkey,
              affiliateId: params.affiliateId,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/manage`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            pubkey,
            affiliateId: params.affiliateId,
            action: "regenerate-invite-token",
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to regenerate invite token",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { affiliateId: params.affiliateId, inviteToken: data.invite_token },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to regenerate invite token",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "set_affiliate_payouts_enabled",
    "Enable or disable automated payouts for a specific affiliate.",
    {
      affiliateId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate id"),
      enabled: z.boolean().describe("Whether automated payouts are enabled"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateUpdateProof({
              pubkey,
              affiliateId: params.affiliateId,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/manage`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            pubkey,
            affiliateId: params.affiliateId,
            action: "set-payouts-enabled",
            enabled: params.enabled,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to update payouts setting",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse({ affiliate: data }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to update payouts setting",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_affiliate_codes",
    "List all affiliate codes registered across your affiliates.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateCodesListProof(pubkey)
          )
        );
        const res = await fetch(
          `${baseUrl}/api/affiliates/codes?pubkey=${pubkey}`,
          {
            headers: { [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent) },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to list affiliate codes",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { count: Array.isArray(data) ? data.length : 0, codes: data },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list affiliate codes",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "create_affiliate_code",
    "Create an affiliate (referral) code linked to one of your affiliates. The code is normalized to uppercase server-side.",
    {
      affiliateId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate id this code belongs to"),
      code: z.string().describe("Code string (e.g. 'ALICE10')"),
      rebateType: z
        .enum(["percent", "fixed"])
        .describe("How the affiliate's rebate is computed"),
      rebateValue: z
        .number()
        .min(0)
        .max(9999999999.99)
        .describe(
          "Rebate value: percent (0-100) for 'percent', smallest currency unit for 'fixed'"
        ),
      buyerDiscountType: z
        .enum(["percent", "fixed"])
        .optional()
        .describe("Buyer-facing discount type (default 'percent')"),
      buyerDiscountValue: z
        .number()
        .min(0)
        .max(9999999999.99)
        .optional()
        .describe("Buyer-facing discount value (default 0)"),
      currency: z
        .string()
        .optional()
        .describe("Currency code for fixed amounts (e.g. 'USD', 'SAT')"),
      payoutSchedule: z
        .enum(["weekly", "biweekly", "monthly"])
        .optional()
        .describe("Cadence for automated payouts (default 'monthly')"),
      expiration: z
        .number()
        .int()
        .min(0)
        .max(4102444800)
        .optional()
        .describe("Expiration as Unix timestamp (optional)"),
      maxUses: z
        .number()
        .int()
        .min(1)
        .max(1000000)
        .optional()
        .describe("Maximum number of uses before deactivation (optional)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const valueError =
        affiliatePercentError(
          "rebateValue",
          params.rebateType,
          params.rebateValue
        ) ||
        affiliatePercentError(
          "buyerDiscountValue",
          params.buyerDiscountType ?? "percent",
          params.buyerDiscountValue
        );
      if (valueError) {
        return errorResponse(
          "Invalid affiliate code value",
          valueError,
          startTime
        );
      }
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const normalizedCode = params.code.trim().toUpperCase();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateCodeCreateProof({
              pubkey,
              affiliateId: params.affiliateId,
              code: normalizedCode,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/codes`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ pubkey, ...params, code: normalizedCode }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to create affiliate code",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse({ code: data }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to create affiliate code",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "update_affiliate_code",
    "Update an affiliate code's settings (active state, limits, expiration, etc).",
    {
      codeId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate code id"),
      isActive: z.boolean().optional(),
      maxUses: z.number().int().min(1).max(1000000).optional(),
      expiration: z.number().int().min(0).max(4102444800).optional(),
      rebateType: z.enum(["percent", "fixed"]).optional(),
      rebateValue: z.number().min(0).max(9999999999.99).optional(),
      buyerDiscountType: z.enum(["percent", "fixed"]).optional(),
      buyerDiscountValue: z.number().min(0).max(9999999999.99).optional(),
      payoutSchedule: z.enum(["weekly", "biweekly", "monthly"]).optional(),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      // Percent caps are only enforceable when the type travels with the
      // value in the same update; a bare value keeps the code's stored type.
      const valueError =
        affiliatePercentError(
          "rebateValue",
          params.rebateType,
          params.rebateValue
        ) ||
        affiliatePercentError(
          "buyerDiscountValue",
          params.buyerDiscountType,
          params.buyerDiscountValue
        );
      if (valueError) {
        return errorResponse(
          "Invalid affiliate code value",
          valueError,
          startTime
        );
      }
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateCodeUpdateProof({ pubkey, codeId: params.codeId })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/codes`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ pubkey, ...params }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to update affiliate code",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse({ code: data }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to update affiliate code",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "delete_affiliate_code",
    "Delete an affiliate code.",
    {
      codeId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate code id to delete"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateCodeDeleteProof({ pubkey, codeId: params.codeId })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/codes`, {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ pubkey, codeId: params.codeId }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to delete affiliate code",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { codeId: params.codeId, deleted: true },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to delete affiliate code",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_affiliate_payouts",
    "Fetch payout balances, historical payouts, and referral records for your affiliates.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliatePayoutsListProof(pubkey)
          )
        );
        const res = await fetch(
          `${baseUrl}/api/affiliates/payouts?pubkey=${pubkey}`,
          {
            headers: { [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent) },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to list affiliate payouts",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to list affiliate payouts",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "mark_affiliate_paid",
    "Manually mark an affiliate's pending balance as settled out-of-band (cash, off-platform transfer, etc). Settles the entire bundle for the given currency.",
    {
      affiliateId: z
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .describe("Affiliate id"),
      amountSmallest: z
        .number()
        .int()
        .min(1)
        .max(1e15)
        .describe("Amount in smallest currency unit (cents, sats, etc)"),
      currency: z.string().describe("Currency code (e.g. 'USD', 'SAT')"),
      note: z.string().optional().describe("Internal note for the payout"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateMarkPaidProof({
              pubkey,
              affiliateId: params.affiliateId,
              amountSmallest: params.amountSmallest,
              currency: params.currency,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/mark-paid`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({ pubkey, ...params }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to mark affiliate paid",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to mark affiliate paid",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "reverse_affiliate_referral",
    "Manually reverse affiliate referrals tied to an order (used when refunding Lightning/Cashu orders that have no Stripe webhook).",
    {
      orderId: z
        .string()
        .describe("Order id whose referrals should be reversed"),
      originalGrossSmallest: z
        .number()
        .int()
        .min(0)
        .max(1e15)
        .optional()
        .describe(
          "Original gross order amount in smallest unit (for partial-refund scaling)"
        ),
      refundedSmallest: z
        .number()
        .int()
        .min(0)
        .max(1e15)
        .optional()
        .describe(
          "Refunded amount in smallest unit (for partial-refund scaling)"
        ),
      note: z
        .string()
        .max(256)
        .optional()
        .describe("Short note recorded with the reversal (max 256 chars)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateReverseReferralProof({
              pubkey,
              orderId: params.orderId,
              sellerPubkey: pubkey,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/affiliates/reverse-referral`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            pubkey,
            sellerPubkey: pubkey,
            ...params,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to reverse affiliate referral",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to reverse affiliate referral",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_affiliate_click_stats",
    "Fetch per-code click and conversion aggregates for your affiliate codes.",
    {
      sinceDays: z
        .number()
        .min(1)
        .max(365)
        .optional()
        .describe("Lookback window in days (1-365, default 30)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildAffiliateClickStatsProof(pubkey)
          )
        );
        const qs = new URLSearchParams({ pubkey });
        if (params.sinceDays != null)
          qs.set("sinceDays", String(params.sinceDays));
        const res = await fetch(
          `${baseUrl}/api/affiliates/click-stats?${qs.toString()}`,
          {
            headers: { [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent) },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to fetch affiliate click stats",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to fetch affiliate click stats",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "get_stock",
    "Look up current inventory levels for one of your products. Returns the per-variant breakdown if no variantKey is provided.",
    {
      productId: z.string().describe("Product id (Nostr d-tag)"),
      variantKey: z
        .string()
        .optional()
        .describe(
          "Variant key (e.g. '_default' or 'size:XL'). Omit to list all variants."
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const qs = new URLSearchParams({ productId: params.productId });
        if (params.variantKey) qs.set("variantKey", params.variantKey);
        const res = await fetch(`${baseUrl}/api/inventory?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to fetch stock",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to fetch stock",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "set_stock",
    "Set inventory quantity for one of your products (or a specific variant). Always uses your signing pubkey as the seller.",
    {
      productId: z.string().describe("Product id (Nostr d-tag)"),
      quantity: z
        .number()
        .int()
        .min(0)
        .max(1000000000)
        .describe("New quantity"),
      variantKey: z
        .string()
        .optional()
        .describe("Variant key (default '_default' for non-variant products)"),
      source: z
        .string()
        .optional()
        .describe("Free-form source label, defaults to 'seller_override'"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const sellerPubkey = signer.getPubKey();
        // Call the inventory service directly (server-side). The seller pubkey
        // comes from the authenticated agent signer, so an API key can only ever
        // set its OWN inventory. (The HTTP endpoint additionally requires a
        // NIP-98 signature with a matching pubkey for any external caller.)
        const result = await setStock(
          params.productId,
          sellerPubkey,
          params.quantity,
          params.variantKey ?? "_default",
          params.source ?? "seller_override"
        );
        return successResponse({ success: true, ...result }, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to set stock",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "list_failed_relay_publishes",
    "List your Nostr events that failed to publish to one or more relays. Use clear_failed_relay_publish or retry_failed_relay_publish to resolve them.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildListFailedRelayPublishesProof(pubkey)
          )
        );
        const res = await fetch(`${baseUrl}/api/db/get-failed-publishes`, {
          headers: { [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent) },
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to list failed relay publishes",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { count: Array.isArray(data) ? data.length : 0, failures: data },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to list failed relay publishes",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "clear_failed_relay_publish",
    "Mark a failed relay publish entry as resolved (it will be removed from the retry queue).",
    {
      eventId: z.string().describe("Nostr event id of the failed publish"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildClearFailedRelayPublishProof({
              pubkey,
              eventId: params.eventId,
              incrementRetry: false,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/db/clear-failed-publish`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            eventId: params.eventId,
            incrementRetry: false,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to clear failed relay publish",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { eventId: params.eventId, cleared: true },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to clear failed relay publish",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "retry_failed_relay_publish",
    "Increment the retry counter on a failed relay publish entry. Used by background workers (or you, manually) to record another retry attempt without removing the entry.",
    {
      eventId: z.string().describe("Nostr event id of the failed publish"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildClearFailedRelayPublishProof({
              pubkey,
              eventId: params.eventId,
              incrementRetry: true,
            })
          )
        );
        const res = await fetch(`${baseUrl}/api/db/clear-failed-publish`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            eventId: params.eventId,
            incrementRetry: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to record retry attempt",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          { eventId: params.eventId, retryRecorded: true },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to record retry attempt",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "get_stripe_connect_status",
    "Check your Stripe Connect onboarding status: whether the account exists, onboarding is complete, and charges/payouts are enabled.",
    {},
    async () => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildMcpRequestProofTemplate(buildStripeAccountStatusProof(pubkey))
        );
        const res = await fetch(
          `${baseUrl}/api/stripe/connect/account-status`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              [MCP_SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
            },
            body: JSON.stringify({ pubkey }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to fetch Stripe Connect status",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to fetch Stripe Connect status",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "create_stripe_connect_account",
    "Create a Stripe Connect Express account for your shop. Returns the new (or existing) Stripe account id. Follow up with create_stripe_onboarding_link to get the onboarding URL.",
    {
      country: z
        .string()
        .length(2)
        .describe(
          "The seller's home country as an ISO 3166-1 alpha-2 code (e.g. US, GB, DE). A Stripe account's country cannot be changed after creation, so confirm this with the seller."
        ),
    },
    async ({ country }) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildMcpRequestProofTemplate(buildStripeCreateAccountProof(pubkey))
        );
        const res = await fetch(
          `${baseUrl}/api/stripe/connect/create-account`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              [MCP_SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
            },
            body: JSON.stringify({ pubkey, country: country.toUpperCase() }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to create Stripe Connect account",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to create Stripe Connect account",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "create_stripe_onboarding_link",
    "Generate a Stripe Connect onboarding URL the seller can open to complete (or refresh) their account setup.",
    {
      accountId: z
        .string()
        .describe(
          "Stripe Connect account id (from create_stripe_connect_account or get_stripe_connect_status)"
        ),
      returnUrl: z
        .string()
        .optional()
        .describe(
          "Absolute https:// or selfsown:// URL to return to after onboarding completes"
        ),
      refreshUrl: z
        .string()
        .optional()
        .describe(
          "Absolute https:// or selfsown:// URL Stripe sends the user to if the link expires"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const signedEvent = signer.sign(
          buildMcpRequestProofTemplate(
            buildStripeCreateAccountLinkProof({
              pubkey,
              accountId: params.accountId,
            })
          )
        );
        const res = await fetch(
          `${baseUrl}/api/stripe/connect/create-account-link`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              [MCP_SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
            },
            body: JSON.stringify({
              pubkey,
              accountId: params.accountId,
              returnUrl: params.returnUrl,
              refreshUrl: params.refreshUrl,
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to create Stripe onboarding link",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to create Stripe onboarding link",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "cancel_subscription",
    "Cancel one of your shop's recurring Stripe subscriptions at the end of the current period. Verifies that the subscription belongs to you.",
    {
      subscriptionId: z.string().describe("Stripe subscription id"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const subs = await getSubscriptionsBySellerPubkey(pubkey);
        const owned = subs.find(
          (s: any) => s.stripe_subscription_id === params.subscriptionId
        );
        if (!owned) {
          return errorResponse(
            "Subscription not found",
            "This subscription doesn't belong to your shop",
            startTime
          );
        }
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildCancelSubscriptionProof({
              pubkey,
              subscriptionId: params.subscriptionId,
            })
          )
        );
        // Target the Connect account the subscription was actually created
        // on (recorded at creation time) so a seller who reconnects a
        // different Stripe account doesn't orphan the old subscription.
        // Legacy rows have no stored account; fall back to the seller's
        // current Connect account.
        const connectedAccountId =
          owned.connected_account_id ??
          (await getStripeConnectAccount(pubkey))?.stripe_account_id;
        const res = await fetch(`${baseUrl}/api/stripe/cancel-subscription`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            subscriptionId: params.subscriptionId,
            connectedAccountId,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to cancel subscription",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to cancel subscription",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "update_subscription",
    "Update one of your shop's recurring Stripe subscriptions: change the shipping address and/or push the next billing date. Verifies that the subscription belongs to you.",
    {
      subscriptionId: z.string().describe("Stripe subscription id"),
      shippingAddress: z
        .object({
          name: z.string().optional(),
          line1: z.string().optional(),
          line2: z.string().optional(),
          city: z.string().optional(),
          state: z.string().optional(),
          postal_code: z.string().optional(),
          country: z.string().optional(),
        })
        .partial()
        .optional()
        .describe("New shipping address (any subset of fields)"),
      nextBillingDate: z
        .string()
        .optional()
        .describe(
          "ISO 8601 date/time for the next billing cycle (uses Stripe trial_end to push the date)"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const subs = await getSubscriptionsBySellerPubkey(pubkey);
        const owned = subs.find(
          (s: any) => s.stripe_subscription_id === params.subscriptionId
        );
        if (!owned) {
          return errorResponse(
            "Subscription not found",
            "This subscription doesn't belong to your shop",
            startTime
          );
        }
        const signedEvent = signer.sign(
          buildSignedHttpRequestProofTemplate(
            buildUpdateSubscriptionProof({
              pubkey,
              subscriptionId: params.subscriptionId,
            })
          )
        );
        // Target the Connect account the subscription was actually created
        // on (recorded at creation time) so a seller who reconnects a
        // different Stripe account doesn't orphan the old subscription.
        // Legacy rows have no stored account; fall back to the seller's
        // current Connect account.
        const connectedAccountId =
          owned.connected_account_id ??
          (await getStripeConnectAccount(pubkey))?.stripe_account_id;
        const res = await fetch(`${baseUrl}/api/stripe/update-subscription`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [SIGNED_EVENT_HEADER]: JSON.stringify(signedEvent),
          },
          body: JSON.stringify({
            subscriptionId: params.subscriptionId,
            connectedAccountId,
            shippingAddress: params.shippingAddress,
            nextBillingDate: params.nextBillingDate,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to update subscription",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to update subscription",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "enroll_in_email_flow",
    "Manually enroll a recipient into one of your active email flows (welcome_series, abandoned_cart, post_purchase, or winback). Schedules step executions immediately.",
    {
      flowType: z
        .enum(["welcome_series", "abandoned_cart", "post_purchase", "winback"])
        .describe("Type of flow to enroll into (must already be active)"),
      recipientEmail: z.string().email().describe("Recipient's email address"),
      recipientPubkey: z
        .string()
        .optional()
        .describe("Recipient's Nostr pubkey if known (optional)"),
      enrollmentData: z
        .record(z.string(), z.any())
        .optional()
        .describe(
          "Per-enrollment template variables merged into every step (e.g. { first_name: 'Alice' })"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        const res = await fetch(`${baseUrl}/api/email/flows/enroll`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            flow_type: params.flowType,
            seller_pubkey: pubkey,
            recipient_email: params.recipientEmail,
            recipient_pubkey: params.recipientPubkey ?? null,
            enrollment_data: params.enrollmentData ?? {},
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return errorResponse(
            "Failed to enroll in email flow",
            data.error || "Unknown error",
            startTime
          );
        }
        return successResponse(data, startTime);
      } catch (error) {
        return errorResponse(
          "Failed to enroll in email flow",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "send_test_email",
    "Send a single test email to an address you specify (subject is prefixed [TEST]). Use it to preview content before sending a broadcast.",
    {
      target_email: z
        .string()
        .min(3)
        .max(320)
        .describe("Email address to send the test to"),
      subject: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "Email subject line (supports merge tags like {{shop_name}})"
        ),
      body_html: z
        .string()
        .min(1)
        .max(50000)
        .describe("Email body HTML (supports merge tags)"),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        // Lazy import: the email graph touches module-scope DB pools, which
        // breaks suites with partial db-service mocks if loaded eagerly.
        const { sendOneTimeTestEmail } =
          await import("@/utils/email/one-time-broadcast");
        const result = await sendOneTimeTestEmail({
          pubkey: signer.getPubKey(),
          to: params.target_email,
          subject: params.subject,
          bodyHtml: params.body_html,
        });
        if (!result.ok) {
          return errorResponse(
            "Failed to send test email",
            result.error || "Unknown error",
            startTime
          );
        }
        return successResponse(
          {
            sent: true,
            to: params.target_email.trim().toLowerCase(),
            test: true,
          },
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to send test email",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "send_broadcast_email",
    "Send a one-time broadcast email to your audience (buyers + captured contacts, or one capture-source segment). Herd/Pro feature. Sent from your verified sender domain with a working one-click unsubscribe. Idempotent: a retry with the same idempotency_key (or identical subject/body/audience) reports already_sent instead of re-sending. Limited to 10 one-time broadcasts per day. Requires a verified custom sender domain (Settings -> Email).",
    {
      subject: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "Email subject line (supports merge tags like {{shop_name}})"
        ),
      body_html: z
        .string()
        .min(1)
        .max(50000)
        .describe("Email body HTML (supports merge tags)"),
      audience_source: z
        .enum(["popup", "subscription"])
        .optional()
        .describe(
          "Narrow to one captured-contact origin; omit for the full audience (buyers + all captured contacts)"
        ),
      idempotency_key: z
        .string()
        .min(1)
        .max(100)
        .regex(/^[A-Za-z0-9_-]+$/, "letters, numbers, dashes, underscores only")
        .optional()
        .describe(
          "Optional idempotency key; retries with the same key never re-send"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const pubkey = signer.getPubKey();
        // Lazy imports (same module-scope DB pool reason as send_test_email).
        const { isPubkeyProEntitled } = await import("@/utils/pro/membership");
        const { runOneTimeBroadcast } =
          await import("@/utils/email/one-time-broadcast");
        if (!(await isPubkeyProEntitled(pubkey))) {
          return errorResponse(
            "Herd membership required",
            "One-time broadcast emails require an active Herd (Pro) membership.",
            startTime
          );
        }
        const outcome = await runOneTimeBroadcast({
          pubkey,
          subject: params.subject,
          bodyHtml: params.body_html,
          audienceSource: params.audience_source,
          idempotencyKey: params.idempotency_key,
        });
        switch (outcome.kind) {
          case "sent":
            return successResponse(
              {
                status: "sent",
                sent: outcome.sent,
                failed: outcome.failed,
                total: outcome.total,
              },
              startTime
            );
          case "already-sent":
            return successResponse(
              {
                status: "already_sent",
                note: "This broadcast was already sent; no duplicates were delivered.",
              },
              startTime
            );
          case "key-mismatch":
            return errorResponse(
              "Broadcast not sent",
              "That idempotency key was already used for different content. Use a new key, or omit it — identical content is deduplicated automatically.",
              startTime
            );
          case "empty-audience":
            return successResponse(
              {
                status: "empty_audience",
                sent: 0,
                note: "No reachable recipients (unsubscribed contacts are excluded automatically).",
              },
              startTime
            );
          case "all-failed":
            return errorResponse(
              "Broadcast failed",
              `All ${outcome.total} sends failed (email provider error). The send was NOT marked as delivered — safe to retry.`,
              startTime
            );
          case "no-sender":
            return errorResponse(
              "Broadcast not sent",
              "Broadcasts require a verified custom sender domain (Settings -> Email). They are never sent from the platform's shared sender.",
              startTime
            );
          case "daily-limit":
            return errorResponse(
              "Broadcast not sent",
              "Daily limit reached: at most 10 one-time broadcasts per day.",
              startTime
            );
          case "unsubscribe-unavailable":
            return errorResponse(
              "Broadcast not sent",
              "Unsubscribe links are unavailable right now; broadcasts are blocked until that works (fail-closed).",
              startTime
            );
          default:
            return errorResponse(
              "Broadcast not sent",
              "Could not start the broadcast safely (database busy). Try again.",
              startTime
            );
        }
      } catch (error) {
        return errorResponse(
          "Failed to send broadcast",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );

  registerTool(
    server,
    "purchase_shipping_label",
    "Buy a Shippo shipping label for one of YOUR paid orders that doesn't have one yet (billed to your connected Shippo account). Uses the cheapest rate from your preferred carriers. Eligibility mirrors the dashboard: US destination, ship-from ZIP and parcel weight on the product, complete buyer address. One label per order — repeats report already_purchased instead of double-buying. Check get_shipping_label_status first for candidates.",
    {
      order_id: z
        .string()
        .min(1)
        .max(100)
        .describe(
          "The order ID (from list_seller_orders or get_shipping_label_status)"
        ),
    },
    async (params) => {
      const startTime = Date.now();
      if (!canUseSellerWriteTools(apiKey)) return permissionError();
      const signer = await getSigner(apiKey);
      if (!signer) return noSignerError();

      try {
        const { getMcpOrder } = await import("@/mcp/tools/purchase-tools");
        const order = await getMcpOrder(params.order_id);
        // Same response whether the order is missing or belongs to another
        // seller — no existence leak across sellers.
        if (!order || order.seller_pubkey !== signer.getPubKey()) {
          return errorResponse(
            "Order not found",
            `No order found with ID "${params.order_id}"`,
            startTime
          );
        }
        const { autoPurchaseForMcpOrder } =
          await import("@/utils/shipping/auto-purchase");
        // A deliberate seller/agent trigger mirrors the manual dashboard buy
        // button, so it ignores the auto-purchase toggle.
        const result = await autoPurchaseForMcpOrder(params.order_id, {
          bypassAutoToggle: true,
        });
        if (result.purchased) {
          return successResponse(
            {
              purchased: true,
              orderId: params.order_id,
              labelId: result.labelId ?? null,
              // Display payload so surfaces (assistant chat card) can link
              // tracking + the label PDF; presentation only.
              label: result.label ?? null,
            },
            startTime
          );
        }
        const reasons: Record<string, string> = {
          "no-shippo":
            "Connect your Shippo account first (Settings -> Shipping). Labels bill to your Shippo account.",
          "provider-unconfigured":
            "Shipping label purchases are not configured on this instance.",
          ineligible:
            "Order isn't eligible: it must be paid, ship to a US address with complete buyer details, and the product needs a ship-from ZIP and parcel weight.",
          "already-bought": "This order already has a shipping label.",
          "claimed-by-other":
            "A purchase for this order is already in progress.",
          "no-rates":
            "No shipping rates are available for this order right now — safe to retry.",
          disabled:
            "Automatic label purchases are turned off in your shipping settings.",
        };
        return errorResponse(
          "Label not purchased",
          reasons[result.reason || "error"] ||
            "The purchase outcome is UNCERTAIN — the label may already have been bought and charged. Check the orders dashboard or your Shippo account (Transactions) before retrying, so the order is never charged twice.",
          startTime
        );
      } catch (error) {
        return errorResponse(
          "Failed to purchase label",
          error instanceof Error ? error.message : "Unknown error",
          startTime
        );
      }
    }
  );
}
