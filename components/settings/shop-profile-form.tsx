import { CheckIcon, XMarkIcon } from "@heroicons/react/24/outline";
import {
  brandSectionError,
  brandSections,
  readableInk,
  type DesignTokens,
} from "@self-sown/domain";
import { useDebounce } from "@/utils/hooks/useDebounce";
import {
  ContrastWarning,
  FontPicker,
  TokenEditor,
  InsertPosition,
} from "./storefront/design-controls";
import { duplicateStallSection } from "@self-sown/domain";
import {
  useCallback,
  useEffect,
  useState,
  useContext,
  useMemo,
  useRef,
  type ChangeEvent,
} from "react";
import { useRouter } from "next/router";
import { useForm, Controller } from "react-hook-form";
import { createSellerActionAuthEventTemplate } from "@self-sown/nostr";
import {
  Button,
  Input,
  Image,
  Select,
  SelectItem,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Dropdown,
  DropdownTrigger,
  DropdownMenu,
  DropdownItem,
  DropdownSection,
  Textarea,
} from "@heroui/react";

import {
  ShopMapContext,
  ProfileMapContext,
  ProductContext,
} from "@/utils/context/context";
import { parseTags } from "@/utils/parsers/product-parser-functions";
import type { ProductData } from "@/utils/parsers/product-parser-functions";
import { SITE_HOST } from "@/utils/site-url";
import { readAssistantVisibility } from "@/utils/assistant/stall-visibility";
import { joinClassNames } from "@/utils/class-names";
import {
  WHITEBUTTONCLASSNAMES,
  BLUEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import {
  SignerContext,
  NostrContext,
} from "@/components/utility-components/nostr-context-provider";
import {
  createNostrShopEvent,
  blossomUpload,
  getLocalStorageData,
} from "@/utils/nostr/nostr-helper-functions";
import {
  buildMcpRequestProofTemplate,
  buildStripeAccountStatusProof,
} from "@/utils/mcp/request-proof";
import { FileUploaderButton } from "@/components/utility-components/file-uploader";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import currencySelection from "@/public/currencySelection.json";
import {
  StorefrontConfig,
  StorefrontColorScheme,
  StorefrontSection,
  StorefrontSectionType,
  StorefrontPage,
  StorefrontFooter,
  StorefrontNavLink,
  StorefrontNavColors,
  StorefrontNavLayout,
  StorefrontFooterColors,
  StorefrontEmailPopup,
  StorefrontSeoMeta,
  StorefrontPaymentMethodGroup,
  PopupFlowStep,
} from "@/utils/types/types";
import {
  DEFAULT_PAYMENT_METHOD_ORDER,
  orderedPaymentMethodGroups,
} from "@self-sown/domain";
import TemplateGallery from "./storefront/template-gallery";
import SectionEditor from "./storefront/section-editor";
import { useDragReorder } from "@/utils/hooks/useDragReorder";
import FooterEditor from "./storefront/footer-editor";
import PageEditor from "./storefront/page-editor";
import CustomDomainSection from "./custom-domain-section";
import StorefrontPreviewModal from "./storefront/storefront-preview-modal";
import StorefrontPreviewPanel from "./storefront/storefront-preview-panel";
import { sanitizeStorefrontConfigLinks } from "@/utils/storefront-links";
import { isEscrowClientEnabled } from "@/utils/cashu/escrow-config";
import {
  IMPORT_DESIGN_DRAFT_KEY,
  LEGACY_IMPORT_DESIGN_DRAFT_KEY,
  type ImportedStoreDesign,
} from "@/utils/migrations/site-design";
import UpgradeBanner from "@/components/pro/upgrade-banner";
import { stallSignupCompleted } from "@/components/analytics/seller-source";
import { useProMembership } from "@/components/utility-components/pro-membership-context";
import type { MembershipView } from "@/utils/pro/constants";

interface ShopProfileFormProps {
  isOnboarding?: boolean;
}

// Gates the advanced storefront customization region (colors, fonts, page
// builder, footer, custom domain). Pro sellers edit freely; read-only (recently
// lapsed) sellers can view but not save; free/hidden sellers see an upgrade
// nudge instead. Basic stall name/slug/description/picture stay free and live
// outside this gate.
const AdvancedStorefrontGate = ({
  membership,
  children,
}: {
  membership: MembershipView;
  children: React.ReactNode;
}) => {
  if (membership.isPro) return <>{children}</>;
  if (membership.isReadOnly) {
    return (
      <>
        <UpgradeBanner
          className="mb-6"
          feature="Advanced storefront customization"
        />
        <fieldset disabled className="m-0 block border-0 p-0">
          {children}
        </fieldset>
      </>
    );
  }
  return (
    <UpgradeBanner
      className="mb-6"
      feature="Advanced storefront customization"
    />
  );
};

const CURRENCY_OPTIONS = Object.keys(currencySelection);

const DEFAULT_COLORS: StorefrontColorScheme = {
  primary: "#FFD23F",
  secondary: "#0D4B3E",
  accent: "#3B82F6",
  background: "#FFFFFF",
  text: "#000000",
};

const COLOR_PRESETS: { name: string; colors: StorefrontColorScheme }[] = [
  {
    name: "Default",
    colors: {
      primary: "#FFD23F",
      secondary: "#0D4B3E",
      accent: "#3B82F6",
      background: "#FFFFFF",
      text: "#000000",
    },
  },
  {
    name: "Forest",
    colors: {
      primary: "#22C55E",
      secondary: "#14532D",
      accent: "#86EFAC",
      background: "#F0FDF4",
      text: "#14532D",
    },
  },
  {
    name: "Ocean",
    colors: {
      primary: "#0EA5E9",
      secondary: "#0C4A6E",
      accent: "#38BDF8",
      background: "#F0F9FF",
      text: "#0C4A6E",
    },
  },
  {
    name: "Sunset",
    colors: {
      primary: "#F97316",
      secondary: "#7C2D12",
      accent: "#FB923C",
      background: "#FFF7ED",
      text: "#431407",
    },
  },
  {
    name: "Berry",
    colors: {
      primary: "#A855F7",
      secondary: "#3B0764",
      accent: "#C084FC",
      background: "#FAF5FF",
      text: "#3B0764",
    },
  },
  {
    name: "Earth",
    colors: {
      primary: "#A16207",
      secondary: "#422006",
      accent: "#CA8A04",
      background: "#FEFCE8",
      text: "#422006",
    },
  },
  {
    name: "Dark",
    colors: {
      primary: "#FFD23F",
      secondary: "#111827",
      accent: "#60A5FA",
      background: "#1F2937",
      text: "#F9FAFB",
    },
  },
];

const GOOGLE_FONT_OPTIONS = [
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
  "Poppins",
  "Playfair Display",
  "Merriweather",
  "Raleway",
  "Nunito",
  "Oswald",
  "Source Sans 3",
  "PT Serif",
  "Bitter",
  "Crimson Text",
];

// Unloaded client data doesn't prove a stall is new, so ask the database.
// Anything short of a definite "no stall" counts as existing.
async function hasNoSavedStall(pubkey: string): Promise<boolean> {
  try {
    const response = await fetch(
      `/api/storefront/lookup?pubkey=${encodeURIComponent(pubkey)}`,
      { signal: AbortSignal.timeout?.(5000) }
    );
    return response.ok && (await response.json()).hasShopEvent === false;
  } catch {
    return false;
  }
}

const ShopProfileForm = ({ isOnboarding = false }: ShopProfileFormProps) => {
  const router = useRouter();
  const { nostr } = useContext(NostrContext);
  const [isUploadingShopProfile, setIsUploadingShopProfile] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  // Start in the loading state so navigating to the stall settings shows a
  // spinner immediately instead of a blank, unfilled form while the shop config
  // (DB fast-path + relay slow-path) is still being fetched.
  const [isFetchingShop, setIsFetchingShop] = useState(true);
  const [notificationEmail, setNotificationEmail] = useState("");
  const [freeShippingThreshold, setFreeShippingThreshold] =
    useState<string>("");
  const [freeShippingCurrency, setFreeShippingCurrency] =
    useState<string>("USD");
  const [paymentMethodDiscounts, setPaymentMethodDiscounts] = useState<{
    [method: string]: string;
  }>({});
  const [hasStripeAccount, setHasStripeAccount] = useState(false);

  const [storefrontAuthenticated, setStorefrontAuthenticated] = useState(false);
  const [storefrontPasswordModal, setStorefrontPasswordModal] = useState(false);
  const [storefrontPasswordInput, setStorefrontPasswordInput] = useState("");
  const [storefrontPasswordError, setStorefrontPasswordError] = useState("");
  const [passwordStorageKey, setPasswordStorageKey] = useState("");
  const [storefrontPasswordHint, setStorefrontPasswordHint] = useState("");

  useEffect(() => {
    if (isOnboarding) return;
    const fetchPasswordStorageKey = async () => {
      try {
        const response = await fetch("/api/validate-password-auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        const data = await response.json();
        if (data.value) {
          setPasswordStorageKey(data.value);
          const storedAuth = localStorage.getItem(data.value);
          if (storedAuth === "true") {
            setStorefrontAuthenticated(true);
          }
        }
        if (typeof data.password === "string") {
          setStorefrontPasswordHint(data.password);
        }
      } catch (error) {
        console.error("Failed to fetch password storage key:", error);
      }
    };
    fetchPasswordStorageKey();
  }, [isOnboarding]);

  const handleStorefrontPasswordSubmit = async () => {
    try {
      const response = await fetch("/api/validate-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: storefrontPasswordInput.trim(),
          pubkey: userPubkey,
        }),
      });
      const data = await response.json();
      if (data.valid) {
        setStorefrontAuthenticated(true);
        if (passwordStorageKey) {
          localStorage.setItem(passwordStorageKey, "true");
        }
        setStorefrontPasswordModal(false);
        setStorefrontPasswordInput("");
        setStorefrontPasswordError("");
      } else {
        setStorefrontPasswordError("Incorrect password. Please try again.");
      }
    } catch {
      setStorefrontPasswordError("An error occurred. Please try again.");
    }
  };

  const [shopSlug, setShopSlug] = useState("");
  const [slugStatus, setSlugStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [slugError, setSlugError] = useState("");
  const [colorScheme, setColorScheme] =
    useState<StorefrontColorScheme>(DEFAULT_COLORS);
  const [isCustomColorScheme, setIsCustomColorScheme] = useState(false);
  const [productLayout, setProductLayout] = useState<
    "grid" | "list" | "featured"
  >("grid");
  const [landingPageStyle, setLandingPageStyle] = useState<
    "classic" | "hero" | "minimal"
  >("hero");
  const [landingPageMode, setLandingPageMode] = useState<"default" | "product">(
    "default"
  );
  const [landingProductDTag, setLandingProductDTag] = useState("");
  const [fontHeading, setFontHeading] = useState("");
  const [fontBody, setFontBody] = useState("");
  const [customFontHeadingUrl, setCustomFontHeadingUrl] = useState("");
  const [customFontHeadingName, setCustomFontHeadingName] = useState("");
  const [customFontBodyUrl, setCustomFontBodyUrl] = useState("");
  const [customFontBodyName, setCustomFontBodyName] = useState("");
  const [fontUploadingHeading, setFontUploadingHeading] = useState(false);
  const [fontUploadingBody, setFontUploadingBody] = useState(false);
  const [designTokens, setDesignTokens] = useState<DesignTokens>();
  const [position, setPosition] = useState("");
  const [neoShadows, setNeoShadows] = useState(false);
  const [sections, setSections] = useState<StorefrontSection[]>([]);
  const sectionsDnd = useDragReorder(sections, setSections);
  const [newSectionId, setNewSectionId] = useState<string | null>(null);
  const [sectionFocusTokens, setSectionFocusTokens] = useState<
    Record<string, number>
  >({});
  const handlePreviewSectionClick = (sectionId: string) => {
    setSectionFocusTokens((prev) => ({
      ...prev,
      [sectionId]: (prev[sectionId] || 0) + 1,
    }));
  };
  const [pages, setPages] = useState<StorefrontPage[]>([]);
  const [footer, setFooter] = useState<StorefrontFooter>({
    showPoweredBy: true,
  });
  const [navLinks, setNavLinks] = useState<StorefrontNavLink[]>([]);
  const [navColors, setNavColors] = useState<StorefrontNavColors>({
    background: "",
    text: "",
    accent: "",
  });
  const [navLayout, setNavLayout] = useState<StorefrontNavLayout>({});
  const [footerColors, setFooterColors] = useState<StorefrontFooterColors>({
    background: "",
    text: "",
    accent: "",
  });
  const [hideShopLink, setHideShopLink] = useState(false);
  const [showCommunityPage, setShowCommunityPage] = useState(false);
  const [showWalletPage, setShowWalletPage] = useState(false);
  const [showBlogPage, setShowBlogPage] = useState(false);
  // AI assistant visibility on the storefront: buyer-facing is opt-in
  // (public AI surface), seller-facing defaults on (matches the main app).
  const [assistantBuyers, setAssistantBuyers] = useState(true);
  const [assistantSeller, setAssistantSeller] = useState(true);
  const [paymentMethodOrder, setPaymentMethodOrder] = useState<
    StorefrontPaymentMethodGroup[]
  >(DEFAULT_PAYMENT_METHOD_ORDER);
  const [acceptBitcoin, setAcceptBitcoin] = useState(true);
  // Opt-in (default off): buyers may lock Cashu payments in escrow.
  const [acceptsEscrow, setAcceptsEscrow] = useState(false);
  const [blogPageSections, setBlogPageSections] = useState<StorefrontSection[]>(
    []
  );
  const [emailPopup, setEmailPopup] = useState<StorefrontEmailPopup>({
    enabled: false,
    discountPercentage: 10,
  });
  const [seoMeta, setSeoMeta] = useState<StorefrontSeoMeta>({
    autoGenerate: true,
  });
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false);
  const [isMobilePreviewClosing, setIsMobilePreviewClosing] = useState(false);

  const { signer, pubkey: userPubkey } = useContext(SignerContext);
  const { membership } = useProMembership();

  const shopContext = useContext(ShopMapContext);
  const profileContext = useContext(ProfileMapContext);
  const productContext = useContext(ProductContext);
  const hasLoadedShopRef = useRef(false);

  const sellerProducts = useMemo(() => {
    if (!userPubkey || !productContext.productEvents?.length) return [];
    return productContext.productEvents
      .filter((event: any) => event.pubkey === userPubkey)
      .map((event: any) => parseTags(event))
      .filter(
        (p: ProductData | undefined): p is ProductData => p !== undefined
      );
  }, [userPubkey, productContext.productEvents]);

  const { handleSubmit, control, reset, watch, setValue } = useForm({
    defaultValues: {
      banner: "",
      picture: "",
      name: "",
      about: "",
    },
  });

  const previewSections = useDebounce(sections, 300),
    previewPages = useDebounce(pages, 300);
  const watchBanner = useDebounce(watch("banner"), 300);
  const watchPicture = useDebounce(watch("picture"), 300);
  const defaultImage = "/self-sown-black.png";

  // Track every settings value driving the form so we can detect when any of
  // them change after a successful save. The "Saved" confirmation should stay
  // pinned on the button until the seller actually edits something else.
  const watchedFormValues = watch();

  // Tracks whether relay-context data has been applied so DB pre-load doesn't
  // override more authoritative data that arrived later.
  const contextLoadedRef = useRef(false);
  const importHydratedRef = useRef(false);

  const applyShopConfig = useCallback(
    (config: any) => {
      if (!config) return;
      reset({
        name: config.name || "",
        about: config.about || "",
        picture: config.ui?.picture || "",
        banner: config.ui?.banner || "",
      });
      if (
        config.freeShippingThreshold !== undefined &&
        config.freeShippingThreshold > 0
      ) {
        setFreeShippingThreshold(String(config.freeShippingThreshold));
      }
      if (config.freeShippingCurrency) {
        setFreeShippingCurrency(config.freeShippingCurrency);
      }
      if (config.storefront) {
        const sf = config.storefront;
        if (sf.colorScheme)
          setColorScheme({ ...DEFAULT_COLORS, ...sf.colorScheme });
        if (sf.shopSlug) {
          setShopSlug(sf.shopSlug);
        }
        if (sf.productLayout) setProductLayout(sf.productLayout);
        if (sf.landingPageStyle) setLandingPageStyle(sf.landingPageStyle);
        if (sf.landingPageMode) setLandingPageMode(sf.landingPageMode);
        if (sf.landingProductDTag) setLandingProductDTag(sf.landingProductDTag);
        if (sf.fontHeading) setFontHeading(sf.fontHeading);
        if (sf.fontBody) setFontBody(sf.fontBody);
        if (sf.customFontHeadingUrl)
          setCustomFontHeadingUrl(sf.customFontHeadingUrl);
        if (sf.customFontHeadingName)
          setCustomFontHeadingName(sf.customFontHeadingName);
        if (sf.customFontBodyUrl) setCustomFontBodyUrl(sf.customFontBodyUrl);
        if (sf.customFontBodyName) setCustomFontBodyName(sf.customFontBodyName);
        setDesignTokens(sf.designTokens);
        if (typeof sf.neoShadows === "boolean") setNeoShadows(sf.neoShadows);
        if (sf.sections) setSections(sf.sections);
        if (sf.pages) setPages(sf.pages);
        if (sf.footer) setFooter(sf.footer);
        if (sf.navLinks) setNavLinks(sf.navLinks);
        if (sf.navColors) setNavColors(sf.navColors);
        if (sf.navLayout) setNavLayout(sf.navLayout);
        if (sf.footerColors) setFooterColors(sf.footerColors);
        if (typeof sf.hideShopLink === "boolean")
          setHideShopLink(sf.hideShopLink);
        if (sf.showCommunityPage) setShowCommunityPage(sf.showCommunityPage);
        if (sf.showWalletPage) setShowWalletPage(sf.showWalletPage);
        if (sf.showBlogPage) setShowBlogPage(sf.showBlogPage);
        if (sf.assistantVisibility) {
          setAssistantBuyers(sf.assistantVisibility.buyers !== false);
          setAssistantSeller(sf.assistantVisibility.seller !== false);
        }
        if (sf.blogPage?.sections) setBlogPageSections(sf.blogPage.sections);
        if (sf.paymentMethodOrder)
          setPaymentMethodOrder(
            orderedPaymentMethodGroups(sf.paymentMethodOrder)
          );
        setAcceptBitcoin(sf.acceptBitcoin !== false);
        setAcceptsEscrow(sf.acceptsEscrow === true);
      }
    },
    [reset]
  );

  // ── Fast path: seed the form immediately from the DB on mount ──────────────
  useEffect(() => {
    if (!userPubkey) return;
    if (contextLoadedRef.current) return; // relay already loaded — skip DB fetch
    setIsFetchingShop(true);
    fetch(`/api/storefront/lookup?pubkey=${encodeURIComponent(userPubkey)}`)
      .then((r) => r.json())
      .then((data) => {
        if (contextLoadedRef.current) return; // relay beat us to it
        if (data?.shopConfig) applyShopConfig(data.shopConfig);
      })
      .catch((error) => {
        console.error("Failed to fetch storefront lookup data:", error);
      })
      .finally(() => {
        if (!contextLoadedRef.current) setIsFetchingShop(false);
      });
  }, [userPubkey, applyShopConfig]);

  // ── Safety valve: never leave the spinner up indefinitely ─────────────────
  // If neither the DB fast-path nor the relay slow-path ever resolves (e.g. the
  // pubkey never arrives, or relays are unreachable), fall back to showing the
  // form so the seller isn't stuck staring at a spinner.
  useEffect(() => {
    if (!isFetchingShop) return;
    const timeout = window.setTimeout(() => setIsFetchingShop(false), 12000);
    return () => clearTimeout(timeout);
  }, [isFetchingShop]);

  // ── Slow path: override with authoritative relay-context data when ready ───
  useEffect(() => {
    if (hasLoadedShopRef.current) return;
    // A website-import draft may already have been applied on top of the
    // fast-path config. The relay override would silently clobber it (name,
    // colors, fonts, sections…) with the seller's *old* stored design, so bail.
    if (importHydratedRef.current) return;
    // Don't let the slow path resolve loading before auth is ready — otherwise
    // an unrelated populated shopMap would clear the spinner and reveal a blank
    // form while we still don't know the seller's pubkey.
    if (!userPubkey) return;
    const shopMap = shopContext.shopData;
    const shop = shopMap.has(userPubkey!)
      ? shopMap.get(userPubkey!)
      : undefined;
    if (!shop) {
      if (shopMap.size > 0) {
        setIsFetchingShop(false);
      }
      return;
    }
    hasLoadedShopRef.current = true;
    // Arm the fast-path (DB) guards: the relay copy is authoritative and has now
    // hydrated the form, so a late DB fetch response must NOT re-run
    // applyShopConfig and clobber it (or any keystrokes typed in the meantime).
    contextLoadedRef.current = true;
    const shopUi = (shop.content as any)?.ui || {};
    const mappedContent = {
      name: shop.content.name,
      about: shop.content.about,
      picture: shopUi.picture,
      banner: shopUi.banner,
    };
    reset(mappedContent);
    if (
      shop.content.freeShippingThreshold !== undefined &&
      shop.content.freeShippingThreshold > 0
    ) {
      setFreeShippingThreshold(String(shop.content.freeShippingThreshold));
    }
    if (shop.content.freeShippingCurrency) {
      setFreeShippingCurrency(shop.content.freeShippingCurrency);
    }
    if (shop.content.paymentMethodDiscounts) {
      const stringDiscounts: { [method: string]: string } = {};
      Object.entries(shop.content.paymentMethodDiscounts).forEach(
        ([key, value]) => {
          if (value > 0) {
            stringDiscounts[key] = String(value);
          }
        }
      );
      setPaymentMethodDiscounts(stringDiscounts);
    }
    if (shop.content.storefront) {
      const sf = shop.content.storefront;
      if (sf.shopSlug) setShopSlug(sf.shopSlug);
      if (sf.colorScheme) {
        const loaded = { ...DEFAULT_COLORS, ...sf.colorScheme };
        setColorScheme(loaded);
        const matchesPreset = COLOR_PRESETS.some(
          (p) => JSON.stringify(p.colors) === JSON.stringify(loaded)
        );
        if (!matchesPreset) setIsCustomColorScheme(true);
      }
      if (sf.productLayout) setProductLayout(sf.productLayout);
      if (sf.landingPageStyle) setLandingPageStyle(sf.landingPageStyle);
      if (sf.landingPageMode) setLandingPageMode(sf.landingPageMode);
      if (sf.landingProductDTag) setLandingProductDTag(sf.landingProductDTag);
      if (sf.fontHeading) setFontHeading(sf.fontHeading);
      if (sf.fontBody) setFontBody(sf.fontBody);
      if (sf.customFontHeadingUrl)
        setCustomFontHeadingUrl(sf.customFontHeadingUrl);
      if (sf.customFontHeadingName)
        setCustomFontHeadingName(sf.customFontHeadingName);
      if (sf.customFontBodyUrl) setCustomFontBodyUrl(sf.customFontBodyUrl);
      if (sf.customFontBodyName) setCustomFontBodyName(sf.customFontBodyName);
      setDesignTokens(sf.designTokens);
      if (typeof sf.neoShadows === "boolean") setNeoShadows(sf.neoShadows);
      if (sf.sections) setSections(sf.sections);
      if (sf.pages) setPages(sf.pages);
      if (sf.footer) setFooter(sf.footer);
      if (sf.navLinks) setNavLinks(sf.navLinks);
      if (sf.navColors) setNavColors(sf.navColors);
      if (sf.navLayout) setNavLayout(sf.navLayout);
      if (sf.footerColors) setFooterColors(sf.footerColors);
      if (typeof sf.hideShopLink === "boolean")
        setHideShopLink(sf.hideShopLink);
      if (sf.showCommunityPage) setShowCommunityPage(sf.showCommunityPage);
      if (sf.showWalletPage) setShowWalletPage(sf.showWalletPage);
      if (sf.showBlogPage) setShowBlogPage(sf.showBlogPage);
      // Resolve the assistant toggles even when the object is ABSENT: the
      // assistant is on by default, so absence means ON — and a stale cached
      // event's explicit opt-out must not survive this authoritative load
      // into a republish (which would silently hide the assistant again).
      const assistantVisibility = readAssistantVisibility({ storefront: sf });
      setAssistantBuyers(assistantVisibility.buyers);
      setAssistantSeller(assistantVisibility.seller);
      if (sf.blogPage?.sections) setBlogPageSections(sf.blogPage.sections);
      if (sf.paymentMethodOrder)
        setPaymentMethodOrder(
          orderedPaymentMethodGroups(sf.paymentMethodOrder)
        );
      setAcceptBitcoin(sf.acceptBitcoin !== false);
      setAcceptsEscrow(sf.acceptsEscrow === true);
      if (sf.emailPopup) setEmailPopup({ ...emailPopup, ...sf.emailPopup });
      if (sf.seoMeta) setSeoMeta({ ...seoMeta, ...sf.seoMeta });
    }
    setIsFetchingShop(false);
  }, [shopContext, userPubkey, reset]);

  // ── Import handoff: apply a draft produced by the "Import design from a
  // website" wizard. The wizard stashes the draft in localStorage and routes
  // here with ?importDraft=1. We wait until the existing config has loaded so
  // we merge on top of it, run once, then clear the draft + query param so a
  // refresh can't re-apply it. Never touches pages/blogPage/emailPopup/product
  // defaults — only the design surfaces the import produces.
  useEffect(() => {
    if (importHydratedRef.current) return;
    if (!router.isReady) return;
    if (router.query.importDraft !== "1") return;
    if (isFetchingShop) return;

    let draft: ImportedStoreDesign | null = null;
    try {
      const raw =
        localStorage.getItem(IMPORT_DESIGN_DRAFT_KEY) ??
        localStorage.getItem(LEGACY_IMPORT_DESIGN_DRAFT_KEY);
      if (raw) draft = JSON.parse(raw) as ImportedStoreDesign;
    } catch (err) {
      console.error("Failed to read imported design draft:", err);
    }

    const clearDraft = () => {
      try {
        localStorage.removeItem(IMPORT_DESIGN_DRAFT_KEY);
        localStorage.removeItem(LEGACY_IMPORT_DESIGN_DRAFT_KEY);
      } catch {
        // ignore
      }
      const { importDraft, ...rest } = router.query;
      void importDraft;
      router.replace({ pathname: router.pathname, query: rest }, undefined, {
        shallow: true,
      });
    };

    importHydratedRef.current = true;

    if (!draft) {
      clearDraft();
      return;
    }

    if (draft.name) setValue("name", draft.name, { shouldDirty: true });
    if (draft.about) setValue("about", draft.about, { shouldDirty: true });
    if (draft.logoUrl)
      setValue("picture", draft.logoUrl, { shouldDirty: true });
    if (draft.bannerUrl)
      setValue("banner", draft.bannerUrl, { shouldDirty: true });

    const sf = draft.storefront || {};
    if (sf.colorScheme)
      setColorScheme({ ...DEFAULT_COLORS, ...sf.colorScheme });
    if (sf.landingPageStyle) setLandingPageStyle(sf.landingPageStyle);
    if (sf.fontHeading) setFontHeading(sf.fontHeading);
    if (sf.fontBody) setFontBody(sf.fontBody);
    if (sf.navColors) setNavColors((prev) => ({ ...prev, ...sf.navColors }));
    if (sf.navLayout) setNavLayout((prev) => ({ ...prev, ...sf.navLayout }));
    if (sf.footerColors)
      setFooterColors((prev) => ({ ...prev, ...sf.footerColors }));
    if (sf.footer?.socialLinks)
      setFooter((prev) => ({ ...prev, socialLinks: sf.footer!.socialLinks }));
    if (sf.seoMeta) setSeoMeta((prev) => ({ ...prev, ...sf.seoMeta }));

    if (sf.sections && sf.sections.length > 0) {
      const replaceSections =
        sections.length === 0 ||
        window.confirm(
          "Replace your current storefront sections with the imported ones? Click Cancel to keep your existing sections and only apply the imported colors, fonts, and text."
        );
      if (replaceSections) setSections(sf.sections);
    }

    clearDraft();
  }, [router, isFetchingShop, setValue, sections]);

  useEffect(() => {
    if (userPubkey && signer?.sign) {
      const loadNotificationEmail = async () => {
        try {
          const signedEvent = await signer.sign(
            createSellerActionAuthEventTemplate(
              userPubkey,
              "notification-email-read"
            )
          );
          const res = await fetch("/api/email/notification-email/read", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              pubkey: userPubkey,
              role: "seller",
              signedEvent,
            }),
          });
          const data = await res.json();
          if (res.ok && data.email) {
            setNotificationEmail(data.email);
          }
        } catch {}
      };

      loadNotificationEmail();
    }
  }, [signer, userPubkey]);

  useEffect(() => {
    if (userPubkey && signer) {
      (async () => {
        try {
          const signedEvent = await signer.sign(
            buildMcpRequestProofTemplate(
              buildStripeAccountStatusProof(userPubkey)
            )
          );
          const res = await fetch("/api/stripe/connect/account-status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pubkey: userPubkey, signedEvent }),
          });
          if (res.ok) {
            const data = await res.json();
            setHasStripeAccount(!!data.chargesEnabled);
          }
        } catch {}
      })();
    }
  }, [userPubkey, signer]);

  const handleSaveSlug = async () => {
    if (!shopSlug || !userPubkey || !signer?.sign) return;
    setSlugStatus("saving");
    setSlugError("");
    try {
      const signedEvent = await signer.sign(
        createSellerActionAuthEventTemplate(
          userPubkey,
          "storefront-slug-write",
          {
            method: "POST",
            path: "/api/storefront/register-slug",
            fields: { slug: shopSlug },
          }
        )
      );
      const res = await fetch("/api/storefront/register-slug", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pubkey: userPubkey,
          slug: shopSlug,
          signedEvent,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setShopSlug(data.slug);
        setSlugStatus("saved");
      } else {
        setSlugError(data.error || "Failed to save");
        setSlugStatus("error");
      }
    } catch {
      setSlugError("Failed to save");
      setSlugStatus("error");
    }
  };

  const handleRemoveStorefront = async () => {
    if (!userPubkey || !signer?.sign) return;
    const confirmed = window.confirm(
      "Are you sure you want to remove your storefront? This will delete your shop URL, custom domain, and reset all storefront settings."
    );
    if (!confirmed) return;
    try {
      const signedEvent = await signer.sign(
        createSellerActionAuthEventTemplate(
          userPubkey,
          "storefront-slug-write",
          { method: "DELETE", path: "/api/storefront/register-slug" }
        )
      );
      await fetch("/api/storefront/register-slug", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pubkey: userPubkey,
          signedEvent,
        }),
      });

      setShopSlug("");
      setColorScheme(DEFAULT_COLORS);
      setDesignTokens(undefined);
      setProductLayout("grid");
      setLandingPageStyle("hero");
      setSlugStatus("idle");
      setSlugError("");

      const shopMap = shopContext.shopData;
      const shop = shopMap.has(userPubkey)
        ? shopMap.get(userPubkey)
        : undefined;
      if (shop) {
        const updatedContent = { ...shop.content };
        delete updatedContent.storefront;
        const contentStr = JSON.stringify(updatedContent);
        await createNostrShopEvent(nostr!, signer!, contentStr);
        shopContext.updateShopData({
          pubkey: userPubkey,
          content: updatedContent,
          created_at: 0,
        });
      }
    } catch (error) {
      console.error("Failed to remove storefront:", error);
    }
  };

  const [shopSlugRequired, setShopSlugRequired] = useState(false);

  const handleLandingPageStyleChange = (
    style: "hero" | "classic" | "minimal"
  ) => {
    setLandingPageStyle(style);
    setSections((prev) => {
      const hasHeroSection = prev.some((s) => s.type === "hero");
      if (style === "hero") {
        if (!hasHeroSection) {
          return [
            {
              id: `section-${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 6)}`,
              type: "hero" as StorefrontSectionType,
              enabled: true,
            },
            ...prev,
          ];
        }
        return prev;
      } else {
        return prev.filter((s) => s.type !== "hero");
      }
    });
  };

  const handleProductLayoutChange = (layout: "grid" | "list" | "featured") => {
    setProductLayout(layout);
    setSections((prev) => {
      const hasProductSection = prev.some((s) => s.type === "products");
      if (hasProductSection) {
        return prev.map((s) =>
          s.type === "products" ? { ...s, productLayout: layout } : s
        );
      }
      return prev;
    });
  };

  const buildSeoMetaForSave = (data: {
    [x: string]: string;
  }): StorefrontSeoMeta | undefined => {
    const name = data.name || "";
    const about = data.about || "";

    if (seoMeta.autoGenerate !== false) {
      const autoTitle = name
        ? `${name}: Farm-Fresh Products | Self-sown`
        : undefined;
      const autoDescription = about
        ? about.length > 160
          ? about.slice(0, 157) + "..."
          : about
        : name
          ? `Shop farm-fresh products from ${name} on Self-sown. Direct from the producer to your door.`
          : undefined;
      const autoKeywords = name
        ? `${name}, farm fresh, local food, artisan goods, local farm, ${shopSlug}`
        : undefined;

      return {
        metaTitle: seoMeta.metaTitle || autoTitle,
        metaDescription: seoMeta.metaDescription || autoDescription,
        ogImage: seoMeta.ogImage || undefined,
        keywords: seoMeta.keywords || autoKeywords,
        locale: seoMeta.locale || "en_US",
        locationRegion: seoMeta.locationRegion || undefined,
        locationCity: seoMeta.locationCity || undefined,
        autoGenerate: true,
      };
    }

    const hasAny =
      seoMeta.metaTitle ||
      seoMeta.metaDescription ||
      seoMeta.ogImage ||
      seoMeta.keywords ||
      seoMeta.locale ||
      seoMeta.locationRegion ||
      seoMeta.locationCity;
    if (!hasAny) return undefined;

    return {
      ...seoMeta,
      autoGenerate: false,
    };
  };

  // Snapshot-based reset for the "Saved" pill: once we successfully save we
  // capture the current settings on the next render. Any subsequent change to
  // a tracked field (RHF input, picker, image, checkbox, color, font, page
  // builder section, etc.) makes the snapshot diverge and flips the button
  // back to its default "Save" label. We compare via JSON so equal value sets
  // — including data being re-hydrated from the relay context after our own
  // save publishes — don't trigger a false negative.
  const savedSettingsSnapshotRef = useRef<string | null>(null);
  const settingsSnapshot = useMemo(
    () =>
      JSON.stringify({
        form: watchedFormValues,
        notificationEmail,
        freeShippingThreshold,
        freeShippingCurrency,
        paymentMethodDiscounts,
        shopSlug,
        colorScheme,
        isCustomColorScheme,
        productLayout,
        landingPageStyle,
        landingPageMode,
        landingProductDTag,
        fontHeading,
        fontBody,
        customFontHeadingUrl,
        customFontHeadingName,
        customFontBodyUrl,
        customFontBodyName,
        designTokens,
        neoShadows,
        sections,
        pages,
        footer,
        navLinks,
        navColors,
        navLayout,
        footerColors,
        hideShopLink,
        showCommunityPage,
        showWalletPage,
        showBlogPage,
        assistantBuyers,
        assistantSeller,
        blogPageSections,
        emailPopup,
        seoMeta,
        paymentMethodOrder,
        acceptBitcoin,
        acceptsEscrow,
      }),
    [
      watchedFormValues,
      notificationEmail,
      freeShippingThreshold,
      freeShippingCurrency,
      paymentMethodDiscounts,
      shopSlug,
      colorScheme,
      isCustomColorScheme,
      productLayout,
      landingPageStyle,
      fontHeading,
      fontBody,
      customFontHeadingUrl,
      customFontHeadingName,
      customFontBodyUrl,
      customFontBodyName,
      designTokens,
      neoShadows,
      sections,
      pages,
      footer,
      navLinks,
      navColors,
      navLayout,
      footerColors,
      hideShopLink,
      showCommunityPage,
      showWalletPage,
      showBlogPage,
      assistantBuyers,
      assistantSeller,
      blogPageSections,
      emailPopup,
      seoMeta,
      paymentMethodOrder,
      acceptBitcoin,
      acceptsEscrow,
    ]
  );
  useEffect(() => {
    if (!isSaved) {
      savedSettingsSnapshotRef.current = null;
      return;
    }
    if (savedSettingsSnapshotRef.current === null) {
      savedSettingsSnapshotRef.current = settingsSnapshot;
      return;
    }
    if (savedSettingsSnapshotRef.current !== settingsSnapshot) {
      setIsSaved(false);
      savedSettingsSnapshotRef.current = null;
    }
  }, [isSaved, settingsSnapshot]);

  const designError = brandSectionError([
    ...sections,
    ...pages.flatMap((p) => p.sections),
    ...blogPageSections,
  ]);
  const onSubmit = async (data: { [x: string]: string }) => {
    if (designError) return;
    if (!isOnboarding && (!shopSlug || shopSlug.trim() === "")) {
      setShopSlugRequired(true);
      return;
    }
    setShopSlugRequired(false);
    setIsUploadingShopProfile(true);
    const thresholdValue = freeShippingThreshold
      ? parseFloat(freeShippingThreshold)
      : undefined;

    const shopMap = shopContext.shopData;
    const existingShop = shopMap.has(userPubkey!)
      ? shopMap.get(userPubkey!)
      : undefined;
    const existingContent: any = existingShop?.content || {};
    const existingUi = existingContent.ui || {};

    const transformedData: any = {
      ...existingContent,
      name: data.name || existingContent.name || "",
      about: data.about || existingContent.about || "",
      ui: {
        ...existingUi,
        picture: data.picture || existingUi.picture || "",
        banner: data.banner || existingUi.banner || "",
        theme: existingUi.theme || "",
        darkMode: existingUi.darkMode || false,
      },
      merchants: [userPubkey!],
    };
    if (thresholdValue && thresholdValue > 0) {
      transformedData.freeShippingThreshold = thresholdValue;
      transformedData.freeShippingCurrency = freeShippingCurrency;
    }
    const parsedDiscounts: { [method: string]: number } = {};
    Object.entries(paymentMethodDiscounts).forEach(([key, value]) => {
      const num = parseFloat(value);
      if (!isNaN(num) && num > 0 && num <= 100) {
        parsedDiscounts[key] = num;
      }
    });
    if (Object.keys(parsedDiscounts).length > 0) {
      transformedData.paymentMethodDiscounts = parsedDiscounts;
    }
    if (shopSlug) {
      const storefrontConfig: StorefrontConfig = sanitizeStorefrontConfigLinks({
        colorScheme,
        productLayout,
        landingPageStyle,
        landingPageMode:
          landingPageMode === "product" && landingProductDTag
            ? "product"
            : undefined,
        landingProductDTag:
          landingPageMode === "product" && landingProductDTag
            ? landingProductDTag
            : undefined,
        shopSlug,
        fontHeading: customFontHeadingUrl
          ? undefined
          : fontHeading || undefined,
        fontBody: customFontBodyUrl ? undefined : fontBody || undefined,
        customFontHeadingUrl: customFontHeadingUrl || undefined,
        customFontHeadingName: customFontHeadingName || undefined,
        customFontBodyUrl: customFontBodyUrl || undefined,
        customFontBodyName: customFontBodyName || undefined,
        designTokens,
        neoShadows: neoShadows || undefined,
        sections: sections.length > 0 ? sections : undefined,
        pages: pages.length > 0 ? pages : undefined,
        // Preserve productPageDefaults exactly as it currently exists on the
        // shop event. This field is owned by the Templates tab in Market
        // Management; reading it from the latest relay-context content here
        // ensures concurrent edits from that form are never overwritten by a
        // storefront save.
        productPageDefaults: (existingContent as any)?.storefront
          ?.productPageDefaults,
        footer,
        navLinks: navLinks.length > 0 ? navLinks : undefined,
        navColors:
          navColors.background || navColors.text || navColors.accent
            ? navColors
            : undefined,
        navLayout: Object.values(navLayout).some((v) => v)
          ? navLayout
          : undefined,
        footerColors:
          footerColors.background || footerColors.text || footerColors.accent
            ? footerColors
            : undefined,
        hideShopLink: hideShopLink || undefined,
        showCommunityPage: showCommunityPage || undefined,
        showWalletPage: showWalletPage || undefined,
        showBlogPage: showBlogPage || undefined,
        // Only write the object when it differs from the defaults
        // (assistant on for everyone) so untouched profiles stay byte-clean.
        assistantVisibility:
          !assistantBuyers || !assistantSeller
            ? {
                buyers: assistantBuyers ? undefined : false,
                seller: assistantSeller ? undefined : false,
              }
            : undefined,
        blogPage:
          blogPageSections.length > 0
            ? { sections: blogPageSections }
            : undefined,
        emailPopup: emailPopup.enabled ? emailPopup : undefined,
        seoMeta: buildSeoMetaForSave(data),
        paymentMethodOrder:
          JSON.stringify(orderedPaymentMethodGroups(paymentMethodOrder)) !==
          JSON.stringify(DEFAULT_PAYMENT_METHOD_ORDER)
            ? orderedPaymentMethodGroups(paymentMethodOrder)
            : undefined,
        // Only persist the opt-out when the seller actually has another
        // payment method (card or fiat) — matches the disabled-checkbox UI and
        // the checkout fail-safe, so the stored value can never drift to a
        // state that would leave buyers unable to pay.
        acceptBitcoin:
          !acceptBitcoin &&
          (hasStripeAccount ||
            Object.keys(
              profileContext.profileData.get(userPubkey || "")?.content
                ?.fiat_options || {}
            ).length > 0)
            ? false
            : undefined,
        // Opt-IN (inverse of acceptBitcoin): only persist when enabled;
        // absent/false = escrow not offered (default, byte-stable events).
        acceptsEscrow: acceptsEscrow ? true : undefined,
      });
      transformedData.storefront = storefrontConfig;
    }

    // Must be checked before the save writes the stall.
    const isNewStall = !existingShop && (await hasNoSavedStall(userPubkey!));
    const saveConfirmed = await createNostrShopEvent(
      nostr!,
      signer!,
      JSON.stringify(transformedData)
    );
    if (isNewStall && saveConfirmed) stallSignupCompleted();
    shopContext.updateShopData({
      pubkey: userPubkey!,
      content: transformedData,
      created_at: 0,
    });

    if (shopSlug) {
      handleSaveSlug();
    }

    if (notificationEmail) {
      try {
        const signedEvent = await signer!.sign(
          createSellerActionAuthEventTemplate(
            userPubkey!,
            "notification-email-write"
          )
        );
        await fetch("/api/email/notification-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pubkey: userPubkey,
            email: notificationEmail,
            role: "seller",
            signedEvent,
          }),
        });
      } catch (e) {
        console.error("Failed to save notification email:", e);
      }
    }

    setIsUploadingShopProfile(false);
    setIsSaved(true);

    if (isOnboarding) {
      // Advance to the first-product step, preserving the plan/migrate params
      // the page-level "Finish (or skip)" button carries.
      const params = new URLSearchParams();
      const planParam = router.query?.plan as string | undefined;
      const migrateParam = router.query?.migrate as string | undefined;
      if (planParam) params.set("plan", planParam);
      if (migrateParam) params.set("migrate", migrateParam);
      const qs = params.toString();
      router.push(`/onboarding/first-product${qs ? `?${qs}` : ""}`);
    }
  };

  const handleHeadingFontUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setFontUploadingHeading(true);
      const { blossomServers } = getLocalStorageData() || {};
      const tags = await blossomUpload(
        file,
        false,
        signer!,
        blossomServers || ["https://cdn.nostrcheck.me"]
      );
      const urlTag = tags.find((t) => t[0] === "url");
      if (!urlTag?.[1]) throw new Error("Upload returned no URL");
      setCustomFontHeadingUrl(urlTag[1]);
      setCustomFontHeadingName(file.name);
      setFontHeading("");
    } catch (err) {
      console.error("Font upload failed:", err);
    } finally {
      setFontUploadingHeading(false);
      e.target.value = "";
    }
  };

  const handleBodyFontUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setFontUploadingBody(true);
      const { blossomServers } = getLocalStorageData() || {};
      const tags = await blossomUpload(
        file,
        false,
        signer!,
        blossomServers || ["https://cdn.nostrcheck.me"]
      );
      const urlTag = tags.find((t) => t[0] === "url");
      if (!urlTag?.[1]) throw new Error("Upload returned no URL");
      setCustomFontBodyUrl(urlTag[1]);
      setCustomFontBodyName(file.name);
      setFontBody("");
    } catch (err) {
      console.error("Font upload failed:", err);
    } finally {
      setFontUploadingBody(false);
      e.target.value = "";
    }
  };

  if (isFetchingShop) {
    return <SelfSownSpinner />;
  }

  return (
    <>
      <div className="mx-auto mb-8 lg:max-w-[600px]">
        <div className="bg-primary-green relative flex h-48 items-center justify-center overflow-hidden rounded-xl border-3 border-black">
          {watchBanner ? (
            <img
              alt={"Stall Banner Image"}
              src={watchBanner}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <span className="z-10 text-sm text-white/70">
              Recommended: 1400 x 400px
            </span>
          )}
          <FileUploaderButton
            className={`absolute right-2 bottom-2 z-20 ${WHITEBUTTONCLASSNAMES}`}
            imgCallbackOnUpload={(imgUrl) => setValue("banner", imgUrl)}
          >
            Upload Banner
          </FileUploaderButton>
          {watchBanner && (
            <span className="absolute bottom-2 left-2 z-20 rounded bg-black/60 px-2 py-1 text-xs text-white">
              Recommended: 1400 × 400 px
            </span>
          )}
        </div>

        <div className="flex flex-col items-center justify-center">
          <div className="relative mt-[-4rem] h-32 w-32">
            <div className="relative h-full w-full overflow-hidden rounded-full border-4 border-black bg-white">
              {watchPicture ? (
                <Image
                  src={watchPicture}
                  alt="Stall Logo"
                  className="h-full w-full rounded-full object-cover"
                  classNames={{
                    wrapper: "!max-w-full w-full h-full",
                  }}
                />
              ) : (
                <Image
                  src={defaultImage}
                  alt="Stall Logo"
                  className="h-full w-full rounded-full object-cover"
                  classNames={{
                    wrapper: "!max-w-full w-full h-full",
                  }}
                />
              )}
            </div>
            <FileUploaderButton
              isIconOnly={true}
              ariaLabel="Upload stall logo"
              className={`absolute right-0 bottom-0 z-20 !h-10 !w-10 !min-w-10 ${WHITEBUTTONCLASSNAMES}`}
              imgCallbackOnUpload={(imgUrl) => setValue("picture", imgUrl)}
            />
          </div>
          <p className="mt-2 text-xs text-gray-500">
            Stall logo, recommended: 400 × 400 px (square)
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(onSubmit as any)(e)}
        className="space-y-6"
      >
        <div className="mx-auto space-y-6 lg:max-w-[600px]">
          <Controller
            name="name"
            control={control}
            rules={{
              maxLength: {
                value: 50,
                message: "This input exceed maxLength of 50.",
              },
            }}
            render={({
              field: { onChange, onBlur, value },
              fieldState: { error },
            }) => {
              const isErrored = error !== undefined;
              const errorMessage: string = error?.message ? error.message : "";
              return (
                <div>
                  <label className="mb-2 block text-base font-bold text-black">
                    Stall Name
                  </label>
                  <Input
                    classNames={{
                      inputWrapper:
                        "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                      input: "text-base !text-black",
                    }}
                    variant="bordered"
                    fullWidth={true}
                    isInvalid={isErrored}
                    errorMessage={errorMessage}
                    placeholder="Add your shop's name..."
                    onChange={onChange}
                    onBlur={onBlur}
                    value={value}
                  />
                </div>
              );
            }}
          />

          <div>
            <label className="mb-2 block text-base font-bold text-black">
              Notification Email
            </label>
            <Input
              classNames={{
                inputWrapper:
                  "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                input: "text-base !text-black",
              }}
              variant="bordered"
              fullWidth={true}
              type="email"
              placeholder="Email for order notifications..."
              value={notificationEmail}
              onChange={(e) => setNotificationEmail(e.target.value)}
            />
            <p className="mt-1 text-xs text-gray-500">
              Receive email alerts when customers place orders
            </p>
          </div>

          <div>
            <label className="mb-2 block text-base font-bold text-black">
              Free Shipping Threshold
            </label>
            <p className="mb-3 text-sm text-gray-500">
              Set a minimum order amount to offer free shipping. When a buyer's
              order total from your shop reaches this amount, shipping costs
              will be waived.
            </p>
            <div className="flex gap-3">
              <div className="flex-1">
                <Input
                  classNames={{
                    inputWrapper:
                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                    input: "text-base !text-black",
                  }}
                  variant="bordered"
                  fullWidth={true}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 50.00"
                  value={freeShippingThreshold}
                  onChange={(e) => setFreeShippingThreshold(e.target.value)}
                />
              </div>
              <div className="w-32">
                <Select
                  classNames={{
                    trigger:
                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white",
                    value: "text-base !text-black",
                    popoverContent: "border-2 border-black rounded-lg bg-white",
                    listbox: "!text-black",
                  }}
                  variant="bordered"
                  selectedKeys={[freeShippingCurrency]}
                  onChange={(e) => {
                    if (e.target.value) setFreeShippingCurrency(e.target.value);
                  }}
                  aria-label="Currency"
                >
                  {CURRENCY_OPTIONS.map((currency) => (
                    <SelectItem key={currency} className="text-black">
                      {currency}
                    </SelectItem>
                  ))}
                </Select>
              </div>
            </div>
            {freeShippingThreshold && parseFloat(freeShippingThreshold) > 0 && (
              <p className="mt-2 text-sm text-green-600">
                Shoppers will get free shipping on orders of{" "}
                {parseFloat(freeShippingThreshold).toFixed(2)}{" "}
                {freeShippingCurrency} or more from your shop.
              </p>
            )}
          </div>

          {(() => {
            const fiatMethods = userPubkey
              ? Object.keys(
                  profileContext.profileData.get(userPubkey)?.content
                    ?.fiat_options || {}
                ).map((key) => ({
                  key,
                  // "Apple Pay" here is a nominative payment-method label in a
                  // settings form, not an advertising placement — exempt from
                  // Apple's service-notice rule (registry + rationale:
                  // __tests__/pages/apple-pay-marks.test.ts).
                  label:
                    (
                      {
                        cash: "Cash",
                        venmo: "Venmo",
                        zelle: "Zelle",
                        cashapp: "Cash App",
                        applepay: "Apple Pay",
                        googlepay: "Google Pay",
                        paypal: "PayPal",
                      } as Record<string, string>
                    )[key] || key,
                }))
              : [];
            const availableMethods = [
              { key: "bitcoin", label: "Bitcoin (Lightning / Cashu / NWC)" },
              ...(hasStripeAccount
                ? [{ key: "stripe", label: "Card (Stripe)" }]
                : []),
              ...fiatMethods,
            ];
            if (availableMethods.length <= 1) return null;
            return (
              <div>
                <label className="mb-2 block text-base font-bold text-black">
                  Payment Method Discounts
                </label>
                <p className="mb-3 text-sm text-gray-500">
                  Offer flat percentage discounts for specific payment methods.
                  Shoppers will see the discounted price on each payment button
                  at checkout.
                </p>
                <div className="space-y-3">
                  {availableMethods.map((method) => (
                    <div key={method.key} className="flex items-center gap-3">
                      <span className="w-56 text-sm font-medium text-black">
                        {method.label}
                      </span>
                      <div className="flex-1">
                        <Input
                          classNames={{
                            inputWrapper:
                              "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                            input: "text-base !text-black",
                          }}
                          variant="bordered"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          placeholder="0"
                          value={paymentMethodDiscounts[method.key] || ""}
                          onChange={(e) => {
                            setPaymentMethodDiscounts((prev) => ({
                              ...prev,
                              [method.key]: e.target.value,
                            }));
                          }}
                          endContent={
                            <span className="text-sm text-gray-500">%</span>
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {Object.entries(paymentMethodDiscounts).some(
                  ([, v]) => parseFloat(v) > 0
                ) && (
                  <p className="mt-2 text-sm text-green-600">
                    Discounts will be shown to buyers on the payment buttons at
                    checkout.
                  </p>
                )}
              </div>
            );
          })()}

          {shopSlug &&
            (() => {
              const fiatMethodCount = userPubkey
                ? Object.keys(
                    profileContext.profileData.get(userPubkey)?.content
                      ?.fiat_options || {}
                  ).length
                : 0;
              const hasOtherPaymentMethod =
                hasStripeAccount || fiatMethodCount > 0;
              const groupLabels: Record<StorefrontPaymentMethodGroup, string> =
                {
                  bitcoin: "Bitcoin (Lightning / Cashu / NWC)",
                  card: "Card (Stripe / Square)",
                  fiat: "Cash / Payment app",
                };
              const order = orderedPaymentMethodGroups(paymentMethodOrder);
              const move = (index: number, dir: -1 | 1) => {
                const target = index + dir;
                if (target < 0 || target >= order.length) return;
                const next = [...order];
                [next[index], next[target]] = [next[target]!, next[index]!];
                setPaymentMethodOrder(next);
              };
              return (
                <div className="space-y-6">
                  <div>
                    <label className="mb-2 block text-base font-bold text-black">
                      Checkout Button Order
                    </label>
                    <p className="mb-3 text-sm text-gray-500">
                      Choose the order buyers see the payment buttons at
                      checkout. The group at the top shows first.
                    </p>
                    <div className="space-y-2">
                      {order.map((group, index) => (
                        <div
                          key={group}
                          className="flex items-center gap-3 rounded-lg border-3 border-black bg-white p-3"
                        >
                          <span className="flex-1 text-sm font-medium text-black">
                            {index + 1}. {groupLabels[group]}
                          </span>
                          <button
                            type="button"
                            aria-label={`Move ${groupLabels[group]} up`}
                            disabled={index === 0}
                            onClick={() => move(index, -1)}
                            className="flex h-8 w-8 items-center justify-center rounded-md border-2 border-black bg-white text-lg font-bold text-black disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${groupLabels[group]} down`}
                            disabled={index === order.length - 1}
                            onClick={() => move(index, 1)}
                            className="flex h-8 w-8 items-center justify-center rounded-md border-2 border-black bg-white text-lg font-bold text-black disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            ↓
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                      <input
                        type="checkbox"
                        checked={hasOtherPaymentMethod ? acceptBitcoin : true}
                        disabled={!hasOtherPaymentMethod}
                        onChange={(e) => setAcceptBitcoin(e.target.checked)}
                        className="ss-toggle h-4 w-4 rounded border-gray-300 disabled:opacity-50"
                      />
                      Accept Bitcoin payments
                    </label>
                    <p className="ml-7 text-sm text-gray-500">
                      Shows the Lightning, Cashu, and NWC buttons at checkout.
                      {!hasOtherPaymentMethod && (
                        <span className="mt-1 block">
                          To turn Bitcoin off, first add a card (Stripe) or a
                          cash / payment-app method — otherwise buyers would
                          have no way to pay.
                        </span>
                      )}
                    </p>
                  </div>

                  {isEscrowClientEnabled() && (
                    <div>
                      <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                        <input
                          type="checkbox"
                          checked={acceptsEscrow}
                          onChange={(e) => setAcceptsEscrow(e.target.checked)}
                          className="ss-toggle h-4 w-4 rounded border-gray-300"
                        />
                        Accept escrow payments
                      </label>
                      <p className="ml-7 text-sm text-gray-500">
                        Lets buyers lock their Cashu payment in escrow: funds
                        are released to you when the order completes, and the
                        buyer can reclaim them after the lock expires if it
                        never does.
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}

          {isOnboarding && (
            <div className="rounded-lg border-3 border-black bg-gray-50 p-4">
              <p className="text-sm text-gray-600">
                <span className="font-bold text-black">
                  Custom storefront & page settings
                </span>{" "}
                are available after onboarding in your shop settings.
              </p>
            </div>
          )}
        </div>

        {!isOnboarding && (
          <>
            <div className="border-t-4 border-black pt-6">
              <div className="flex items-start gap-6 lg:gap-0">
                <div className="w-full lg:h-[calc(100vh-6rem)] lg:w-[45%] lg:overflow-y-auto lg:pr-6">
                  <h2 className="mb-4 text-xl font-bold text-black">
                    Stall Settings
                  </h2>
                  <p className="mb-6 text-sm text-gray-500">
                    Customize your standalone shop page. Shoppers can visit your
                    storefront directly for a branded shopping experience.
                  </p>

                  {!storefrontAuthenticated ? (
                    <div className="flex flex-col items-center rounded-lg border-4 border-dashed border-gray-300 bg-gray-50 py-12">
                      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border-3 border-black bg-white">
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          fill="none"
                          viewBox="0 0 24 24"
                          strokeWidth={2}
                          stroke="currentColor"
                          className="h-8 w-8 text-black"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"
                          />
                        </svg>
                      </div>
                      <h3 className="mb-2 text-lg font-bold text-black">
                        Listing Password Required
                      </h3>
                      <p className="mb-6 max-w-sm text-center text-sm text-gray-500">
                        Enter your listing password to access storefront
                        customization settings.
                      </p>
                      <Button
                        className={BLUEBUTTONCLASSNAMES}
                        type="button"
                        onPress={() => setStorefrontPasswordModal(true)}
                      >
                        Enter Password
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="mb-6">
                        <label className="mb-2 block text-base font-bold text-black">
                          Stall URL Slug
                        </label>
                        <div className="flex gap-3">
                          <div className="flex-1">
                            <Input
                              classNames={{
                                inputWrapper: joinClassNames(
                                  "border-3 rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                  shopSlugRequired
                                    ? "border-red-500"
                                    : "border-black"
                                ),
                                input: "text-base !text-black",
                              }}
                              variant="bordered"
                              fullWidth={true}
                              placeholder="my-farm-shop"
                              value={shopSlug}
                              onChange={(e) => {
                                setShopSlug(
                                  e.target.value
                                    .toLowerCase()
                                    .replace(/[^a-z0-9-]/g, "-")
                                );
                                setSlugStatus("idle");
                                setShopSlugRequired(false);
                              }}
                              startContent={
                                <span className="text-sm text-gray-400">
                                  {`${SITE_HOST}/stall/`}
                                </span>
                              }
                            />
                          </div>
                        </div>
                        {slugStatus === "saved" && (
                          <p className="mt-1 text-sm text-green-600">
                            Stall URL saved!
                          </p>
                        )}
                        {slugStatus === "error" && (
                          <p className="mt-1 text-sm text-red-600">
                            {slugError}
                          </p>
                        )}
                        {shopSlugRequired && (
                          <p className="mt-1 text-sm text-red-600">
                            A shop URL slug is required before saving.
                          </p>
                        )}
                        {shopSlug && slugStatus !== "error" && (
                          <p className="mt-1 text-xs text-gray-400">
                            Your shop will also be available at {shopSlug}
                            {`.${SITE_HOST}`}
                          </p>
                        )}
                      </div>

                      <AdvancedStorefrontGate membership={membership}>
                        <div className="mb-6">
                          <CustomDomainSection />
                        </div>
                        <TemplateGallery
                          key={userPubkey}
                          brand={{
                            name: watch("name") || "",
                            about: watch("about") || "",
                            picture: watchPicture,
                            banner: watchBanner,
                          }}
                          draft={{
                            colorScheme,
                            navColors,
                            footerColors,
                            navLayout,
                            designTokens,
                            neoShadows,
                            productLayout,
                            landingPageStyle,
                            landingPageMode,
                            landingProductDTag,
                            sections,
                            fontHeading,
                            fontBody,
                            customFontHeadingUrl,
                            customFontBodyUrl,
                          }}
                          onChange={(next) => {
                            // A late relay or DB hydration must not overwrite an applied draft.
                            hasLoadedShopRef.current = true;
                            contextLoadedRef.current = true;
                            setColorScheme(next.colorScheme!);
                            setIsCustomColorScheme(true);
                            setNavColors(next.navColors!);
                            setFooterColors(next.footerColors!);
                            setNavLayout(next.navLayout!);
                            setDesignTokens(next.designTokens);
                            setNeoShadows(!!next.neoShadows);
                            setProductLayout(next.productLayout!);
                            setLandingPageStyle(next.landingPageStyle!);
                            setLandingPageMode(
                              next.landingPageMode ?? "default"
                            );
                            setLandingProductDTag(
                              next.landingProductDTag ?? ""
                            );
                            setSections(next.sections!);
                            setFontHeading(next.fontHeading ?? "");
                            setFontBody(next.fontBody ?? "");
                          }}
                        />

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Color Scheme
                          </label>
                          <div className="mb-3 flex flex-wrap gap-2">
                            {COLOR_PRESETS.map((preset) => {
                              const isActive =
                                !isCustomColorScheme &&
                                JSON.stringify(colorScheme) ===
                                  JSON.stringify(preset.colors);
                              return (
                                <button
                                  key={preset.name}
                                  type="button"
                                  onClick={() => {
                                    setColorScheme(preset.colors);
                                    setIsCustomColorScheme(false);
                                  }}
                                  className={joinClassNames(
                                    "flex items-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-medium transition-all",
                                    isActive
                                      ? "shadow-neo border-black"
                                      : "border-gray-300 hover:border-black"
                                  )}
                                >
                                  <div className="flex gap-1">
                                    <div
                                      className="h-4 w-4 rounded-full border"
                                      style={{
                                        backgroundColor: preset.colors.primary,
                                      }}
                                    />
                                    <div
                                      className="h-4 w-4 rounded-full border"
                                      style={{
                                        backgroundColor:
                                          preset.colors.secondary,
                                      }}
                                    />
                                    <div
                                      className="h-4 w-4 rounded-full border"
                                      style={{
                                        backgroundColor: preset.colors.accent,
                                      }}
                                    />
                                  </div>
                                  {preset.name}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => setIsCustomColorScheme(true)}
                              className={joinClassNames(
                                "flex items-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-medium transition-all",
                                isCustomColorScheme
                                  ? "shadow-neo border-black"
                                  : "border-gray-300 hover:border-black"
                              )}
                            >
                              <div className="flex gap-1">
                                <div
                                  className="h-4 w-4 rounded-full border"
                                  style={{
                                    backgroundColor: colorScheme.primary,
                                  }}
                                />
                                <div
                                  className="h-4 w-4 rounded-full border"
                                  style={{
                                    backgroundColor: colorScheme.secondary,
                                  }}
                                />
                                <div
                                  className="h-4 w-4 rounded-full border"
                                  style={{
                                    backgroundColor: colorScheme.accent,
                                  }}
                                />
                              </div>
                              Custom
                            </button>
                          </div>
                          {isCustomColorScheme && (
                            <div className="grid grid-cols-1 gap-3 rounded-lg border-2 border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
                              {[
                                {
                                  key: "primary" as const,
                                  label: "Primary",
                                  hint: "Buttons, links, active tabs, and accents",
                                },
                                {
                                  key: "secondary" as const,
                                  label: "Secondary",
                                  hint: "Hero background, default navbar/footer base",
                                },
                                {
                                  key: "accent" as const,
                                  label: "Accent",
                                  hint: "Highlights, badges, and hover effects",
                                },
                                {
                                  key: "background" as const,
                                  label: "Background",
                                  hint: "Main page background and card surfaces",
                                },
                                {
                                  key: "text" as const,
                                  label: "Text",
                                  hint: "Headings, body text, and labels",
                                },
                              ].map(({ key, label, hint }) => (
                                <div
                                  key={key}
                                  className="flex items-start gap-2"
                                >
                                  <input
                                    type="color"
                                    value={colorScheme[key]}
                                    onChange={(e) =>
                                      setColorScheme((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    className="mt-0.5 h-8 w-8 shrink-0 cursor-pointer rounded border-2 border-black"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-medium text-gray-700">
                                        {label}
                                      </span>
                                      <span className="text-xs text-gray-400">
                                        {colorScheme[key]}
                                      </span>
                                    </div>
                                    <p className="text-xs leading-tight text-gray-400">
                                      {hint}
                                    </p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <ContrastWarning
                          bg={colorScheme.background}
                          text={colorScheme.text}
                          fix={(text) => {
                            setColorScheme({ ...colorScheme, text });
                            setIsCustomColorScheme(true);
                          }}
                        />
                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Navbar Colors
                          </label>
                          <p className="mb-3 text-sm text-gray-500">
                            Override the default colors for your navigation bar.
                            Leave empty to use the general color scheme.
                          </p>
                          <ContrastWarning
                            bg={navColors.background || colorScheme.secondary}
                            text={navColors.text || colorScheme.background}
                            fix={(text) =>
                              setNavColors((prev) => ({ ...prev, text }))
                            }
                          />
                          <div className="grid grid-cols-1 gap-3 rounded-lg border-2 border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
                            {[
                              {
                                key: "background" as const,
                                label: "Background",
                                hint: "Navbar background fill",
                              },
                              {
                                key: "text" as const,
                                label: "Text",
                                hint: "Stall name, links, and icons",
                              },
                              {
                                key: "accent" as const,
                                label: "Accent",
                                hint: "Active link highlight and badges",
                              },
                            ].map(({ key, label, hint }) => (
                              <div key={key} className="flex items-start gap-2">
                                <input
                                  type="color"
                                  value={
                                    navColors[key] ||
                                    (key === "background"
                                      ? colorScheme.secondary
                                      : key === "text"
                                        ? colorScheme.background
                                        : colorScheme.primary)
                                  }
                                  onChange={(e) =>
                                    setNavColors((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  className="mt-0.5 h-8 w-8 shrink-0 cursor-pointer rounded border-2 border-black"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-medium text-gray-700">
                                      {label}
                                    </span>
                                    <span className="text-xs text-gray-400">
                                      {navColors[key] || "default"}
                                    </span>
                                  </div>
                                  <p className="text-xs leading-tight text-gray-400">
                                    {hint}
                                  </p>
                                </div>
                                {navColors[key] && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setNavColors((prev) => ({
                                        ...prev,
                                        [key]: "",
                                      }))
                                    }
                                    className="ml-auto text-xs text-gray-400 hover:text-red-500"
                                    title="Reset to default"
                                  >
                                    <XMarkIcon
                                      aria-hidden="true"
                                      className="inline h-[1em] w-[1em] align-[-0.125em]"
                                    />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Footer Colors
                          </label>
                          <p className="mb-3 text-sm text-gray-500">
                            Override the default colors for your footer. Leave
                            empty to use the general color scheme.
                          </p>
                          <ContrastWarning
                            bg={
                              footerColors.background || colorScheme.secondary
                            }
                            text={footerColors.text || colorScheme.background}
                            fix={(text) =>
                              setFooterColors((prev) => ({ ...prev, text }))
                            }
                          />
                          <div className="grid grid-cols-1 gap-3 rounded-lg border-2 border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
                            {[
                              {
                                key: "background" as const,
                                label: "Background",
                                hint: "Footer background fill",
                              },
                              {
                                key: "text" as const,
                                label: "Text",
                                hint: "Footer text, links, and labels",
                              },
                              {
                                key: "accent" as const,
                                label: "Accent",
                                hint: "Social icons, powered-by link",
                              },
                            ].map(({ key, label, hint }) => (
                              <div key={key} className="flex items-start gap-2">
                                <input
                                  type="color"
                                  value={
                                    footerColors[key] ||
                                    (key === "background"
                                      ? colorScheme.secondary
                                      : key === "text"
                                        ? colorScheme.background
                                        : colorScheme.primary)
                                  }
                                  onChange={(e) =>
                                    setFooterColors((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  className="mt-0.5 h-8 w-8 shrink-0 cursor-pointer rounded border-2 border-black"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-medium text-gray-700">
                                      {label}
                                    </span>
                                    <span className="text-xs text-gray-400">
                                      {footerColors[key] || "default"}
                                    </span>
                                  </div>
                                  <p className="text-xs leading-tight text-gray-400">
                                    {hint}
                                  </p>
                                </div>
                                {footerColors[key] && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFooterColors((prev) => ({
                                        ...prev,
                                        [key]: "",
                                      }))
                                    }
                                    className="ml-auto text-xs text-gray-400 hover:text-red-500"
                                    title="Reset to default"
                                  >
                                    <XMarkIcon
                                      aria-hidden="true"
                                      className="inline h-[1em] w-[1em] align-[-0.125em]"
                                    />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Landing Page Style
                          </label>
                          <div className="grid grid-cols-3 gap-3">
                            {[
                              {
                                value: "hero" as const,
                                label: "Hero",
                                desc: "Large banner with shop info overlay",
                              },
                              {
                                value: "classic" as const,
                                label: "Classic",
                                desc: "Banner image with info below",
                              },
                              {
                                value: "minimal" as const,
                                label: "Minimal",
                                desc: "Clean, simple header",
                              },
                            ].map((style) => (
                              <button
                                key={style.value}
                                type="button"
                                onClick={() =>
                                  handleLandingPageStyleChange(style.value)
                                }
                                className={joinClassNames(
                                  "rounded-lg border-2 p-2 text-center transition-all",
                                  landingPageStyle === style.value
                                    ? "shadow-neo border-black"
                                    : "border-gray-300 hover:border-black"
                                )}
                              >
                                <div className="mb-2 flex justify-center">
                                  <LandingPagePreviewSvg
                                    variant={style.value}
                                  />
                                </div>
                                <span className="block text-sm font-bold text-black">
                                  {style.label}
                                </span>
                                <span className="block text-xs leading-tight text-gray-500">
                                  {style.desc}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Storefront Home Page
                          </label>
                          <p className="mb-3 text-xs text-gray-500">
                            Choose what visitors see at your storefront root.
                            &quot;Landing page&quot; shows your normal shop
                            landing. &quot;Single product&quot; serves one
                            product&apos;s page directly at the root.
                          </p>
                          <div className="grid grid-cols-2 gap-3">
                            {[
                              {
                                value: "default" as const,
                                label: "Landing page",
                                desc: "Your normal shop landing",
                              },
                              {
                                value: "product" as const,
                                label: "Single product",
                                desc: "Feature one product at the root",
                              },
                            ].map((mode) => (
                              <button
                                key={mode.value}
                                type="button"
                                onClick={() => setLandingPageMode(mode.value)}
                                className={joinClassNames(
                                  "rounded-lg border-2 p-3 text-center transition-all",
                                  landingPageMode === mode.value
                                    ? "shadow-neo border-black"
                                    : "border-gray-300 hover:border-black"
                                )}
                              >
                                <span className="block text-sm font-bold text-black">
                                  {mode.label}
                                </span>
                                <span className="block text-xs leading-tight text-gray-500">
                                  {mode.desc}
                                </span>
                              </button>
                            ))}
                          </div>
                          {landingPageMode === "product" && (
                            <div className="mt-3">
                              <label className="mb-1 block text-sm font-bold text-black">
                                Product to feature
                              </label>
                              <select
                                value={landingProductDTag}
                                onChange={(e) =>
                                  setLandingProductDTag(e.target.value)
                                }
                                className="w-full rounded-lg border-2 border-black bg-white p-2 text-sm text-black"
                              >
                                <option value="">Select a product…</option>
                                {sellerProducts
                                  .filter((p) => p.d)
                                  .map((p) => (
                                    <option key={p.d} value={p.d as string}>
                                      {p.title || p.d}
                                    </option>
                                  ))}
                              </select>
                              {!landingProductDTag && (
                                <p className="mt-1 text-xs text-amber-600">
                                  Select a product, or your storefront falls
                                  back to the normal landing page.
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Product Layout
                          </label>
                          <div className="grid grid-cols-3 gap-3">
                            {[
                              {
                                value: "grid" as const,
                                label: "Grid",
                                desc: "Products in a grid",
                              },
                              {
                                value: "list" as const,
                                label: "List",
                                desc: "Products in a list",
                              },
                              {
                                value: "featured" as const,
                                label: "Featured",
                                desc: "Hero product + grid",
                              },
                            ].map((layout) => (
                              <button
                                key={layout.value}
                                type="button"
                                onClick={() =>
                                  handleProductLayoutChange(layout.value)
                                }
                                className={joinClassNames(
                                  "rounded-lg border-2 p-2 text-center transition-all",
                                  productLayout === layout.value
                                    ? "shadow-neo border-black"
                                    : "border-gray-300 hover:border-black"
                                )}
                              >
                                <div className="mb-2 flex justify-center">
                                  <ProductLayoutPreviewSvg
                                    variant={layout.value}
                                  />
                                </div>
                                <span className="block text-sm font-bold text-black">
                                  {layout.label}
                                </span>
                                <span className="block text-xs leading-tight text-gray-500">
                                  {layout.desc}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Fonts
                          </label>
                          <p className="mb-1 text-sm text-gray-500">
                            Choose a Google Font or upload your own custom font
                            file for headings and body text.
                          </p>
                          <p className="mb-3 text-xs text-gray-400">
                            Accepted formats: .woff2 (recommended), .woff, .ttf,
                            .otf. Upload a single font file per slot. For best
                            results, use a{" "}
                            <span className="font-medium text-gray-500">
                              variable font
                            </span>{" "}
                            file (one file containing multiple weights). A
                            single-weight font will work but all text will
                            render in that one weight (e.g., Regular only).
                          </p>
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-xs font-medium text-gray-500">
                                Heading Font
                              </label>
                              {customFontHeadingUrl ? (
                                <div className="flex items-center gap-2 rounded-lg border-3 border-black bg-white px-3 py-2">
                                  <span className="min-w-0 flex-1 truncate text-sm text-black">
                                    {customFontHeadingName || "Custom font"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCustomFontHeadingUrl("");
                                      setCustomFontHeadingName("");
                                    }}
                                    className="shrink-0 text-xs text-gray-400 hover:text-red-500"
                                  >
                                    Remove
                                  </button>
                                </div>
                              ) : (
                                <FontPicker
                                  label="Heading"
                                  value={fontHeading}
                                  onChange={setFontHeading}
                                  options={GOOGLE_FONT_OPTIONS}
                                />
                              )}
                              {!customFontHeadingUrl && (
                                <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-xs text-gray-500 hover:text-black">
                                  <input
                                    type="file"
                                    accept=".woff2,.woff,.ttf,.otf"
                                    className="hidden"
                                    onChange={(e) =>
                                      void handleHeadingFontUpload(e)
                                    }
                                  />
                                  {fontUploadingHeading ? (
                                    <span className="text-xs text-gray-400">
                                      Uploading...
                                    </span>
                                  ) : (
                                    <>
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        strokeWidth={1.5}
                                        stroke="currentColor"
                                        className="h-3.5 w-3.5"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
                                        />
                                      </svg>
                                      Or upload custom font
                                    </>
                                  )}
                                </label>
                              )}
                            </div>
                            <div>
                              <label className="mb-1 block text-xs font-medium text-gray-500">
                                Body Font
                              </label>
                              {customFontBodyUrl ? (
                                <div className="flex items-center gap-2 rounded-lg border-3 border-black bg-white px-3 py-2">
                                  <span className="min-w-0 flex-1 truncate text-sm text-black">
                                    {customFontBodyName || "Custom font"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCustomFontBodyUrl("");
                                      setCustomFontBodyName("");
                                    }}
                                    className="shrink-0 text-xs text-gray-400 hover:text-red-500"
                                  >
                                    Remove
                                  </button>
                                </div>
                              ) : (
                                <FontPicker
                                  label="Body"
                                  value={fontBody}
                                  onChange={setFontBody}
                                  options={GOOGLE_FONT_OPTIONS}
                                />
                              )}
                              {!customFontBodyUrl && (
                                <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-xs text-gray-500 hover:text-black">
                                  <input
                                    type="file"
                                    accept=".woff2,.woff,.ttf,.otf"
                                    className="hidden"
                                    onChange={(e) =>
                                      void handleBodyFontUpload(e)
                                    }
                                  />
                                  {fontUploadingBody ? (
                                    <span className="text-xs text-gray-400">
                                      Uploading...
                                    </span>
                                  ) : (
                                    <>
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        strokeWidth={1.5}
                                        stroke="currentColor"
                                        className="h-3.5 w-3.5"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
                                        />
                                      </svg>
                                      Or upload custom font
                                    </>
                                  )}
                                </label>
                              )}
                            </div>
                          </div>
                        </div>

                        <TokenEditor
                          value={designTokens}
                          onChange={setDesignTokens}
                        />
                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={neoShadows}
                              onChange={(e) => setNeoShadows(e.target.checked)}
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Neo-brutalist Card Shadows
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Adds a hard offset shadow to bordered cards across
                            your stall, the same look used on the main Self-sown
                            marketplace.
                          </p>
                        </div>

                        <div className="mb-6">
                          <PageEditor
                            palette={colorScheme}
                            pages={pages}
                            onChange={setPages}
                            navLinks={navLinks}
                            onNavLinksChange={setNavLinks}
                            sellerProducts={sellerProducts}
                            shopPubkey={userPubkey}
                            hasSellerEmail={notificationEmail.trim().length > 0}
                            showBlogPage={showBlogPage}
                            blogPageSections={blogPageSections}
                            onBlogPageSectionsChange={setBlogPageSections}
                          />
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Navigation Layout
                          </label>
                          <p className="mb-3 text-sm text-gray-500">
                            Control where your logo sits, how your shortcut
                            links are aligned and spaced, and (when the logo is
                            stacked) which row holds the cart and sign-in
                            buttons. Cart and account always stay
                            right-justified.
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-sm font-bold text-black">
                                Logo position
                              </label>
                              <select
                                value={navLayout.logoPosition || ""}
                                onChange={(e) =>
                                  setNavLayout((prev) => ({
                                    ...prev,
                                    logoPosition: (e.target.value ||
                                      undefined) as StorefrontNavLayout["logoPosition"],
                                  }))
                                }
                                className="w-full rounded-lg border-2 border-black bg-white p-2 text-sm text-black"
                              >
                                <option value="">Left (default)</option>
                                <option value="center">Centered</option>
                                <option value="above">Above shortcuts</option>
                                <option value="below">Below shortcuts</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-sm font-bold text-black">
                                Shortcut alignment
                              </label>
                              <select
                                value={navLayout.linkAlignment || ""}
                                onChange={(e) =>
                                  setNavLayout((prev) => ({
                                    ...prev,
                                    linkAlignment: (e.target.value ||
                                      undefined) as StorefrontNavLayout["linkAlignment"],
                                  }))
                                }
                                className="w-full rounded-lg border-2 border-black bg-white p-2 text-sm text-black"
                              >
                                <option value="">Default</option>
                                <option value="left">Left</option>
                                <option value="center">Center</option>
                                <option value="right">Right</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-sm font-bold text-black">
                                Shortcut spacing
                              </label>
                              <select
                                value={navLayout.linkSpacing || ""}
                                onChange={(e) =>
                                  setNavLayout((prev) => ({
                                    ...prev,
                                    linkSpacing: (e.target.value ||
                                      undefined) as StorefrontNavLayout["linkSpacing"],
                                  }))
                                }
                                className="w-full rounded-lg border-2 border-black bg-white p-2 text-sm text-black"
                              >
                                <option value="">Normal (default)</option>
                                <option value="compact">Compact</option>
                                <option value="spacious">Spacious</option>
                              </select>
                            </div>
                            {(navLayout.logoPosition === "above" ||
                              navLayout.logoPosition === "below") && (
                              <div>
                                <label className="mb-1 block text-sm font-bold text-black">
                                  Cart &amp; sign-in row
                                </label>
                                <select
                                  value={navLayout.utilityPosition || ""}
                                  onChange={(e) =>
                                    setNavLayout((prev) => ({
                                      ...prev,
                                      utilityPosition: (e.target.value ||
                                        undefined) as StorefrontNavLayout["utilityPosition"],
                                    }))
                                  }
                                  className="w-full rounded-lg border-2 border-black bg-white p-2 text-sm text-black"
                                >
                                  <option value="">
                                    Logo&apos;s row (default)
                                  </option>
                                  <option value="top">Top row</option>
                                  <option value="bottom">Bottom row</option>
                                </select>
                              </div>
                            )}
                          </div>
                          <div className="mt-3 space-y-3">
                            <div>
                              <label className="flex items-center gap-3 text-sm font-bold text-black">
                                <input
                                  type="checkbox"
                                  checked={navLayout.transparent === true}
                                  onChange={(e) =>
                                    setNavLayout((prev) => ({
                                      ...prev,
                                      transparent:
                                        e.target.checked || undefined,
                                    }))
                                  }
                                  className="ss-toggle h-4 w-4 rounded border-gray-300"
                                />
                                Transparent over top banner
                              </label>
                              <p className="ml-7 text-xs text-gray-500">
                                Blends the nav bar into your landing page&apos;s
                                opening banner or hero, turning solid as
                                visitors scroll. Only applies when your landing
                                page starts with a banner or hero section.
                              </p>
                            </div>
                            <div>
                              <label className="flex items-center gap-3 text-sm font-bold text-black">
                                <input
                                  type="checkbox"
                                  checked={navLayout.hideOnScroll === true}
                                  onChange={(e) =>
                                    setNavLayout((prev) => ({
                                      ...prev,
                                      hideOnScroll:
                                        e.target.checked || undefined,
                                    }))
                                  }
                                  className="ss-toggle h-4 w-4 rounded border-gray-300"
                                />
                                Hide while scrolling down
                              </label>
                              <p className="ml-7 text-xs text-gray-500">
                                Slides the nav bar out of the way as visitors
                                scroll down; it returns the moment they scroll
                                back up.
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={!hideShopLink}
                              onChange={(e) =>
                                setHideShopLink(!e.target.checked)
                              }
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Show Shop Link in Navigation
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Show the built-in &quot;Shop&quot; link in your
                            storefront navigation bar, which opens your full
                            product listing. Turn this off to hide it (your
                            products can still be featured on your home page or
                            custom pages).
                          </p>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={showCommunityPage}
                              onChange={(e) =>
                                setShowCommunityPage(e.target.checked)
                              }
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Show Community Page
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Enable a community page on your storefront that
                            displays your community feed. A
                            &quot;Community&quot; link will be added to your
                            storefront navigation bar.
                          </p>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={showWalletPage}
                              onChange={(e) =>
                                setShowWalletPage(e.target.checked)
                              }
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Show Bitcoin Wallet Page
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Enable a Bitcoin wallet page on your storefront for
                            Cashu ecash payments. A &quot;Wallet&quot; link will
                            be added to your storefront navigation bar.
                          </p>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={showBlogPage}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setShowBlogPage(checked);
                                if (checked && blogPageSections.length === 0) {
                                  setBlogPageSections([
                                    {
                                      id: `section-${Date.now()}`,
                                      type: "blog",
                                      enabled: true,
                                    },
                                  ]);
                                }
                              }}
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Show Blog Page
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Enable a blog page on your storefront to share posts
                            and updates. A &quot;Blog&quot; link will be added
                            to your storefront navigation bar, and you can
                            customize the blog index page from the Pages section
                            above.
                          </p>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={assistantBuyers}
                              onChange={(e) =>
                                setAssistantBuyers(e.target.checked)
                              }
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Show AI Assistant to Shoppers
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Adds a chat bubble to your storefront that helps
                            visitors browse your products, reviews, and discount
                            codes. It can only see your public catalog — never
                            your account or orders. On by default — turn off to
                            hide it.
                          </p>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={assistantSeller}
                              onChange={(e) =>
                                setAssistantSeller(e.target.checked)
                              }
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Show AI Assistant to Me on My Storefront
                          </label>
                          <p className="ml-7 text-sm text-gray-500">
                            Shows your own seller assistant while you browse
                            your storefront. Turn off to hide it there — it
                            stays available everywhere else in the app.
                          </p>
                        </div>

                        <div className="mb-6 rounded-lg border-2 border-gray-200 p-4">
                          <label className="mb-2 flex items-center gap-3 text-base font-bold text-black">
                            <input
                              type="checkbox"
                              checked={emailPopup.enabled}
                              onChange={(e) =>
                                setEmailPopup({
                                  ...emailPopup,
                                  enabled: e.target.checked,
                                })
                              }
                              className="ss-toggle h-4 w-4 rounded border-gray-300"
                            />
                            Email Capture Popup
                          </label>
                          <p className="mb-3 ml-7 text-sm text-gray-500">
                            Show a popup to new visitors offering a discount
                            code in exchange for their email address. Optionally
                            add interactive question flows before the capture
                            step.
                          </p>
                          <p className="mb-3 ml-7 text-sm">
                            <a
                              href="/orders?tab=contacts"
                              className="font-semibold text-blue-600 hover:underline"
                            >
                              View captured contacts →
                            </a>
                          </p>

                          {emailPopup.enabled && (
                            <div className="ml-7 space-y-4 border-t border-gray-100 pt-4">
                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Display Style
                                </label>
                                <div className="flex gap-2">
                                  {(
                                    [
                                      { value: "modal", label: "Modal" },
                                      {
                                        value: "fullscreen",
                                        label: "Full screen",
                                      },
                                    ] as const
                                  ).map((opt) => {
                                    const active =
                                      (emailPopup.displayMode || "modal") ===
                                      opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() =>
                                          setEmailPopup({
                                            ...emailPopup,
                                            displayMode: opt.value,
                                          })
                                        }
                                        className={joinClassNames(
                                          "flex-1 rounded-lg border-2 px-3 py-2 text-sm font-bold transition-colors",
                                          active
                                            ? "border-black bg-black text-white"
                                            : "border-gray-300 bg-white text-black hover:border-black"
                                        )}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                                <p className="mt-1 text-xs text-gray-500">
                                  Modal shows a centered card over a dimmed
                                  page. Full screen covers the whole page with
                                  your text, buttons, and background image.
                                </p>
                              </div>
                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Discount Percentage
                                </label>
                                <div className="flex items-center gap-2">
                                  <Input
                                    type="number"
                                    min={0}
                                    max={100}
                                    classNames={{
                                      inputWrapper:
                                        "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black w-24",
                                      input: "text-base !text-black",
                                    }}
                                    variant="bordered"
                                    value={String(
                                      emailPopup.discountPercentage
                                    )}
                                    onChange={(e) =>
                                      setEmailPopup({
                                        ...emailPopup,
                                        discountPercentage: Math.min(
                                          100,
                                          Math.max(
                                            0,
                                            parseInt(e.target.value) || 0
                                          )
                                        ),
                                      })
                                    }
                                  />
                                  <span className="text-sm font-medium text-gray-600">
                                    % off products
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-gray-500">
                                  Set to 0 if you only want this welcome code to
                                  discount shipping.
                                </p>
                              </div>

                              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                                <label className="flex items-center gap-3 text-sm font-semibold text-black">
                                  <input
                                    type="checkbox"
                                    checked={
                                      (emailPopup.shippingDiscountType ||
                                        "none") !== "none"
                                    }
                                    onChange={(e) =>
                                      setEmailPopup({
                                        ...emailPopup,
                                        shippingDiscountType: e.target.checked
                                          ? "free"
                                          : "none",
                                        shippingDiscountValue: e.target.checked
                                          ? emailPopup.shippingDiscountValue ||
                                            0
                                          : 0,
                                      })
                                    }
                                    className="ss-toggle h-4 w-4 rounded border-gray-300"
                                  />
                                  Also discount shipping
                                </label>
                                {(emailPopup.shippingDiscountType || "none") !==
                                  "none" && (
                                  <div className="mt-3 ml-7 space-y-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <select
                                        className="rounded border border-gray-300 bg-white px-2 py-1 text-sm text-black"
                                        value={
                                          emailPopup.shippingDiscountType ||
                                          "free"
                                        }
                                        onChange={(e) =>
                                          setEmailPopup({
                                            ...emailPopup,
                                            shippingDiscountType: e.target
                                              .value as
                                              | "free"
                                              | "percent"
                                              | "fixed",
                                            shippingDiscountValue:
                                              e.target.value === "free"
                                                ? 0
                                                : emailPopup.shippingDiscountValue ||
                                                  0,
                                          })
                                        }
                                      >
                                        <option value="free">
                                          Free shipping
                                        </option>
                                        <option value="percent">
                                          % off shipping
                                        </option>
                                        <option value="fixed">
                                          Flat amount off shipping
                                        </option>
                                      </select>
                                      {emailPopup.shippingDiscountType !==
                                        "free" && (
                                        <>
                                          <Input
                                            type="number"
                                            min={0}
                                            max={
                                              emailPopup.shippingDiscountType ===
                                              "percent"
                                                ? 100
                                                : undefined
                                            }
                                            step={
                                              emailPopup.shippingDiscountType ===
                                              "fixed"
                                                ? 0.01
                                                : 1
                                            }
                                            classNames={{
                                              inputWrapper:
                                                "border-3 border-black rounded-lg bg-white shadow-none w-28",
                                              input: "text-base !text-black",
                                            }}
                                            variant="bordered"
                                            value={String(
                                              emailPopup.shippingDiscountValue ||
                                                ""
                                            )}
                                            onChange={(e) =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                shippingDiscountValue:
                                                  parseFloat(e.target.value) ||
                                                  0,
                                              })
                                            }
                                          />
                                          <span className="text-sm text-gray-600">
                                            {emailPopup.shippingDiscountType ===
                                            "percent"
                                              ? "% off shipping"
                                              : "off shipping (in buyer's cart currency)"}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Headline (optional)
                                </label>
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  placeholder={`Get ${emailPopup.discountPercentage}% Off Your First Order`}
                                  value={emailPopup.headline || ""}
                                  onChange={(e) =>
                                    setEmailPopup({
                                      ...emailPopup,
                                      headline: e.target.value || undefined,
                                    })
                                  }
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Subtext (optional)
                                </label>
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  placeholder="Sign up to receive an exclusive discount code."
                                  value={emailPopup.subtext || ""}
                                  onChange={(e) =>
                                    setEmailPopup({
                                      ...emailPopup,
                                      subtext: e.target.value || undefined,
                                    })
                                  }
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Button Text (optional)
                                </label>
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  placeholder="Get My Discount"
                                  value={emailPopup.buttonText || ""}
                                  onChange={(e) =>
                                    setEmailPopup({
                                      ...emailPopup,
                                      buttonText: e.target.value || undefined,
                                    })
                                  }
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Success Message (optional)
                                </label>
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  placeholder="Check your email for your discount code!"
                                  value={emailPopup.successMessage || ""}
                                  onChange={(e) =>
                                    setEmailPopup({
                                      ...emailPopup,
                                      successMessage:
                                        e.target.value || undefined,
                                    })
                                  }
                                />
                              </div>

                              <div className="flex flex-col gap-2">
                                <label className="flex items-center gap-3 text-sm font-semibold text-black">
                                  <input
                                    type="checkbox"
                                    checked={emailPopup.collectPhone || false}
                                    onChange={(e) =>
                                      setEmailPopup({
                                        ...emailPopup,
                                        collectPhone: e.target.checked,
                                        requirePhone: e.target.checked
                                          ? emailPopup.requirePhone
                                          : false,
                                      })
                                    }
                                    className="ss-toggle h-4 w-4 rounded border-gray-300"
                                  />
                                  Collect phone number
                                </label>
                                {emailPopup.collectPhone && (
                                  <label className="ml-7 flex items-center gap-3 text-sm text-gray-600">
                                    <input
                                      type="checkbox"
                                      checked={emailPopup.requirePhone || false}
                                      onChange={(e) =>
                                        setEmailPopup({
                                          ...emailPopup,
                                          requirePhone: e.target.checked,
                                        })
                                      }
                                      className="ss-toggle h-4 w-4 rounded border-gray-300"
                                    />
                                    Make phone number required
                                  </label>
                                )}
                              </div>

                              <div className="border-t border-gray-200 pt-4">
                                <label className="mb-3 block text-sm font-bold text-black">
                                  Popup Styling
                                </label>
                                <div className="space-y-3">
                                  <div className="grid grid-cols-2 gap-3">
                                    <div>
                                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                                        Background Color
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={
                                            emailPopup.style?.backgroundColor ||
                                            colorScheme.background
                                          }
                                          onChange={(e) =>
                                            setEmailPopup({
                                              ...emailPopup,
                                              style: {
                                                ...emailPopup.style,
                                                backgroundColor: e.target.value,
                                              },
                                            })
                                          }
                                          className="h-8 w-8 cursor-pointer rounded border"
                                        />
                                        <span className="text-xs text-gray-400">
                                          {emailPopup.style?.backgroundColor ||
                                            "default"}
                                        </span>
                                        {emailPopup.style?.backgroundColor && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                style: {
                                                  ...emailPopup.style,
                                                  backgroundColor: undefined,
                                                },
                                              })
                                            }
                                            className="text-xs text-red-400 hover:text-red-600"
                                          >
                                            <XMarkIcon
                                              aria-hidden="true"
                                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                                            />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                                        Text Color
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={
                                            emailPopup.style?.textColor ||
                                            colorScheme.text
                                          }
                                          onChange={(e) =>
                                            setEmailPopup({
                                              ...emailPopup,
                                              style: {
                                                ...emailPopup.style,
                                                textColor: e.target.value,
                                              },
                                            })
                                          }
                                          className="h-8 w-8 cursor-pointer rounded border"
                                        />
                                        <span className="text-xs text-gray-400">
                                          {emailPopup.style?.textColor ||
                                            "default"}
                                        </span>
                                        {emailPopup.style?.textColor && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                style: {
                                                  ...emailPopup.style,
                                                  textColor: undefined,
                                                },
                                              })
                                            }
                                            className="text-xs text-red-400 hover:text-red-600"
                                          >
                                            <XMarkIcon
                                              aria-hidden="true"
                                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                                            />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                                        Accent / Banner Color
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={
                                            emailPopup.style?.accentColor ||
                                            colorScheme.primary
                                          }
                                          onChange={(e) =>
                                            setEmailPopup({
                                              ...emailPopup,
                                              style: {
                                                ...emailPopup.style,
                                                accentColor: e.target.value,
                                              },
                                            })
                                          }
                                          className="h-8 w-8 cursor-pointer rounded border"
                                        />
                                        <span className="text-xs text-gray-400">
                                          {emailPopup.style?.accentColor ||
                                            "default"}
                                        </span>
                                        {emailPopup.style?.accentColor && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                style: {
                                                  ...emailPopup.style,
                                                  accentColor: undefined,
                                                },
                                              })
                                            }
                                            className="text-xs text-red-400 hover:text-red-600"
                                          >
                                            <XMarkIcon
                                              aria-hidden="true"
                                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                                            />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                                        Button Color
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={
                                            emailPopup.style?.buttonColor ||
                                            colorScheme.primary
                                          }
                                          onChange={(e) =>
                                            setEmailPopup({
                                              ...emailPopup,
                                              style: {
                                                ...emailPopup.style,
                                                buttonColor: e.target.value,
                                              },
                                            })
                                          }
                                          className="h-8 w-8 cursor-pointer rounded border"
                                        />
                                        <span className="text-xs text-gray-400">
                                          {emailPopup.style?.buttonColor ||
                                            "default"}
                                        </span>
                                        {emailPopup.style?.buttonColor && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                style: {
                                                  ...emailPopup.style,
                                                  buttonColor: undefined,
                                                },
                                              })
                                            }
                                            className="text-xs text-red-400 hover:text-red-600"
                                          >
                                            <XMarkIcon
                                              aria-hidden="true"
                                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                                            />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-semibold text-gray-600">
                                        Button Text Color
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="color"
                                          value={
                                            emailPopup.style?.buttonTextColor ||
                                            colorScheme.secondary
                                          }
                                          onChange={(e) =>
                                            setEmailPopup({
                                              ...emailPopup,
                                              style: {
                                                ...emailPopup.style,
                                                buttonTextColor: e.target.value,
                                              },
                                            })
                                          }
                                          className="h-8 w-8 cursor-pointer rounded border"
                                        />
                                        <span className="text-xs text-gray-400">
                                          {emailPopup.style?.buttonTextColor ||
                                            "default"}
                                        </span>
                                        {emailPopup.style?.buttonTextColor && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                style: {
                                                  ...emailPopup.style,
                                                  buttonTextColor: undefined,
                                                },
                                              })
                                            }
                                            className="text-xs text-red-400 hover:text-red-600"
                                          >
                                            <XMarkIcon
                                              aria-hidden="true"
                                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                                            />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-xs font-semibold text-gray-600">
                                      Background Image
                                    </label>
                                    <div className="flex items-center gap-2">
                                      <Input
                                        size="sm"
                                        classNames={{
                                          inputWrapper:
                                            "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                          input: "text-sm !text-black",
                                        }}
                                        variant="bordered"
                                        placeholder="Image URL"
                                        value={
                                          emailPopup.style?.backgroundImage ||
                                          ""
                                        }
                                        onChange={(e) =>
                                          setEmailPopup({
                                            ...emailPopup,
                                            style: {
                                              ...emailPopup.style,
                                              backgroundImage:
                                                e.target.value || undefined,
                                            },
                                          })
                                        }
                                        className="flex-1"
                                      />
                                      <FileUploaderButton
                                        className="rounded-lg border-2 border-black bg-white px-3 py-2 text-xs font-bold text-black"
                                        imgCallbackOnUpload={(url) =>
                                          setEmailPopup({
                                            ...emailPopup,
                                            style: {
                                              ...emailPopup.style,
                                              backgroundImage: url,
                                            },
                                          })
                                        }
                                      >
                                        Upload
                                      </FileUploaderButton>
                                    </div>
                                    <p className="mt-1 text-xs text-gray-500">
                                      Recommended: 800 × 600 px (4:3 popup
                                      background)
                                    </p>
                                    {emailPopup.style?.backgroundImage && (
                                      <div className="mt-2 flex items-center gap-2">
                                        <img
                                          src={emailPopup.style.backgroundImage}
                                          alt="BG preview"
                                          className="h-12 w-20 rounded border object-cover"
                                        />
                                        <div className="flex items-center gap-2">
                                          <label className="text-xs text-gray-500">
                                            Opacity:
                                          </label>
                                          <input
                                            type="range"
                                            min={10}
                                            max={100}
                                            value={
                                              (emailPopup.style
                                                ?.overlayOpacity ?? 0.6) * 100
                                            }
                                            onChange={(e) =>
                                              setEmailPopup({
                                                ...emailPopup,
                                                style: {
                                                  ...emailPopup.style,
                                                  overlayOpacity:
                                                    parseInt(e.target.value) /
                                                    100,
                                                },
                                              })
                                            }
                                            className="w-20"
                                          />
                                          <span className="text-xs text-gray-400">
                                            {Math.round(
                                              (emailPopup.style
                                                ?.overlayOpacity ?? 0.6) * 100
                                            )}
                                            %
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setEmailPopup({
                                              ...emailPopup,
                                              style: {
                                                ...emailPopup.style,
                                                backgroundImage: undefined,
                                                overlayOpacity: undefined,
                                              },
                                            })
                                          }
                                          className="text-xs text-red-400 hover:text-red-600"
                                        >
                                          <XMarkIcon
                                            aria-hidden="true"
                                            className="inline h-[1em] w-[1em] align-[-0.125em]"
                                          />
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  <label className="flex items-center gap-2 text-sm font-semibold text-black">
                                    <input
                                      type="checkbox"
                                      checked={
                                        emailPopup.style?.useCustomFonts ||
                                        false
                                      }
                                      onChange={(e) =>
                                        setEmailPopup({
                                          ...emailPopup,
                                          style: {
                                            ...emailPopup.style,
                                            useCustomFonts:
                                              e.target.checked || undefined,
                                          },
                                        })
                                      }
                                      className="ss-toggle h-4 w-4 rounded border-gray-300"
                                    />
                                    Use storefront custom fonts
                                  </label>
                                </div>
                              </div>

                              <div className="border-t border-gray-200 pt-4">
                                <label className="mb-1 block text-sm font-bold text-black">
                                  Interactive Flow Steps
                                </label>
                                <p className="mb-3 text-xs text-gray-500">
                                  Add question steps that visitors answer before
                                  reaching the email capture. Each question has
                                  multiple answer buttons. Leave empty for a
                                  direct email capture popup.
                                </p>
                                <PopupFlowEditor
                                  steps={emailPopup.flowSteps || []}
                                  onChange={(flowSteps) =>
                                    setEmailPopup({
                                      ...emailPopup,
                                      flowSteps:
                                        flowSteps.length > 0
                                          ? flowSteps
                                          : undefined,
                                    })
                                  }
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="mb-6 rounded-lg border-2 border-gray-200 p-4">
                          <label className="mb-2 block text-base font-bold text-black">
                            SEO & Open Graph
                          </label>
                          <p className="mb-3 text-sm text-gray-500">
                            Control how your storefront appears in search
                            results, social media previews, and AI-powered
                            search engines. Leave fields empty to auto-generate
                            from your shop details.
                          </p>
                          <div className="mb-3 flex items-center gap-3">
                            <label className="flex items-center gap-2 text-sm font-semibold text-black">
                              <input
                                type="checkbox"
                                checked={seoMeta.autoGenerate !== false}
                                onChange={(e) =>
                                  setSeoMeta({
                                    ...seoMeta,
                                    autoGenerate: e.target.checked,
                                  })
                                }
                                className="ss-toggle h-4 w-4 rounded border-gray-300"
                              />
                              Auto-generate from shop data
                            </label>
                          </div>
                          <div className="space-y-4">
                            <div>
                              <label className="mb-1 block text-sm font-semibold text-black">
                                Meta Title
                              </label>
                              <Input
                                classNames={{
                                  inputWrapper:
                                    "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                  input: "text-base !text-black",
                                }}
                                variant="bordered"
                                fullWidth
                                placeholder={
                                  seoMeta.autoGenerate !== false
                                    ? "Auto-generated from shop name"
                                    : "e.g. Green Valley Farm: Fresh Local Food"
                                }
                                value={seoMeta.metaTitle || ""}
                                onChange={(e) =>
                                  setSeoMeta({
                                    ...seoMeta,
                                    metaTitle: e.target.value || undefined,
                                  })
                                }
                              />
                              <p className="mt-1 text-xs text-gray-400">
                                Appears as the page title in search results and
                                browser tabs (50-60 characters ideal)
                              </p>
                            </div>
                            <div>
                              <label className="mb-1 block text-sm font-semibold text-black">
                                Meta Description
                              </label>
                              <Textarea
                                classNames={{
                                  inputWrapper:
                                    "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                  input: "text-base !text-black",
                                }}
                                variant="bordered"
                                fullWidth
                                minRows={2}
                                maxRows={3}
                                placeholder={
                                  seoMeta.autoGenerate !== false
                                    ? "Auto-generated from shop about"
                                    : "A brief summary of your shop for search engines (150-160 characters ideal)"
                                }
                                value={seoMeta.metaDescription || ""}
                                onChange={(e) =>
                                  setSeoMeta({
                                    ...seoMeta,
                                    metaDescription:
                                      e.target.value || undefined,
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-sm font-semibold text-black">
                                OG Image URL
                              </label>
                              <div className="flex items-center gap-2">
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  className="flex-1"
                                  placeholder="Defaults to your banner/profile image"
                                  value={seoMeta.ogImage || ""}
                                  onChange={(e) =>
                                    setSeoMeta({
                                      ...seoMeta,
                                      ogImage: e.target.value || undefined,
                                    })
                                  }
                                />
                                <FileUploaderButton
                                  className="rounded-lg border-3 border-black bg-white px-3 py-2 text-xs font-bold text-black"
                                  imgCallbackOnUpload={(url) => {
                                    if (url && url.length > 0) {
                                      setSeoMeta({ ...seoMeta, ogImage: url });
                                    }
                                  }}
                                >
                                  Upload
                                </FileUploaderButton>
                              </div>
                              <p className="mt-1 text-xs text-gray-400">
                                The image shown when your shop is shared on
                                social media (1200x630px recommended)
                              </p>
                            </div>
                            <div>
                              <label className="mb-1 block text-sm font-semibold text-black">
                                Keywords
                              </label>
                              <Input
                                classNames={{
                                  inputWrapper:
                                    "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                  input: "text-base !text-black",
                                }}
                                variant="bordered"
                                fullWidth
                                placeholder={
                                  seoMeta.autoGenerate !== false
                                    ? "Auto-generated from shop name"
                                    : "farm fresh produce, handmade goods, organic eggs, ..."
                                }
                                value={seoMeta.keywords || ""}
                                onChange={(e) =>
                                  setSeoMeta({
                                    ...seoMeta,
                                    keywords: e.target.value || undefined,
                                  })
                                }
                              />
                              <p className="mt-1 text-xs text-gray-400">
                                Comma-separated keywords for search engines and
                                AI discovery
                              </p>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Location Region
                                </label>
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  placeholder="e.g. US-TX, GB-LND"
                                  value={seoMeta.locationRegion || ""}
                                  onChange={(e) =>
                                    setSeoMeta({
                                      ...seoMeta,
                                      locationRegion:
                                        e.target.value || undefined,
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-sm font-semibold text-black">
                                  Location City
                                </label>
                                <Input
                                  classNames={{
                                    inputWrapper:
                                      "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black",
                                    input: "text-base !text-black",
                                  }}
                                  variant="bordered"
                                  fullWidth
                                  placeholder="e.g. Austin, London"
                                  value={seoMeta.locationCity || ""}
                                  onChange={(e) =>
                                    setSeoMeta({
                                      ...seoMeta,
                                      locationCity: e.target.value || undefined,
                                    })
                                  }
                                />
                              </div>
                            </div>
                            <p className="text-xs text-gray-400">
                              Location helps with local search and GEO
                              (Generative Engine Optimization) for AI-powered
                              search like ChatGPT, Perplexity, and Google AI
                              Overviews
                            </p>
                            <div>
                              <label className="mb-1 block text-sm font-semibold text-black">
                                Locale
                              </label>
                              <Input
                                classNames={{
                                  inputWrapper:
                                    "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black w-40",
                                  input: "text-base !text-black",
                                }}
                                variant="bordered"
                                placeholder="en_US"
                                value={seoMeta.locale || ""}
                                onChange={(e) =>
                                  setSeoMeta({
                                    ...seoMeta,
                                    locale: e.target.value || undefined,
                                  })
                                }
                              />
                              <p className="mt-1 text-xs text-gray-400">
                                Language/region code (e.g. en_US, en_GB, es_MX,
                                fr_FR)
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Homepage Sections
                          </label>
                          <p className="mb-3 text-sm text-gray-500">
                            Build your storefront homepage by adding and
                            arranging content sections. If no sections are
                            added, the landing page style above is used instead.
                          </p>
                          <div className="space-y-2">
                            {sections.map((section, idx) => {
                              const drag = sectionsDnd.getItemProps(idx);
                              return (
                                <div
                                  key={section.id}
                                  {...drag.rootProps}
                                  className={joinClassNames(
                                    "transition-all",
                                    drag.isDragging ? "opacity-40" : "",
                                    drag.isDragOver
                                      ? "rounded-lg ring-2 ring-blue-400 ring-offset-1"
                                      : ""
                                  )}
                                >
                                  <SectionEditor
                                    section={section}
                                    palette={colorScheme}
                                    onChange={(updated) => {
                                      const newSections = [...sections];
                                      newSections[idx] = updated;
                                      setSections(newSections);
                                    }}
                                    onDuplicate={() =>
                                      setSections(
                                        duplicateStallSection(sections, idx)
                                      )
                                    }
                                    onRemove={() =>
                                      setSections(
                                        sections.filter((_, i) => i !== idx)
                                      )
                                    }
                                    onMoveUp={() => {
                                      if (idx === 0) return;
                                      const newSections = [...sections];
                                      [newSections[idx - 1], newSections[idx]] =
                                        [
                                          newSections[idx]!,
                                          newSections[idx - 1]!,
                                        ];
                                      setSections(newSections);
                                    }}
                                    onMoveDown={() => {
                                      if (idx === sections.length - 1) return;
                                      const newSections = [...sections];
                                      [newSections[idx], newSections[idx + 1]] =
                                        [
                                          newSections[idx + 1]!,
                                          newSections[idx]!,
                                        ];
                                      setSections(newSections);
                                    }}
                                    isFirst={idx === 0}
                                    isLast={idx === sections.length - 1}
                                    sellerProducts={sellerProducts}
                                    isNew={newSectionId === section.id}
                                    onFlashDone={() => setNewSectionId(null)}
                                    dragHandleProps={drag.handleProps}
                                    focusToken={sectionFocusTokens[section.id]}
                                  />
                                </div>
                              );
                            })}
                          </div>
                          <div className="mt-3">
                            <p className="mb-2 text-xs font-semibold tracking-wider text-gray-400 uppercase">
                              Add Section
                            </p>
                            <InsertPosition
                              sections={sections}
                              value={position}
                              onChange={setPosition}
                            />
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                              {(
                                [
                                  ...brandSections,
                                  {
                                    type: "hero" as StorefrontSectionType,
                                    label: "Hero",
                                    desc: "Full-width banner with call-to-action",
                                  },
                                  {
                                    type: "about" as StorefrontSectionType,
                                    label: "About",
                                    desc: "Tell your farm's story with an image",
                                  },
                                  {
                                    type: "story" as StorefrontSectionType,
                                    label: "Our Story",
                                    desc: "Timeline of your journey",
                                  },
                                  {
                                    type: "products" as StorefrontSectionType,
                                    label: "Products",
                                    desc: "Display your product catalog",
                                  },
                                  {
                                    type: "testimonials" as StorefrontSectionType,
                                    label: "Testimonials",
                                    desc: "Customer quotes and ratings",
                                  },
                                  {
                                    type: "faq" as StorefrontSectionType,
                                    label: "FAQ",
                                    desc: "Common questions and answers",
                                  },
                                  {
                                    type: "ingredients" as StorefrontSectionType,
                                    label: "Ingredients",
                                    desc: "Highlight what goes into your products",
                                  },
                                  {
                                    type: "comparison" as StorefrontSectionType,
                                    label: "Comparison",
                                    desc: "Compare your products vs alternatives",
                                  },
                                  {
                                    type: "text" as StorefrontSectionType,
                                    label: "Text",
                                    desc: "Free-form text content block",
                                  },
                                  {
                                    type: "image" as StorefrontSectionType,
                                    label: "Image",
                                    desc: "Full or contained image with caption",
                                  },
                                  {
                                    type: "banner_carousel" as StorefrontSectionType,
                                    label: "Banner Carousel",
                                    desc: "Rotating image slides with text overlays",
                                  },
                                  {
                                    type: "marquee" as StorefrontSectionType,
                                    label: "Moving Banner",
                                    desc: "Scrolling text/logo strip across the page",
                                  },
                                  {
                                    type: "contact" as StorefrontSectionType,
                                    label: "Contact",
                                    desc: "Email, phone, and address info",
                                  },
                                  {
                                    type: "contact_form" as StorefrontSectionType,
                                    label: "Contact Form",
                                    desc: "Let visitors send you a message by email",
                                  },
                                  {
                                    type: "reviews" as StorefrontSectionType,
                                    label: "Reviews",
                                    desc: "Show customer reviews from Nostr",
                                  },
                                  {
                                    type: "social_posts" as StorefrontSectionType,
                                    label: "Social Posts",
                                    desc: "Link out to posts from X, Instagram, Nostr, etc.",
                                  },
                                  {
                                    type: "blog" as StorefrontSectionType,
                                    label: "Blog",
                                    desc: "Show your latest blog posts and articles",
                                  },
                                ] as const
                              )
                                .filter(
                                  (st) =>
                                    st.type !== "contact_form" ||
                                    notificationEmail.trim().length > 0
                                )
                                .map((st) => (
                                  <button
                                    key={st.type}
                                    type="button"
                                    onClick={() => {
                                      const sectionId = `section-${Date.now()}-${Math.random()
                                        .toString(36)
                                        .slice(2, 6)}`;
                                      const newSection: StorefrontSection = {
                                        id: sectionId,
                                        type: st.type,
                                        enabled: true,
                                      };
                                      if (st.type === "products") {
                                        newSection.productLayout =
                                          productLayout;
                                      }
                                      setNewSectionId(sectionId);
                                      const at =
                                        position !== ""
                                          ? Number(position)
                                          : st.type === "hero" ||
                                              st.type === "announcement"
                                            ? 0
                                            : sections.length;
                                      if (st.type === "hero") {
                                        newSection.headingColor = readableInk(
                                          colorScheme.secondary
                                        );
                                        newSection.subheadingColor =
                                          newSection.headingColor;
                                      }
                                      if (st.type === "marquee")
                                        newSection.marqueeTextColor =
                                          readableInk(colorScheme.primary);
                                      setSections([
                                        ...sections.slice(0, at),
                                        newSection,
                                        ...sections.slice(at),
                                      ]);
                                      setPosition("");
                                    }}
                                    className="group flex flex-col items-center rounded-lg border-2 border-gray-200 bg-white p-3 text-center transition-all hover:border-black hover:shadow-xs"
                                  >
                                    <div className="mb-2">
                                      <SectionPreviewSvg type={st.type} />
                                    </div>
                                    <span className="block text-sm font-bold text-black">
                                      {st.label}
                                    </span>
                                    <span className="block text-xs leading-tight text-gray-400 group-hover:text-gray-600">
                                      {st.desc}
                                    </span>
                                  </button>
                                ))}
                            </div>
                          </div>
                        </div>

                        <div className="mb-6">
                          <label className="mb-2 block text-base font-bold text-black">
                            Footer
                          </label>
                          <p className="mb-3 text-sm text-gray-500">
                            Customize the footer at the bottom of your
                            storefront.
                          </p>
                          <FooterEditor
                            footer={footer}
                            onChange={setFooter}
                            shopName={watch("name")}
                          />
                        </div>

                        <div className="hidden rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-4 lg:block">
                          <div className="flex items-center gap-3">
                            {shopSlug && (
                              <a
                                href={`/stall/${shopSlug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary-green text-sm font-bold underline"
                              >
                                Open live storefront (/stall/{shopSlug})
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setIsPreviewOpen(true)}
                              className="text-xs text-gray-400 underline hover:text-gray-600"
                            >
                              Open full-screen preview
                            </button>
                          </div>
                        </div>
                      </AdvancedStorefrontGate>
                    </>
                  )}
                </div>

                {storefrontAuthenticated && (
                  <div className="sticky top-4 hidden h-[calc(100vh-6rem)] lg:block lg:w-[55%]">
                    <div className="h-full overflow-hidden rounded-lg border-2 border-gray-200">
                      <StorefrontPreviewPanel
                        shopName={watch("name")}
                        shopAbout={watch("about")}
                        pictureUrl={watchPicture}
                        bannerUrl={watchBanner}
                        colors={colorScheme}
                        productLayout={productLayout}
                        landingPageStyle={landingPageStyle}
                        fontHeading={fontHeading}
                        fontBody={fontBody}
                        customFontHeadingUrl={customFontHeadingUrl}
                        customFontHeadingName={customFontHeadingName}
                        customFontBodyUrl={customFontBodyUrl}
                        customFontBodyName={customFontBodyName}
                        designTokens={designTokens}
                        neoShadows={neoShadows}
                        sections={previewSections}
                        pages={previewPages}
                        footer={footer}
                        navLinks={navLinks}
                        navLayout={navLayout}
                        hideShopLink={hideShopLink}
                        navColors={
                          navColors.background ||
                          navColors.text ||
                          navColors.accent
                            ? navColors
                            : undefined
                        }
                        footerColors={
                          footerColors.background ||
                          footerColors.text ||
                          footerColors.accent
                            ? footerColors
                            : undefined
                        }
                        shopSlug={shopSlug}
                        compact
                        realProducts={sellerProducts}
                        onSectionClick={handlePreviewSectionClick}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {storefrontAuthenticated && !isMobilePreviewOpen && (
              <button
                type="button"
                onClick={() => setIsMobilePreviewOpen(true)}
                className="fixed right-6 bottom-6 z-50 flex items-center gap-2 rounded-full border-3 border-black bg-black px-5 py-3 font-bold text-white shadow-lg transition-transform hover:scale-105 lg:hidden"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                  className="h-5 w-5"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
                  />
                </svg>
                Preview Stall
              </button>
            )}

            {(isMobilePreviewOpen || isMobilePreviewClosing) && (
              <div
                className="fixed inset-0 z-[9998] flex flex-col bg-white lg:hidden"
                style={{
                  animation: isMobilePreviewClosing
                    ? "slideOutDown 0.3s ease-in forwards"
                    : "slideInUp 0.3s ease-out",
                }}
                onAnimationEnd={() => {
                  if (isMobilePreviewClosing) {
                    setIsMobilePreviewClosing(false);
                    setIsMobilePreviewOpen(false);
                  }
                }}
              >
                <div className="flex items-center justify-between border-b-2 border-black bg-white px-4 py-3">
                  <h3 className="text-base font-bold text-black">
                    Stall Preview
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsMobilePreviewClosing(true)}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-black text-black transition-colors hover:bg-gray-100"
                  >
                    <XMarkIcon
                      aria-hidden="true"
                      className="inline h-[1em] w-[1em] align-[-0.125em]"
                    />
                  </button>
                </div>
                <div className="flex-1 overflow-hidden">
                  <StorefrontPreviewPanel
                    shopName={watch("name")}
                    shopAbout={watch("about")}
                    pictureUrl={watchPicture}
                    bannerUrl={watchBanner}
                    colors={colorScheme}
                    productLayout={productLayout}
                    landingPageStyle={landingPageStyle}
                    fontHeading={fontHeading}
                    fontBody={fontBody}
                    customFontHeadingUrl={customFontHeadingUrl}
                    customFontHeadingName={customFontHeadingName}
                    customFontBodyUrl={customFontBodyUrl}
                    customFontBodyName={customFontBodyName}
                    designTokens={designTokens}
                    neoShadows={neoShadows}
                    sections={previewSections}
                    pages={previewPages}
                    footer={footer}
                    navLinks={navLinks}
                    navLayout={navLayout}
                    hideShopLink={hideShopLink}
                    navColors={
                      navColors.background || navColors.text || navColors.accent
                        ? navColors
                        : undefined
                    }
                    footerColors={
                      footerColors.background ||
                      footerColors.text ||
                      footerColors.accent
                        ? footerColors
                        : undefined
                    }
                    shopSlug={shopSlug}
                    realProducts={sellerProducts}
                    onSectionClick={(sectionId) => {
                      handlePreviewSectionClick(sectionId);
                      setIsMobilePreviewClosing(true);
                    }}
                  />
                </div>
                <style>{`
                  @keyframes slideInUp {
                    from { transform: translateY(100%); }
                    to { transform: translateY(0); }
                  }
                  @keyframes slideOutDown {
                    from { transform: translateY(0); }
                    to { transform: translateY(100%); }
                  }
                `}</style>
              </div>
            )}
          </>
        )}

        <div className="mx-auto lg:max-w-[600px]">
          {designError && (
            <p role="alert" className="mb-2 text-sm text-red-800">
              {designError}
            </p>
          )}
          <Button
            className={`w-full text-lg ${BLUEBUTTONCLASSNAMES}`}
            type="submit"
            size="lg"
            isDisabled={isUploadingShopProfile || !!designError}
            isLoading={isUploadingShopProfile}
          >
            {isSaved ? (
              <>
                <CheckIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />{" "}
                Saved
              </>
            ) : (
              "Save Stall"
            )}
          </Button>

          {shopSlug && (
            <div className="mt-6 border-t-2 border-dashed border-gray-300 pt-4">
              <Dropdown
                placement="top-start"
                classNames={{
                  content:
                    "bg-white border-4 border-black rounded-md shadow-neo",
                }}
              >
                <DropdownTrigger>
                  <Button
                    className="border-3 border-red-500 bg-white font-bold text-red-500 hover:bg-red-50"
                    type="button"
                  >
                    Remove Stall
                  </Button>
                </DropdownTrigger>
                <DropdownMenu
                  variant="flat"
                  aria-label="Confirm Remove"
                  classNames={{ base: "text-black" }}
                >
                  <DropdownSection
                    title="Are you sure you want to delete your shop?"
                    showDivider={true}
                    classNames={{ heading: "text-black font-semibold" }}
                  >
                    <DropdownItem
                      key="confirm-remove"
                      className="font-bold text-red-500 data-[hover=true]:bg-red-50"
                      color="danger"
                      onClick={() => void handleRemoveStorefront()}
                    >
                      Yes, Remove Stall
                    </DropdownItem>
                  </DropdownSection>
                </DropdownMenu>
              </Dropdown>
              <p className="mt-1 text-xs text-gray-400">
                This will delete your shop URL, custom domain, and reset all
                storefront customization.
              </p>
            </div>
          )}
        </div>
      </form>

      <StorefrontPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        shopName={watch("name")}
        shopAbout={watch("about")}
        pictureUrl={watchPicture}
        bannerUrl={watchBanner}
        colors={colorScheme}
        productLayout={productLayout}
        landingPageStyle={landingPageStyle}
        fontHeading={fontHeading}
        fontBody={fontBody}
        sections={previewSections}
        pages={previewPages}
        designTokens={designTokens}
        neoShadows={neoShadows}
        customFontHeadingUrl={customFontHeadingUrl}
        customFontBodyUrl={customFontBodyUrl}
        customFontHeadingName={customFontHeadingName}
        customFontBodyName={customFontBodyName}
        footer={footer}
        navLinks={navLinks}
        navLayout={navLayout}
        hideShopLink={hideShopLink}
        navColors={
          navColors.background || navColors.text || navColors.accent
            ? navColors
            : undefined
        }
        footerColors={
          footerColors.background || footerColors.text || footerColors.accent
            ? footerColors
            : undefined
        }
        shopSlug={shopSlug}
      />

      <Modal
        backdrop="blur"
        isOpen={storefrontPasswordModal}
        onClose={() => {
          setStorefrontPasswordModal(false);
          setStorefrontPasswordInput("");
          setStorefrontPasswordError("");
        }}
        classNames={{
          body: "py-6 bg-white",
          backdrop: "bg-black/50 backdrop-opacity-60",
          header: "border-b-4 border-black bg-white rounded-t-lg",
          footer: "border-t-4 border-black bg-white rounded-b-lg",
          closeButton: "hover:bg-gray-100 active:bg-gray-200",
          base: "light border-4 border-black shadow-neo rounded-lg",
        }}
        scrollBehavior="outside"
        size="md"
        isDismissable={true}
      >
        <ModalContent>
          <ModalHeader className="flex flex-col gap-1 text-black">
            <h3 className="text-xl font-bold">Enter Listing Password</h3>
          </ModalHeader>
          <ModalBody>
            {storefrontPasswordHint && (
              <p className="text-sm text-black">
                Enter{" "}
                <span className="font-bold">{storefrontPasswordHint}</span> to
                get started.
              </p>
            )}
            <Input
              classNames={{
                input: "text-black font-medium",
                inputWrapper:
                  "border-2 border-black shadow-none bg-white rounded-md",
                label: "text-black",
              }}
              autoFocus
              variant="bordered"
              label="Password"
              labelPlacement="inside"
              type="text"
              placeholder={storefrontPasswordHint || undefined}
              value={storefrontPasswordInput}
              onChange={(e) => setStorefrontPasswordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleStorefrontPasswordSubmit();
                }
              }}
              isInvalid={!!storefrontPasswordError}
              errorMessage={storefrontPasswordError}
            />
            {storefrontPasswordError && (
              <div className="mt-2 text-sm font-bold text-red-500">
                {storefrontPasswordError}
              </div>
            )}
          </ModalBody>
          <ModalFooter>
            <Button
              className="font-bold text-black hover:underline"
              variant="light"
              onClick={() => {
                setStorefrontPasswordModal(false);
                setStorefrontPasswordInput("");
                setStorefrontPasswordError("");
              }}
            >
              Cancel
            </Button>
            <Button
              className={BLUEBUTTONCLASSNAMES}
              onClick={() => void handleStorefrontPasswordSubmit()}
              isDisabled={!storefrontPasswordInput.trim()}
            >
              Verify password
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
};

function SectionPreviewSvg({ type }: { type: string }) {
  const w = 100;
  const h = 56;
  switch (type) {
    case "hero":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#94A3B8" />
          <rect x="8" y="10" width="42" height="5" rx="1.5" fill="#fff" />
          <rect x="8" y="18" width="30" height="3" rx="1" fill="#CBD5E1" />
          <rect x="8" y="24" width="20" height="6" rx="2" fill="#3B82F6" />
          <rect
            x="8"
            y="38"
            width="18"
            height="12"
            rx="2"
            fill="rgba(255,255,255,0.3)"
          />
          <rect
            x="30"
            y="38"
            width="18"
            height="12"
            rx="2"
            fill="rgba(255,255,255,0.3)"
          />
          <rect
            x="52"
            y="38"
            width="18"
            height="12"
            rx="2"
            fill="rgba(255,255,255,0.3)"
          />
        </svg>
      );
    case "editorial":
    case "about":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="6" width="36" height="5" rx="1.5" fill="#334155" />
          <rect x="6" y="14" width="44" height="3" rx="1" fill="#94A3B8" />
          <rect x="6" y="19" width="40" height="3" rx="1" fill="#94A3B8" />
          <rect x="6" y="24" width="38" height="3" rx="1" fill="#94A3B8" />
          <rect x="6" y="29" width="30" height="3" rx="1" fill="#94A3B8" />
          <rect x="56" y="6" width="38" height="30" rx="3" fill="#CBD5E1" />
        </svg>
      );
    case "story":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="30" height="4" rx="1.5" fill="#334155" />
          <line
            x1="16"
            y1="14"
            x2="16"
            y2="50"
            stroke="#CBD5E1"
            strokeWidth="2"
          />
          <circle cx="16" cy="18" r="3" fill="#3B82F6" />
          <rect x="24" y="16" width="30" height="3" rx="1" fill="#334155" />
          <rect x="24" y="21" width="50" height="2" rx="1" fill="#94A3B8" />
          <circle cx="16" cy="32" r="3" fill="#3B82F6" />
          <rect x="24" y="30" width="30" height="3" rx="1" fill="#334155" />
          <rect x="24" y="35" width="50" height="2" rx="1" fill="#94A3B8" />
          <circle cx="16" cy="46" r="3" fill="#3B82F6" />
          <rect x="24" y="44" width="30" height="3" rx="1" fill="#334155" />
          <rect x="24" y="49" width="50" height="2" rx="1" fill="#94A3B8" />
        </svg>
      );
    case "collections":
    case "products":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="30" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="14" width="26" height="18" rx="2" fill="#CBD5E1" />
          <rect x="8" y="34" width="22" height="3" rx="1" fill="#334155" />
          <rect x="8" y="39" width="14" height="2" rx="1" fill="#3B82F6" />
          <rect x="37" y="14" width="26" height="18" rx="2" fill="#CBD5E1" />
          <rect x="39" y="34" width="22" height="3" rx="1" fill="#334155" />
          <rect x="39" y="39" width="14" height="2" rx="1" fill="#3B82F6" />
          <rect x="68" y="14" width="26" height="18" rx="2" fill="#CBD5E1" />
          <rect x="70" y="34" width="22" height="3" rx="1" fill="#334155" />
          <rect x="70" y="39" width="14" height="2" rx="1" fill="#3B82F6" />
        </svg>
      );
    case "testimonials":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="40" height="4" rx="1.5" fill="#334155" />
          <rect x="8" y="14" width="38" height="34" rx="3" fill="#E2E8F0" />
          <text x="12" y="22" fontSize="8" fill="#94A3B8">
            &ldquo;
          </text>
          <rect x="12" y="24" width="30" height="2" rx="1" fill="#94A3B8" />
          <rect x="12" y="28" width="26" height="2" rx="1" fill="#94A3B8" />
          <rect x="12" y="34" width="18" height="2" rx="1" fill="#334155" />
          <rect x="12" y="38" width="30" height="3" rx="1" fill="#F59E0B" />
          <rect x="52" y="14" width="38" height="34" rx="3" fill="#E2E8F0" />
          <text x="56" y="22" fontSize="8" fill="#94A3B8">
            &ldquo;
          </text>
          <rect x="56" y="24" width="30" height="2" rx="1" fill="#94A3B8" />
          <rect x="56" y="28" width="26" height="2" rx="1" fill="#94A3B8" />
          <rect x="56" y="34" width="18" height="2" rx="1" fill="#334155" />
          <rect x="56" y="38" width="30" height="3" rx="1" fill="#F59E0B" />
        </svg>
      );
    case "faq":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="20" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="13" width="88" height="10" rx="2" fill="#E2E8F0" />
          <rect x="10" y="16" width="50" height="3" rx="1" fill="#334155" />
          <rect x="82" y="16" width="8" height="3" rx="1" fill="#94A3B8" />
          <rect x="6" y="26" width="88" height="10" rx="2" fill="#E2E8F0" />
          <rect x="10" y="29" width="45" height="3" rx="1" fill="#334155" />
          <rect x="82" y="29" width="8" height="3" rx="1" fill="#94A3B8" />
          <rect x="6" y="39" width="88" height="10" rx="2" fill="#E2E8F0" />
          <rect x="10" y="42" width="55" height="3" rx="1" fill="#334155" />
          <rect x="82" y="42" width="8" height="3" rx="1" fill="#94A3B8" />
        </svg>
      );
    case "ingredients":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="35" height="4" rx="1.5" fill="#334155" />
          <circle cx="18" cy="24" r="8" fill="#D1FAE5" />
          <rect x="10" y="34" width="16" height="3" rx="1" fill="#334155" />
          <rect x="10" y="39" width="16" height="2" rx="1" fill="#94A3B8" />
          <circle cx="50" cy="24" r="8" fill="#DBEAFE" />
          <rect x="42" y="34" width="16" height="3" rx="1" fill="#334155" />
          <rect x="42" y="39" width="16" height="2" rx="1" fill="#94A3B8" />
          <circle cx="82" cy="24" r="8" fill="#FEF3C7" />
          <rect x="74" y="34" width="16" height="3" rx="1" fill="#334155" />
          <rect x="74" y="39" width="16" height="2" rx="1" fill="#94A3B8" />
        </svg>
      );
    case "comparison":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="35" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="13" width="88" height="1" fill="#E2E8F0" />
          <rect x="6" y="17" width="24" height="3" rx="1" fill="#94A3B8" />
          <rect x="38" y="17" width="24" height="3" rx="1" fill="#334155" />
          <rect x="70" y="17" width="24" height="3" rx="1" fill="#334155" />
          <rect x="6" y="23" width="88" height="1" fill="#E2E8F0" />
          <rect x="6" y="27" width="24" height="3" rx="1" fill="#94A3B8" />
          <circle cx="50" cy="28" r="3" fill="#22C55E" />
          <circle cx="82" cy="28" r="3" fill="#EF4444" />
          <rect x="6" y="33" width="88" height="1" fill="#E2E8F0" />
          <rect x="6" y="37" width="24" height="3" rx="1" fill="#94A3B8" />
          <circle cx="50" cy="38" r="3" fill="#22C55E" />
          <circle cx="82" cy="38" r="3" fill="#22C55E" />
          <rect x="6" y="43" width="88" height="1" fill="#E2E8F0" />
          <rect x="6" y="47" width="24" height="3" rx="1" fill="#94A3B8" />
          <circle cx="50" cy="48" r="3" fill="#22C55E" />
          <circle cx="82" cy="48" r="3" fill="#EF4444" />
        </svg>
      );
    case "text":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="14" y="8" width="72" height="5" rx="1.5" fill="#334155" />
          <rect x="10" y="18" width="80" height="3" rx="1" fill="#94A3B8" />
          <rect x="10" y="24" width="80" height="3" rx="1" fill="#94A3B8" />
          <rect x="10" y="30" width="75" height="3" rx="1" fill="#94A3B8" />
          <rect x="10" y="36" width="80" height="3" rx="1" fill="#94A3B8" />
          <rect x="10" y="42" width="60" height="3" rx="1" fill="#94A3B8" />
        </svg>
      );
    case "image":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="10" y="4" width="80" height="40" rx="3" fill="#CBD5E1" />
          <circle cx="26" cy="18" r="6" fill="#94A3B8" />
          <polygon points="30,38 50,20 70,38" fill="#94A3B8" />
          <polygon points="60,38 72,26 84,38" fill="#B0BEC5" />
          <rect x="20" y="48" width="60" height="3" rx="1" fill="#94A3B8" />
        </svg>
      );
    case "banner_carousel":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#94A3B8" />
          <circle cx="26" cy="22" r="6" fill="#B0BEC5" />
          <polygon points="30,40 50,22 70,40" fill="#B0BEC5" />
          <polygon points="60,40 74,28 88,40" fill="#CBD5E1" />
          <path
            d="M12 28 l-5 4 l5 4"
            stroke="#fff"
            strokeWidth="2"
            fill="none"
          />
          <path
            d="M88 28 l5 4 l-5 4"
            stroke="#fff"
            strokeWidth="2"
            fill="none"
          />
          <circle cx="44" cy="50" r="2" fill="#fff" />
          <circle cx="52" cy="50" r="2" fill="rgba(255,255,255,0.5)" />
          <circle cx="60" cy="50" r="2" fill="rgba(255,255,255,0.5)" />
        </svg>
      );
    case "announcement":
    case "claims":
    case "marquee":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="0" y="21" width={w} height="14" fill="#334155" />
          <rect x="8" y="26" width="16" height="4" rx="1" fill="#fff" />
          <rect x="30" y="26" width="16" height="4" rx="1" fill="#94A3B8" />
          <rect x="52" y="26" width="16" height="4" rx="1" fill="#fff" />
          <rect x="74" y="26" width="16" height="4" rx="1" fill="#94A3B8" />
          <path
            d="M90 24 l4 4 l-4 4"
            stroke="#CBD5E1"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
      );
    case "contact":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="30" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="14" width="40" height="8" rx="2" fill="#E2E8F0" />
          <rect x="10" y="17" width="20" height="2" rx="1" fill="#94A3B8" />
          <rect x="6" y="26" width="40" height="8" rx="2" fill="#E2E8F0" />
          <rect x="10" y="29" width="24" height="2" rx="1" fill="#94A3B8" />
          <rect x="6" y="38" width="40" height="14" rx="2" fill="#E2E8F0" />
          <rect x="10" y="41" width="32" height="2" rx="1" fill="#94A3B8" />
          <rect x="10" y="45" width="28" height="2" rx="1" fill="#94A3B8" />
          <rect x="56" y="14" width="38" height="38" rx="3" fill="#CBD5E1" />
        </svg>
      );
    case "contact_form":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="30" y="5" width="40" height="4" rx="1.5" fill="#334155" />
          <rect x="22" y="14" width="56" height="7" rx="2" fill="#fff" />
          <rect x="22" y="14" width="56" height="7" rx="2" stroke="#CBD5E1" />
          <rect x="22" y="24" width="56" height="7" rx="2" fill="#fff" />
          <rect x="22" y="24" width="56" height="7" rx="2" stroke="#CBD5E1" />
          <rect x="22" y="34" width="56" height="11" rx="2" fill="#fff" />
          <rect x="22" y="34" width="56" height="11" rx="2" stroke="#CBD5E1" />
          <rect x="22" y="48" width="56" height="6" rx="2" fill="#3B82F6" />
        </svg>
      );
    case "reviews":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="30" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="13" width="88" height="18" rx="3" fill="#E2E8F0" />
          <rect x="10" y="16" width="30" height="3" rx="1" fill="#F59E0B" />
          <rect x="10" y="21" width="60" height="2" rx="1" fill="#94A3B8" />
          <rect x="10" y="25" width="20" height="2" rx="1" fill="#334155" />
          <rect x="6" y="34" width="88" height="18" rx="3" fill="#E2E8F0" />
          <rect x="10" y="37" width="30" height="3" rx="1" fill="#F59E0B" />
          <rect x="10" y="42" width="55" height="2" rx="1" fill="#94A3B8" />
          <rect x="10" y="46" width="20" height="2" rx="1" fill="#334155" />
        </svg>
      );
    case "social_posts":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="34" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="14" width="26" height="36" rx="2" fill="#E2E8F0" />
          <circle cx="12" cy="20" r="2.5" fill="#3B82F6" />
          <rect x="17" y="18" width="12" height="2" rx="1" fill="#334155" />
          <rect x="17" y="21" width="8" height="1.5" rx="1" fill="#94A3B8" />
          <rect x="9" y="26" width="20" height="14" rx="1.5" fill="#CBD5E1" />
          <rect x="9" y="42" width="16" height="2" rx="1" fill="#94A3B8" />
          <rect x="37" y="14" width="26" height="36" rx="2" fill="#E2E8F0" />
          <circle cx="43" cy="20" r="2.5" fill="#EC4899" />
          <rect x="48" y="18" width="12" height="2" rx="1" fill="#334155" />
          <rect x="48" y="21" width="8" height="1.5" rx="1" fill="#94A3B8" />
          <rect x="40" y="26" width="20" height="14" rx="1.5" fill="#CBD5E1" />
          <rect x="40" y="42" width="16" height="2" rx="1" fill="#94A3B8" />
          <rect x="68" y="14" width="26" height="36" rx="2" fill="#E2E8F0" />
          <circle cx="74" cy="20" r="2.5" fill="#8B5CF6" />
          <rect x="79" y="18" width="12" height="2" rx="1" fill="#334155" />
          <rect x="79" y="21" width="8" height="1.5" rx="1" fill="#94A3B8" />
          <rect x="71" y="26" width="20" height="14" rx="1.5" fill="#CBD5E1" />
          <rect x="71" y="42" width="16" height="2" rx="1" fill="#94A3B8" />
        </svg>
      );
    case "blog":
      return (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          fill="none"
          className="rounded"
        >
          <rect width={w} height={h} rx="3" fill="#F8FAFC" />
          <rect x="6" y="5" width="34" height="4" rx="1.5" fill="#334155" />
          <rect x="6" y="14" width="40" height="36" rx="2" fill="#E2E8F0" />
          <rect x="10" y="18" width="32" height="16" rx="1.5" fill="#CBD5E1" />
          <rect x="10" y="38" width="28" height="3" rx="1" fill="#334155" />
          <rect x="10" y="44" width="20" height="2" rx="1" fill="#94A3B8" />
          <rect x="54" y="14" width="40" height="16" rx="2" fill="#E2E8F0" />
          <rect x="58" y="18" width="20" height="3" rx="1" fill="#334155" />
          <rect x="58" y="24" width="28" height="2" rx="1" fill="#94A3B8" />
          <rect x="54" y="34" width="40" height="16" rx="2" fill="#E2E8F0" />
          <rect x="58" y="38" width="20" height="3" rx="1" fill="#334155" />
          <rect x="58" y="44" width="28" height="2" rx="1" fill="#94A3B8" />
        </svg>
      );
    default:
      return null;
  }
}

function LandingPagePreviewSvg({
  variant,
}: {
  variant: "hero" | "classic" | "minimal";
}) {
  const w = 120;
  const h = 80;
  if (variant === "hero") {
    return (
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        fill="none"
        className="rounded"
      >
        <rect width={w} height={h} rx="4" fill="#E2E8F0" />
        <rect x="0" y="0" width={w} height="50" rx="4" fill="#94A3B8" />
        <rect x="10" y="12" width="50" height="6" rx="2" fill="#fff" />
        <rect x="10" y="22" width="35" height="4" rx="1" fill="#CBD5E1" />
        <rect x="10" y="30" width="24" height="8" rx="2" fill="#3B82F6" />
        <rect x="8" y="56" width="24" height="18" rx="2" fill="#CBD5E1" />
        <rect x="36" y="56" width="24" height="18" rx="2" fill="#CBD5E1" />
        <rect x="64" y="56" width="24" height="18" rx="2" fill="#CBD5E1" />
        <rect x="92" y="56" width="24" height="18" rx="2" fill="#CBD5E1" />
      </svg>
    );
  }
  if (variant === "classic") {
    return (
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        fill="none"
        className="rounded"
      >
        <rect width={w} height={h} rx="4" fill="#E2E8F0" />
        <rect x="0" y="0" width={w} height="32" rx="4" fill="#94A3B8" />
        <rect x="10" y="38" width="50" height="6" rx="2" fill="#334155" />
        <rect x="10" y="48" width="70" height="4" rx="1" fill="#94A3B8" />
        <rect x="8" y="58" width="24" height="16" rx="2" fill="#CBD5E1" />
        <rect x="36" y="58" width="24" height="16" rx="2" fill="#CBD5E1" />
        <rect x="64" y="58" width="24" height="16" rx="2" fill="#CBD5E1" />
        <rect x="92" y="58" width="24" height="16" rx="2" fill="#CBD5E1" />
      </svg>
    );
  }
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      fill="none"
      className="rounded"
    >
      <rect width={w} height={h} rx="4" fill="#F8FAFC" />
      <rect x="10" y="8" width="40" height="6" rx="2" fill="#334155" />
      <rect x="10" y="18" width="60" height="4" rx="1" fill="#94A3B8" />
      <rect x="10" y="26" width="100" height="1" fill="#E2E8F0" />
      <rect x="8" y="32" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="36" y="32" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="64" y="32" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="92" y="32" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="8" y="54" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="36" y="54" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="64" y="54" width="24" height="18" rx="2" fill="#CBD5E1" />
      <rect x="92" y="54" width="24" height="18" rx="2" fill="#CBD5E1" />
    </svg>
  );
}

function ProductLayoutPreviewSvg({
  variant,
}: {
  variant: "grid" | "list" | "featured";
}) {
  const w = 120;
  const h = 80;
  if (variant === "grid") {
    return (
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        fill="none"
        className="rounded"
      >
        <rect width={w} height={h} rx="4" fill="#F8FAFC" />
        <rect x="6" y="6" width="34" height="28" rx="3" fill="#CBD5E1" />
        <rect x="10" y="36" width="26" height="3" rx="1" fill="#334155" />
        <rect x="44" y="6" width="34" height="28" rx="3" fill="#CBD5E1" />
        <rect x="48" y="36" width="26" height="3" rx="1" fill="#334155" />
        <rect x="82" y="6" width="34" height="28" rx="3" fill="#CBD5E1" />
        <rect x="86" y="36" width="26" height="3" rx="1" fill="#334155" />
        <rect x="6" y="44" width="34" height="28" rx="3" fill="#CBD5E1" />
        <rect x="10" y="74" width="26" height="3" rx="1" fill="#334155" />
        <rect x="44" y="44" width="34" height="28" rx="3" fill="#CBD5E1" />
        <rect x="48" y="74" width="26" height="3" rx="1" fill="#334155" />
        <rect x="82" y="44" width="34" height="28" rx="3" fill="#CBD5E1" />
        <rect x="86" y="74" width="26" height="3" rx="1" fill="#334155" />
      </svg>
    );
  }
  if (variant === "list") {
    return (
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        fill="none"
        className="rounded"
      >
        <rect width={w} height={h} rx="4" fill="#F8FAFC" />
        <rect x="6" y="6" width="22" height="18" rx="3" fill="#CBD5E1" />
        <rect x="32" y="8" width="50" height="4" rx="1" fill="#334155" />
        <rect x="32" y="14" width="70" height="3" rx="1" fill="#94A3B8" />
        <rect x="32" y="19" width="20" height="3" rx="1" fill="#3B82F6" />
        <rect x="6" y="28" width="22" height="18" rx="3" fill="#CBD5E1" />
        <rect x="32" y="30" width="50" height="4" rx="1" fill="#334155" />
        <rect x="32" y="36" width="70" height="3" rx="1" fill="#94A3B8" />
        <rect x="32" y="41" width="20" height="3" rx="1" fill="#3B82F6" />
        <rect x="6" y="50" width="22" height="18" rx="3" fill="#CBD5E1" />
        <rect x="32" y="52" width="50" height="4" rx="1" fill="#334155" />
        <rect x="32" y="58" width="70" height="3" rx="1" fill="#94A3B8" />
        <rect x="32" y="63" width="20" height="3" rx="1" fill="#3B82F6" />
      </svg>
    );
  }
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      fill="none"
      className="rounded"
    >
      <rect width={w} height={h} rx="4" fill="#F8FAFC" />
      <rect x="4" y="4" width="55" height="36" rx="3" fill="#CBD5E1" />
      <rect x="63" y="6" width="20" height="3" rx="1" fill="#3B82F6" />
      <rect x="63" y="12" width="50" height="5" rx="1" fill="#334155" />
      <rect x="63" y="20" width="50" height="3" rx="1" fill="#94A3B8" />
      <rect x="63" y="25" width="45" height="3" rx="1" fill="#94A3B8" />
      <rect x="63" y="32" width="24" height="4" rx="1" fill="#3B82F6" />
      <rect x="4" y="44" width="34" height="28" rx="3" fill="#CBD5E1" />
      <rect x="8" y="74" width="26" height="3" rx="1" fill="#334155" />
      <rect x="42" y="44" width="34" height="28" rx="3" fill="#CBD5E1" />
      <rect x="46" y="74" width="26" height="3" rx="1" fill="#334155" />
      <rect x="80" y="44" width="34" height="28" rx="3" fill="#CBD5E1" />
      <rect x="84" y="74" width="26" height="3" rx="1" fill="#334155" />
    </svg>
  );
}

function PopupFlowEditor({
  steps,
  onChange,
}: {
  steps: PopupFlowStep[];
  onChange: (steps: PopupFlowStep[]) => void;
}) {
  const genId = () => Math.random().toString(36).slice(2, 8);

  const addStep = () => {
    onChange([
      ...steps,
      {
        id: genId(),
        question: "",
        answers: [{ id: genId(), label: "" }],
      },
    ]);
  };

  const removeStep = (idx: number) => {
    const removed = steps[idx]!;
    const updated = steps.filter((_, i) => i !== idx);
    updated.forEach((step) => {
      step.answers.forEach((a) => {
        if (a.nextStepId === removed.id) {
          a.nextStepId = undefined;
        }
      });
    });
    onChange(updated);
  };

  const editStep = (idx: number, question: string) => {
    const updated = [...steps];
    updated[idx] = { ...updated[idx]!, question };
    onChange(updated);
  };

  const addAnswer = (stepIdx: number) => {
    const updated = [...steps];
    const step = { ...updated[stepIdx]! };
    step.answers = [...step.answers, { id: genId(), label: "" }];
    updated[stepIdx] = step;
    onChange(updated);
  };

  const removeAnswer = (stepIdx: number, ansIdx: number) => {
    const updated = [...steps];
    const step = { ...updated[stepIdx]! };
    step.answers = step.answers.filter((_, i) => i !== ansIdx);
    updated[stepIdx] = step;
    onChange(updated);
  };

  const editAnswer = (
    stepIdx: number,
    ansIdx: number,
    fields: { label?: string; nextStepId?: string }
  ) => {
    const updated = [...steps];
    const step = { ...updated[stepIdx]! };
    step.answers = [...step.answers];
    step.answers[ansIdx] = { ...step.answers[ansIdx]!, ...fields };
    updated[stepIdx] = step;
    onChange(updated);
  };

  const inputClass =
    "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white group-data-[focus=true]:border-4 group-data-[focus=true]:border-black";

  return (
    <div className="space-y-3">
      {steps.map((step, stepIdx) => (
        <div
          key={step.id}
          className="rounded-lg border border-gray-200 bg-gray-50 p-3"
        >
          <div className="mb-2 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-800 text-xs font-bold text-white">
              {stepIdx + 1}
            </span>
            <Input
              size="sm"
              classNames={{ inputWrapper: inputClass }}
              variant="bordered"
              placeholder="Question text"
              value={step.question}
              onChange={(e) => editStep(stepIdx, e.target.value)}
              className="flex-1"
            />
            <button
              type="button"
              onClick={() => removeStep(stepIdx)}
              className="text-xs text-red-500 hover:text-red-700"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
          <div className="ml-8 space-y-2">
            {step.answers.map((ans, ansIdx) => (
              <div key={ans.id} className="flex items-center gap-2">
                <Input
                  size="sm"
                  classNames={{ inputWrapper: inputClass }}
                  variant="bordered"
                  placeholder="Answer label"
                  value={ans.label}
                  onChange={(e) =>
                    editAnswer(stepIdx, ansIdx, { label: e.target.value })
                  }
                  className="flex-1"
                />
                <select
                  value={ans.nextStepId || "__capture__"}
                  onChange={(e) =>
                    editAnswer(stepIdx, ansIdx, {
                      nextStepId:
                        e.target.value === "__capture__"
                          ? undefined
                          : e.target.value,
                    })
                  }
                  className="rounded border border-gray-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="__capture__">→ Email capture</option>
                  {steps
                    .filter((s) => s.id !== step.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        → Step {steps.findIndex((x) => x.id === s.id) + 1}
                        {s.question ? `: ${s.question.slice(0, 20)}` : ""}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeAnswer(stepIdx, ansIdx)}
                  className="text-xs text-red-400 hover:text-red-600"
                  disabled={step.answers.length <= 1}
                >
                  <XMarkIcon
                    aria-hidden="true"
                    className="inline h-[1em] w-[1em] align-[-0.125em]"
                  />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => addAnswer(stepIdx)}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              + Add Answer
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={addStep}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Flow Step
      </button>
      {steps.length === 0 && (
        <p className="text-xs text-gray-400 italic">
          No flow steps. The popup will show the email capture directly.
        </p>
      )}
    </div>
  );
}

export default ShopProfileForm;
