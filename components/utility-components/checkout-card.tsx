import { formatDate } from "@/utils/format-date";
import { formatWithCommas } from "@/components/utility-components/display-monetary-info";
import { useContext, useEffect, useRef, useState } from "react";
import { Event, nip19 } from "nostr-tools";
import parseTags, {
  ProductData,
} from "@/utils/parsers/product-parser-functions";
import { formatHandlingTime } from "@/utils/parsers/product-tag-helpers";
import { getListingSlug } from "@/utils/url-slugs";
import { listingSelectionFromQuery } from "@/utils/listing-variant-query";
import { ProfileWithDropdown } from "./profile/profile-dropdown";
import { DisplayCheckoutCost } from "./display-monetary-info";
import ProductInvoiceCard from "../product-invoice-card";
import { useRouter } from "next/router";
import {
  Button,
  Chip,
  Input,
  useDisclosure,
  Dropdown,
  DropdownTrigger,
  DropdownMenu,
  DropdownItem,
  Select,
  SelectItem,
} from "@heroui/react";
import { locationAvatar } from "./dropdowns/location-dropdown";
import {
  ArrowLongDownIcon,
  EllipsisVerticalIcon,
  ExclamationTriangleIcon,
  FaceFrownIcon,
  FaceSmileIcon,
  HandThumbDownIcon,
  HandThumbUpIcon,
  MapPinIcon,
} from "@heroicons/react/24/outline";
import BeefInitiativeBadge from "./beef-initiative-badge";
import {
  ReviewsContext,
  ProductContext,
  ProfileMapContext,
  ShopMapContext,
} from "@/utils/context/context";
import { isDeletedNostrProfile } from "@/utils/profile-display";
import FreeShippingNotification from "../free-shipping-notification";
import FailureModal from "../utility-components/failure-modal";
import {
  getCachedSellerCustomDomainBaseUrl,
  prefetchSellerCustomDomainBaseUrl,
  shareProductUrl,
} from "@/utils/storefront/seller-share-url";
import SuccessModal from "../utility-components/success-modal";
import SignInModal from "../sign-in/SignInModal";
import currencySelection from "../../public/currencySelection.json";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import VolumeSelector from "./volume-selector";
import WeightSelector from "./weight-selector";
import { BLUEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import BulkSelector from "./bulk-selector";
import ZapsnagButton from "@/components/ZapsnagButton";
import { RawEventModal, EventIdModal } from "./modals/event-modals";
import LabReportChip from "./lab-report-chip";
import SubscriptionPricingCards from "./subscription-pricing-cards";
import SellerReviewReply from "./seller-review-reply";
import useReportEventFlow from "./use-report-event-flow";
import { getLocalStorageJson } from "@/utils/safe-json";
import { CartDiscountsMap, isCartDiscountsMap } from "@/utils/cart-discounts";
import { joinClassNames } from "@/utils/class-names";
import { getAffiliateRefCookie } from "./affiliate-ref-tracker";
import { listingOptionPrompt } from "@/utils/listing-option-prompt";
import {
  LISTING_BUY_BAR_HEIGHT_VAR,
  clearRootCssVar,
  setRootCssPx,
} from "@/utils/bottom-inset";

const SUMMARY_CHARACTER_LIMIT = 200;

export default function CheckoutCard({
  productData,
  setFiatOrderIsPlaced,
  setFiatOrderFailed,
  setInvoiceIsPaid,
  setInvoiceGenerationFailed,
  setCashuPaymentSent,
  setCashuPaymentFailed,
  rawEvent,
  sellerAccountDeleted: sellerAccountDeletedProp = false,
}: {
  productData: ProductData;
  setFiatOrderIsPlaced: (fiatOrderIsPlaced: boolean) => void;
  setFiatOrderFailed: (fiatOrderFailed: boolean) => void;
  setInvoiceIsPaid: (invoiceIsPaid: boolean) => void;
  setInvoiceGenerationFailed: (invoiceGenerationFailed: boolean) => void;
  setCashuPaymentSent: (cashuPaymentSent: boolean) => void;
  setCashuPaymentFailed: (cashuPaymentFailed: boolean) => void;
  rawEvent?: Event;
  sellerAccountDeleted?: boolean;
}) {
  const { pubkey: userPubkey, isLoggedIn } = useContext(SignerContext);
  const productEventContext = useContext(ProductContext);
  const profileContext = useContext(ProfileMapContext);
  const shopMapContext = useContext(ShopMapContext);
  const sellerAccountDeleted =
    sellerAccountDeletedProp ||
    isDeletedNostrProfile(
      profileContext.profileData.get(productData.pubkey)?.content
    );
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { openReportFlow, reportFlowUi } = useReportEventFlow({
    targetLabel: "Listing",
    reportedPubkey: productData?.pubkey,
    reportedEventId: productData?.id,
    onRequireLogin: onOpen,
  });
  const isOwnListing = productData?.pubkey === userPubkey;
  const [showFreeShippingNotification, setShowFreeShippingNotification] =
    useState(false);
  const [showRawEventModal, setShowRawEventModal] = useState(false);
  const [showEventIdModal, setShowEventIdModal] = useState(false);

  const router = useRouter();

  const [isExpanded, setIsExpanded] = useState(false);
  const [isBeingPaid, setIsBeingPaid] = useState(false);
  const [carouselStart, setCarouselStart] = useState(0);
  const [selectedImage, setSelectedImage] = useState(productData.images[0]);
  const [selectedSize, setSelectedSize] = useState<string | undefined>(
    undefined
  );
  const [hasSizes, setHasSizes] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<string | undefined>(
    undefined
  );
  const [isAdded, setIsAdded] = useState(false);

  const [merchantReview, setMerchantReview] = useState(0);
  const [productReviews, setProductReviews] =
    useState<Map<string, string[][]>>();
  const [isFetchingReviews, setIsFetchingReviews] = useState(false);

  const [merchantQuality, setMerchantQuality] = useState("");

  const [showFailureModal, setShowFailureModal] = useState(false);
  const [failureText, setFailureText] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  const [cart, setCart] = useState<ProductData[]>([]);
  const [selectedVolume, setSelectedVolume] = useState<string>("");
  const [selectedWeight, setSelectedWeight] = useState<string>("");
  const [selectedBulkOption, setSelectedBulkOption] = useState<string>("1");
  const [currentPrice, setCurrentPrice] = useState(productData.price);
  const [discountCode, setDiscountCode] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState<number>(0);
  // Shipping discount tied to the same redeemed code. Independent from the
  // product percentage — a welcome code can be shipping-only (e.g. free
  // shipping with 0% product discount).
  const [appliedShippingDiscount, setAppliedShippingDiscount] = useState<{
    type: "none" | "free" | "percent" | "fixed";
    value: number;
  }>({ type: "none", value: 0 });
  const [discountError, setDiscountError] = useState("");
  const [discountOpen, setDiscountOpen] = useState(false);
  const optionPickerRef = useRef<HTMLDivElement>(null);
  const buyBarRef = useRef<HTMLDivElement>(null);
  const [affiliateMeta, setAffiliateMeta] = useState<{
    code: string;
    codeId: number;
    affiliateId: number;
    buyerDiscountType: "percent" | "fixed";
    buyerDiscountValue: number;
    rebateType: "percent" | "fixed";
    rebateValue: number;
  } | null>(null);
  const [satsEstimate, setSatsEstimate] = useState<number | null>(null);

  const hasSubscription = !!(
    productData.subscriptionEnabled &&
    productData.subscriptionDiscount &&
    productData.subscriptionFrequency &&
    productData.subscriptionFrequency.length > 0
  );
  const [isSubscriptionSelected, setIsSubscriptionSelected] = useState(
    hasSubscription && productData.subscriptionDefaultSelected === true
  );
  const [selectedFrequency, setSelectedFrequency] = useState<string>(
    hasSubscription && productData.subscriptionFrequency?.[0]
      ? productData.subscriptionFrequency[0]
      : ""
  );

  const reviewsContext = useContext(ReviewsContext);

  const containerRef = useRef<HTMLDivElement>(null);

  const hasVolumes = productData.volumes && productData.volumes.length > 0;
  const hasWeights = productData.weights && productData.weights.length > 0;
  const hasVariants = !!productData.variants && productData.variants.length > 0;

  const activeBulkPrices = (() => {
    const selectedDimension = selectedVolume || selectedWeight;
    if (selectedDimension && productData.variantBulkPrices) {
      const variantTiers = productData.variantBulkPrices.get(selectedDimension);
      if (variantTiers && variantTiers.size > 0) return variantTiers;
    }
    if (productData.bulkPrices && productData.bulkPrices.size > 0) {
      return productData.bulkPrices;
    }
    return null;
  })();
  const hasBulkPrices = activeBulkPrices !== null && activeBulkPrices.size > 0;

  const isExpired = productData.expiration
    ? Date.now() / 1000 > productData.expiration
    : false;

  const isZapsnag =
    productData.d === "zapsnag" || productData.categories?.includes("zapsnag");

  const optionPrompt = listingOptionPrompt({
    hasSizes,
    selectedSize,
    hasVolumes: !!hasVolumes,
    selectedVolume,
    hasWeights: !!hasWeights,
    selectedWeight,
    hasVariants,
    selectedVariant,
  });
  const needsOption = optionPrompt !== null;
  const purchaseBlocked = needsOption || isExpired;

  const focusOptionPicker = () => {
    const picker = optionPickerRef.current;
    if (!picker) return;
    picker.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusable = picker.querySelector<HTMLElement>(
      "button, [role='button'], input, select"
    );
    focusable?.focus();
  };

  const handleBuyNowClick = () => {
    if (sellerAccountDeleted) return;
    if (needsOption) {
      focusOptionPicker();
      return;
    }
    toggleBuyNow();
  };

  useEffect(() => {
    // Preload so the share click never awaits the network — navigator.share
    // must run inside the click's transient user activation.
    prefetchSellerCustomDomainBaseUrl(productData.pubkey);
  }, [productData.pubkey]);

  useEffect(() => {
    setSelectedBulkOption("1");
  }, [selectedVolume, selectedWeight]);

  useEffect(() => {
    if (selectedBulkOption && selectedBulkOption !== "1" && activeBulkPrices) {
      const bulkPrice = activeBulkPrices.get(parseInt(selectedBulkOption));
      if (bulkPrice !== undefined) {
        setCurrentPrice(bulkPrice);
        return;
      }
    }
    if (selectedVolume && productData.volumePrices) {
      const volumePrice = productData.volumePrices.get(selectedVolume);
      if (volumePrice !== undefined) {
        setCurrentPrice(volumePrice);
        return;
      }
    }
    if (selectedWeight && productData.weightPrices) {
      const weightPrice = productData.weightPrices.get(selectedWeight);
      if (weightPrice !== undefined) {
        setCurrentPrice(weightPrice);
        return;
      }
    }
    setCurrentPrice(productData.price);
  }, [
    selectedVolume,
    productData.price,
    productData.volumePrices,
    selectedWeight,
    productData.weightPrices,
    selectedBulkOption,
    activeBulkPrices,
  ]);

  const toggleExpand = () => {
    setIsExpanded(!isExpanded);
  };

  const renderSummary = () => {
    if (productData.summary.length <= SUMMARY_CHARACTER_LIMIT || isExpanded) {
      return productData.summary;
    }
    return `${productData.summary.slice(0, SUMMARY_CHARACTER_LIMIT)}...`;
  };

  const VISIBLE_THUMBNAIL_COUNT = 3;

  const carouselThumbnails =
    productData.images.length <= VISIBLE_THUMBNAIL_COUNT
      ? productData.images.map((image, index) => ({ image, index }))
      : Array.from({ length: VISIBLE_THUMBNAIL_COUNT }, (_, i) => {
          const index = (carouselStart + i) % productData.images.length;
          return { image: productData.images[index], index };
        });

  const cycleCarousel = () => {
    setCarouselStart((prev) => (prev + 1) % productData.images.length);
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const cartList = getLocalStorageJson<ProductData[]>("cart", [], {
        removeOnError: true,
        validate: Array.isArray,
      });
      if (cartList && cartList.length > 0) {
        setCart(cartList);
      }
    }
  }, []);

  useEffect(() => {
    const productExists = cart.some(
      (item: ProductData) => item.id === productData.id
    );
    if (productExists) {
      setIsAdded(true);
    }
  }, [cart, productData.id]);

  useEffect(() => {
    setIsFetchingReviews(true);
    if (
      productData.pubkey &&
      reviewsContext.merchantReviewsData.has(productData.pubkey) &&
      typeof reviewsContext.merchantReviewsData.get(productData.pubkey) !=
        "undefined" &&
      reviewsContext.productReviewsData.has(productData.pubkey) &&
      typeof reviewsContext.productReviewsData.get(productData.pubkey) !=
        "undefined"
    ) {
      const merchantScoresMap = reviewsContext.merchantReviewsData;
      const productReviewScore = reviewsContext.productReviewsData.get(
        productData.pubkey
      );
      if (merchantScoresMap && productReviewScore) {
        for (const [productPubkey, scores] of merchantScoresMap.entries()) {
          if (productPubkey === productData.pubkey) {
            const averageScore =
              scores.reduce((a, b) => a + b, 0) / scores.length;
            setMerchantReview(averageScore);
          }
        }
        const productReviewValue = productData.d
          ? productReviewScore.get(productData.d)
          : undefined;
        setProductReviews(
          productReviewValue !== undefined
            ? productReviewValue
            : new Map<string, string[][]>()
        );
      }
    }
    setIsFetchingReviews(false);
  }, [productData.pubkey, reviewsContext, productData.d]);

  useEffect(() => {
    const bar = buyBarRef.current;
    if (!bar || isBeingPaid || isZapsnag) {
      clearRootCssVar(LISTING_BUY_BAR_HEIGHT_VAR);
      return;
    }
    const sync = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) {
        clearRootCssVar(LISTING_BUY_BAR_HEIGHT_VAR);
        return;
      }
      setRootCssPx(
        LISTING_BUY_BAR_HEIGHT_VAR,
        bar.getBoundingClientRect().height
      );
    };
    sync();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    observer?.observe(bar);
    window.addEventListener("resize", sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
      clearRootCssVar(LISTING_BUY_BAR_HEIGHT_VAR);
    };
  }, [isBeingPaid, isZapsnag, productData.id]);

  useEffect(() => {
    setHasSizes(
      !!(
        productData.sizes &&
        productData.sizes.length > 0 &&
        productData.sizes.some(
          (size) => (productData.sizeQuantities?.get(size) || 0) > 0
        )
      )
    );
  }, [productData.sizes, productData.sizeQuantities]);

  useEffect(() => {
    if (router.isReady === false) return;
    const selection = listingSelectionFromQuery(
      router.query || {},
      productData
    );
    if (!selection) return;
    if (selection.size) setSelectedSize(selection.size);
    if (selection.volume) setSelectedVolume(selection.volume);
    if (selection.weight) setSelectedWeight(selection.weight);
    if (selection.variant) setSelectedVariant(selection.variant);
  }, [
    productData,
    router.isReady,
    router.query,
    router.query?.variant,
    router.query?.size,
    router.query?.volume,
    router.query?.weight,
  ]);

  useEffect(() => {
    if (sellerAccountDeleted) {
      setMerchantQuality("");
    } else if (!reviewsContext.merchantReviewsData.has(productData.pubkey)) {
      setMerchantQuality("");
    } else if (merchantReview >= 0.75) {
      setMerchantQuality("Trustworthy");
    } else if (merchantReview >= 0.5) {
      setMerchantQuality("Solid");
    } else if (merchantReview >= 0.25) {
      setMerchantQuality("Questionable");
    } else {
      setMerchantQuality("Don't trust, don't bother verifying");
    }
  }, [
    reviewsContext,
    merchantReview,
    productData.pubkey,
    sellerAccountDeleted,
  ]);

  const toggleBuyNow = () => {
    if (sellerAccountDeleted) return;
    setIsBeingPaid(!isBeingPaid);
  };

  const handleAddToCart = () => {
    if (sellerAccountDeleted) return;
    if (
      !currencySelection.hasOwnProperty(productData.currency.toUpperCase()) ||
      productData.totalCost < 1
    ) {
      setFailureText(
        "The price and/or currency set for this listing was invalid."
      );
      setShowFailureModal(true);
      return;
    }
    let updatedCart = [];
    const productToAdd = { ...productData };

    if (selectedSize) {
      productToAdd.selectedSize = selectedSize;
    }
    if (selectedVariant) {
      productToAdd.selectedVariant = selectedVariant;
    }
    if (selectedVolume) {
      productToAdd.selectedVolume = selectedVolume;
      if (productData.volumePrices) {
        const volumePrice = productData.volumePrices.get(selectedVolume);
        if (volumePrice !== undefined) {
          productToAdd.volumePrice = volumePrice;
        }
      }
    }
    if (selectedWeight) {
      productToAdd.selectedWeight = selectedWeight;
      if (productData.weightPrices) {
        const weightPrice = productData.weightPrices.get(selectedWeight);
        if (weightPrice !== undefined) {
          productToAdd.weightPrice = weightPrice;
        }
      }
    }
    if (selectedBulkOption && selectedBulkOption !== "1" && activeBulkPrices) {
      productToAdd.selectedBulkOption = parseInt(selectedBulkOption);
      const bulkPrice = activeBulkPrices.get(parseInt(selectedBulkOption));
      if (bulkPrice !== undefined) {
        productToAdd.bulkPrice = bulkPrice;
      }
    }

    // Carry the buyer's subscription choice into the cart. If they explicitly
    // picked one-time purchase, the cart must not default the Subscribe & Save
    // toggle on for this product. Only meaningful when the product offers a
    // subscription at all.
    if (hasSubscription) {
      productToAdd.selectedSubscription = isSubscriptionSelected;
      if (isSubscriptionSelected && selectedFrequency) {
        productToAdd.selectedSubscriptionFrequency = selectedFrequency;
      }
    }

    updatedCart = [...cart, productToAdd];
    setCart(updatedCart);
    localStorage.setItem("cart", JSON.stringify(updatedCart));

    // Affiliate codes and regular discount codes live in different tables, so
    // they need to be persisted under different keys — otherwise the cart
    // would revalidate an affiliate code against the regular discount-code
    // endpoint, treat it as invalid, and silently drop it at checkout.
    if (affiliateMeta && affiliateMeta.code) {
      try {
        const stored = localStorage.getItem("cartAffiliates");
        const affs = stored ? JSON.parse(stored) : {};
        affs[productData.pubkey] = { code: affiliateMeta.code };
        localStorage.setItem("cartAffiliates", JSON.stringify(affs));
      } catch {}
    } else if (appliedDiscount > 0 && discountCode) {
      const storedDiscounts = localStorage.getItem("cartDiscounts");
      const discounts = storedDiscounts ? JSON.parse(storedDiscounts) : {};
      discounts[productData.pubkey] = {
        code: discountCode,
      };
      localStorage.setItem("cartDiscounts", JSON.stringify(discounts));
    }

    const sellerShop = shopMapContext.shopData.get(productData.pubkey);
    if (
      sellerShop &&
      sellerShop.content.freeShippingThreshold &&
      sellerShop.content.freeShippingThreshold > 0
    ) {
      setShowFreeShippingNotification(true);

      // Store discount code if applied — affiliate codes go to a separate
      // key so the cart's regular-discount revalidator doesn't drop them.
      if (affiliateMeta && affiliateMeta.code) {
        try {
          const stored = localStorage.getItem("cartAffiliates");
          const affs = stored ? JSON.parse(stored) : {};
          affs[productData.pubkey] = { code: affiliateMeta.code };
          localStorage.setItem("cartAffiliates", JSON.stringify(affs));
        } catch {}
      } else if (appliedDiscount > 0 && discountCode) {
        const discounts = getLocalStorageJson<CartDiscountsMap>(
          "cartDiscounts",
          {},
          {
            removeOnError: true,
            removeOnValidationError: true,
            validate: isCartDiscountsMap,
          }
        );
        discounts[productData.pubkey] = {
          code: discountCode,
        };
        localStorage.setItem("cartDiscounts", JSON.stringify(discounts));
      }
    } else {
      onOpen();
    }
  };

  const handleShare = () => {
    const allParsed = productEventContext.productEvents
      .filter((e: Event) => e.kind !== 1)
      .map((e: Event) => parseTags(e))
      .filter((p: ProductData | undefined): p is ProductData => !!p);

    const slug = getListingSlug(productData, allParsed);
    const listingPath = slug || productData.id;
    const sellerShop = shopMapContext.shopData.get(productData.pubkey);
    const sellerShopSlug = sellerShop?.content?.storefront?.shopSlug;
    // A verified custom domain always wins over the platform /stall URL (and
    // on a custom domain the stall is root-mapped, so the /stall/<slug>
    // prefix drops out). Read from the prefetched cache — awaiting here would
    // break navigator.share's transient user activation.
    const customDomainBase = getCachedSellerCustomDomainBaseUrl(
      productData.pubkey
    );
    const sharePath = sellerShopSlug
      ? `/stall/${sellerShopSlug}/listing/${listingPath}`
      : `/listing/${listingPath}`;
    const shareUrl = customDomainBase
      ? `${customDomainBase}/listing/${listingPath}`
      : `${window.location.origin}${sharePath}`;
    shareProductUrl({
      title: productData.title,
      shareUrl,
      onCopied: () => setShowSuccessModal(true),
    });
  };

  const handleSendMessage = (pubkeyToOpenChatWith: string) => {
    if (isLoggedIn) {
      const allParsed = productEventContext.productEvents
        .filter((e: Event) => e.kind !== 1)
        .map((e: Event) => parseTags(e))
        .filter((p: ProductData | undefined): p is ProductData => !!p);
      const slug = getListingSlug(productData, allParsed);
      const listingPath = slug || productData.id;
      const productUrl = `${window.location.origin}/listing/${listingPath}`;
      router.push({
        pathname: "/orders",
        query: {
          pk: nip19.npubEncode(pubkeyToOpenChatWith),
          isInquiry: true,
          productTitle: productData.title,
          productUrl,
        },
      });
    } else {
      onOpen();
    }
  };

  // Auto-apply affiliate code from the ?ref= cookie when the buyer lands on
  // a listing (custom domain or marketplace). Mirrors the cart's auto-apply
  // behavior so single-product checkouts also pick up the referral.
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!productData?.pubkey) return;
    if (productData.pubkey === userPubkey) return; // never self-attribute
    // Allow a re-run if we previously stored affiliateMeta but couldn't
    // compute a visible percent (fixed-amount codes when currentPrice was
    // still 0 on first paint). Otherwise, once applied we leave it alone.
    if (appliedDiscount > 0) return;
    if (affiliateMeta && affiliateMeta.buyerDiscountType !== "fixed") return;
    if (affiliateMeta && currentPrice <= 0) return;
    const code =
      (affiliateMeta && affiliateMeta.code) ||
      getAffiliateRefCookie(productData.pubkey);
    if (!code) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/affiliates/validate?sellerPubkey=${productData.pubkey}&code=${encodeURIComponent(
            code
          )}&currency=${encodeURIComponent(productData.currency || "usd")}`
        );
        if (!res.ok) return;
        const aff = await res.json();
        if (cancelled || !aff?.valid) return;
        let percent = 0;
        if (aff.buyerDiscountType === "percent") {
          percent = Number(aff.buyerDiscountValue) || 0;
        } else if (aff.buyerDiscountType === "fixed") {
          if (currentPrice > 0) {
            percent = Math.min(
              100,
              (Number(aff.buyerDiscountValue) / currentPrice) * 100
            );
          }
        }
        if (cancelled) return;
        setDiscountCode(code);
        setAppliedDiscount(percent);
        setAffiliateMeta({
          code,
          codeId: aff.codeId,
          affiliateId: aff.affiliateId,
          buyerDiscountType: aff.buyerDiscountType,
          buyerDiscountValue: Number(aff.buyerDiscountValue) || 0,
          rebateType: aff.rebateType,
          rebateValue: Number(aff.rebateValue) || 0,
        });
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [productData?.pubkey, productData?.currency, currentPrice, userPubkey]);

  const handleApplyDiscount = async () => {
    if (!discountCode.trim()) {
      setDiscountError("Please enter a discount code");
      return;
    }

    try {
      const response = await fetch(
        `/api/db/discount-codes?validate=true&code=${encodeURIComponent(
          discountCode
        )}&pubkey=${productData.pubkey}`
      );

      if (!response.ok) {
        setDiscountError("Failed to validate discount code");
        return;
      }

      const result = await response.json();

      const shipType = (result.shipping_discount_type || "none") as
        | "none"
        | "free"
        | "percent"
        | "fixed";
      const shipVal = Number(result.shipping_discount_value) || 0;
      const hasShipping = shipType !== "none";

      if (
        result.valid &&
        (Number(result.discount_percentage) > 0 || hasShipping)
      ) {
        setAppliedDiscount(Number(result.discount_percentage) || 0);
        setAppliedShippingDiscount({ type: shipType, value: shipVal });
        setDiscountError("");
      } else {
        setDiscountError("Invalid or expired discount code");
        setAppliedDiscount(0);
        setAppliedShippingDiscount({ type: "none", value: 0 });
      }
    } catch (error) {
      console.error("Failed to apply discount:", error);
      setDiscountError("Failed to apply discount code");
      setAppliedDiscount(0);
      setAppliedShippingDiscount({ type: "none", value: 0 });
    }
  };

  const handleRemoveDiscount = () => {
    setDiscountCode("");
    setAppliedDiscount(0);
    setAppliedShippingDiscount({ type: "none", value: 0 });
    setDiscountError("");
    setAffiliateMeta(null);
  };

  const renderSizeGrid = () => {
    return (
      <div className="mb-4">
        <p className="mb-2 text-sm font-semibold text-black">Select Size:</p>
        <div className="grid grid-cols-3 gap-2">
          {productData.sizes?.map((size) =>
            (productData.sizeQuantities?.get(size) || 0) > 0 ? (
              <button
                key={size}
                className={joinClassNames(
                  "shadow-neo rounded-md border-2 border-black p-2 text-sm font-bold transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                  selectedSize === size
                    ? "bg-primary-yellow text-black"
                    : "bg-white text-black"
                )}
                onClick={() => setSelectedSize(size)}
              >
                {size}
              </button>
            ) : null
          )}
        </div>
      </div>
    );
  };

  const handleSelectVariant = (variant: string) => {
    setSelectedVariant(variant);
    // Nice-to-have: shift the highlighted image to the one linked to this
    // variant option (if the seller associated one when listing).
    const linkedImage = productData.variantImages?.get(variant);
    if (linkedImage && productData.images.includes(linkedImage)) {
      setSelectedImage(linkedImage);
      const linkedIndex = productData.images.indexOf(linkedImage);
      if (linkedIndex >= 0) {
        setCarouselStart(linkedIndex);
      }
    }
  };

  const renderVariantGrid = () => {
    const variantLabel = productData.variantLabel || "Option";
    const options = productData.variants || [];

    if (productData.variantDisplay === "dropdown") {
      return (
        <div className="mb-4">
          <p className="mb-2 text-sm font-semibold text-black">
            {`Select ${variantLabel}:`}
          </p>
          <Select
            aria-label={`Select ${variantLabel}`}
            placeholder={`Choose ${variantLabel.toLowerCase()}`}
            selectedKeys={
              selectedVariant ? new Set([selectedVariant]) : new Set([])
            }
            onSelectionChange={(keys) => {
              const key = Array.from(keys as Set<string>)[0];
              if (key) handleSelectVariant(key);
            }}
            classNames={{
              trigger:
                "border-2 border-black rounded-md shadow-none bg-white data-[hover=true]:bg-white data-[focus=true]:bg-white",
              listbox:
                "bg-white [&_li]:!bg-white [&_li:hover]:!bg-primary-yellow [&_li[data-hover=true]]:!bg-primary-yellow",
              value: "!text-black",
            }}
          >
            {options.map((variant) => (
              <SelectItem key={variant}>{variant}</SelectItem>
            ))}
          </Select>
        </div>
      );
    }

    return (
      <div className="mb-4">
        <p className="mb-2 text-sm font-semibold text-black">
          {`Select ${variantLabel}:`}
          {selectedVariant ? (
            <span className="font-normal text-gray-600">
              {` ${selectedVariant}`}
            </span>
          ) : null}
        </p>
        <div className="flex flex-wrap gap-2">
          {options.map((variant) => {
            const optionImage = productData.variantImages?.get(variant);
            const isSelected = selectedVariant === variant;
            if (optionImage) {
              return (
                <button
                  key={variant}
                  type="button"
                  title={variant}
                  aria-label={variant}
                  onClick={() => handleSelectVariant(variant)}
                  className={joinClassNames(
                    "flex flex-col items-center gap-1 rounded-md border-2 p-1 transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                    isSelected
                      ? "border-primary-yellow shadow-neo"
                      : "border-black",
                    "bg-white"
                  )}
                >
                  <img
                    src={optionImage}
                    alt={variant}
                    className="h-14 w-14 rounded-xs object-cover"
                    style={{ aspectRatio: "1 / 1" }}
                  />
                  <span className="max-w-[64px] truncate text-xs font-bold text-black">
                    {variant}
                  </span>
                </button>
              );
            }
            return (
              <button
                key={variant}
                type="button"
                className={joinClassNames(
                  "shadow-neo rounded-md border-2 border-black px-3 py-2 text-sm font-bold transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                  isSelected
                    ? "bg-primary-yellow text-black"
                    : "bg-white text-black"
                )}
                onClick={() => handleSelectVariant(variant)}
              >
                {variant}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const isSatsCurrency =
    productData.currency.toLowerCase() === "sats" ||
    productData.currency.toLowerCase() === "sat";

  useEffect(() => {
    if (isSatsCurrency) {
      setSatsEstimate(null);
      return;
    }
    const fetchSatsEstimate = async () => {
      try {
        const { getSatoshiValue } = await import("@getalby/lightning-tools");
        const numSats = await getSatoshiValue({
          amount: currentPrice,
          currency: productData.currency,
        });
        setSatsEstimate(Math.round(numSats));
      } catch {
        setSatsEstimate(null);
      }
    };
    fetchSatsEstimate();
  }, [currentPrice, productData.currency, isSatsCurrency]);

  // Calculate discounted price with proper rounding
  const discountAmount =
    appliedDiscount > 0
      ? Math.ceil(((currentPrice * appliedDiscount) / 100) * 100) / 100
      : 0;

  const discountedPrice =
    appliedDiscount > 0 ? currentPrice - discountAmount : currentPrice;

  const subscriptionDiscountAmount =
    hasSubscription &&
    isSubscriptionSelected &&
    productData.subscriptionDiscount
      ? Math.ceil(
          ((currentPrice * productData.subscriptionDiscount) / 100) * 100
        ) / 100
      : 0;

  const effectivePrice =
    isSubscriptionSelected && subscriptionDiscountAmount > 0
      ? discountedPrice - subscriptionDiscountAmount
      : discountedPrice;

  const effectiveTotal = effectivePrice + (productData.shippingCost ?? 0);

  const updatedProductData = {
    ...productData,
    price: effectivePrice,
    totalCost: effectiveTotal,
    originalPrice: currentPrice,
    selectedVariant: selectedVariant || undefined,
    discountPercentage: appliedDiscount,
    weightPrice:
      selectedWeight && productData.weightPrices
        ? productData.weightPrices.get(selectedWeight)
        : undefined,
    volumePrice:
      selectedVolume && productData.volumePrices
        ? productData.volumePrices.get(selectedVolume)
        : undefined,
    selectedBulkOption:
      selectedBulkOption && selectedBulkOption !== "1"
        ? parseInt(selectedBulkOption)
        : undefined,
    bulkPrice:
      selectedBulkOption && selectedBulkOption !== "1" && activeBulkPrices
        ? activeBulkPrices.get(parseInt(selectedBulkOption))
        : undefined,
  };

  return (
    <div className="flex w-full items-center justify-center bg-white p-4">
      <div className="flex w-full max-w-7xl flex-col">
        {!isBeingPaid || sellerAccountDeleted ? (
          <>
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
              {/* LEFT COLUMN - Image Gallery */}
              <div className="flex w-full flex-row gap-4">
                {/* Vertical Thumbnails */}
                {productData.images.length > 1 && (
                  <div className="flex w-1/4 flex-col gap-2">
                    <div ref={containerRef} className="overflow-hidden">
                      <div className="flex flex-col space-y-2">
                        {carouselThumbnails.map(({ image, index }) => (
                          <img
                            key={index}
                            src={image}
                            alt={`Product image ${index + 1}`}
                            className={joinClassNames(
                              "w-full cursor-pointer rounded-md object-cover",
                              image === selectedImage
                                ? "border-primary-yellow border-2"
                                : "border-2 border-transparent"
                            )}
                            style={{ aspectRatio: "1 / 1" }}
                            onClick={() => setSelectedImage(image)}
                          />
                        ))}
                      </div>
                    </div>
                    {productData.images.length > 3 && (
                      <button
                        onClick={cycleCarousel}
                        aria-label="Show next image"
                        className="shadow-neo flex flex-col items-center rounded-md border-2 border-black bg-white py-1 transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                      >
                        <ArrowLongDownIcon className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Main Image */}
                <div
                  className={productData.images.length > 1 ? "w-3/4" : "w-full"}
                >
                  <div className="shadow-neo rounded-md border-2 border-black bg-white p-4">
                    <img
                      src={selectedImage}
                      alt="Selected product image"
                      className="w-full rounded-md object-cover"
                      style={{ aspectRatio: "1 / 1" }}
                    />
                  </div>
                  {/* Lab test results chip - shown under the main image on large screens */}
                  {productData.labReports &&
                    productData.labReports.length > 0 && (
                      <div className="mt-4 hidden lg:block">
                        <LabReportChip labReports={productData.labReports} />
                      </div>
                    )}
                </div>
              </div>

              {/* RIGHT COLUMN - Product Details */}
              <div className="flex flex-col gap-4 pr-20 lg:pr-0">
                {/* Profile & Merchant Quality */}
                <div className="flex min-h-10 flex-nowrap items-center gap-3">
                  <div className="min-w-0">
                    <ProfileWithDropdown
                      pubkey={productData.pubkey}
                      dropDownKeys={
                        productData.pubkey === userPubkey
                          ? ["shop_profile"]
                          : ["shop", "inquiry", "copy_npub", "report_profile"]
                      }
                    />
                  </div>
                  <div className="flex h-10 shrink-0 items-center">
                    {merchantQuality !== "" && (
                      <div className="shadow-neo inline-flex items-center gap-2 rounded-md border-2 border-black bg-white px-3 py-1">
                        {merchantReview >= 0.5 ? (
                          <>
                            <span className="text-lg">
                              <FaceSmileIcon
                                aria-hidden="true"
                                className="inline h-[1em] w-[1em] align-[-0.125em]"
                              />
                            </span>
                            <span className="text-sm font-semibold text-black">
                              {merchantQuality}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-lg">
                              <FaceFrownIcon
                                aria-hidden="true"
                                className="inline h-[1em] w-[1em] align-[-0.125em]"
                              />
                            </span>
                            <span className="text-sm font-semibold text-black">
                              {merchantQuality}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Product Title */}
                <div className="mt-4 flex w-full items-start justify-between">
                  <h1 className="text-left text-2xl font-bold text-black">
                    {productData.title}
                    {isExpired && (
                      <Chip color="warning" variant="flat" className="ml-2">
                        Outdated
                      </Chip>
                    )}
                  </h1>
                  {rawEvent && (
                    <Dropdown>
                      <DropdownTrigger>
                        <Button
                          isIconOnly
                          variant="light"
                          size="sm"
                          className="h-8 min-w-8"
                        >
                          <EllipsisVerticalIcon className="h-6 w-6 text-gray-500" />
                        </Button>
                      </DropdownTrigger>
                      <DropdownMenu aria-label="Event Actions">
                        <DropdownItem
                          key="view-raw"
                          onPress={() => setShowRawEventModal(true)}
                        >
                          View Raw Event
                        </DropdownItem>
                        <DropdownItem
                          key="view-id"
                          onPress={() => setShowEventIdModal(true)}
                        >
                          View Event ID
                        </DropdownItem>
                        {!isOwnListing ? (
                          <DropdownItem
                            key="report-listing"
                            className="!text-red-600 data-[hover=true]:!bg-red-600 data-[hover=true]:!text-white"
                            startContent={
                              <ExclamationTriangleIcon className="h-5 w-5" />
                            }
                            onPress={() => openReportFlow()}
                          >
                            Report Listing
                          </DropdownItem>
                        ) : null}
                      </DropdownMenu>
                    </Dropdown>
                  )}
                </div>

                {productData.beefinit_donation_percentage != null &&
                  productData.beefinit_donation_percentage > 0 && (
                    <div className="mt-2">
                      <BeefInitiativeBadge size="md" />
                    </div>
                  )}

                {productData.handlingTimeDays != null && (
                  <p className="mt-2 text-sm font-bold text-green-700">
                    {formatHandlingTime(productData.handlingTimeDays)}
                  </p>
                )}

                {/* Description */}
                <div>
                  <p className="text-base break-words whitespace-pre-wrap text-black">
                    {renderSummary()}
                  </p>
                  {productData.summary.length > SUMMARY_CHARACTER_LIMIT && (
                    <button
                      onClick={toggleExpand}
                      className="hover:text-primary-green mt-2 text-sm font-bold text-black underline"
                    >
                      {isExpanded ? "show less" : "show more"}
                    </button>
                  )}
                </div>

                {/* Expiration */}
                {productData.expiration && (
                  <p
                    className={joinClassNames(
                      "mt-1 text-left text-sm",
                      isExpired ? "font-medium text-red-500" : "text-gray-500"
                    )}
                  >
                    {isExpired ? "Expired on: " : "Valid until: "}{" "}
                    {formatDate(productData.expiration * 1000)}
                  </p>
                )}

                {/* Condition */}
                {productData.condition && (
                  <p className="text-sm text-black">
                    <span className="font-semibold">Condition:</span>{" "}
                    {productData.condition}
                  </p>
                )}

                {/* Restrictions */}
                {productData.restrictions && (
                  <p className="text-sm text-black">
                    <span className="font-semibold">Restrictions:</span>{" "}
                    <span className="text-red-600">
                      {productData.restrictions}
                    </span>
                  </p>
                )}

                {/* Lab test results chip - shown above the option selectors on small screens */}
                {productData.labReports &&
                  productData.labReports.length > 0 && (
                    <div className="lg:hidden">
                      <LabReportChip labReports={productData.labReports} />
                    </div>
                  )}

                <div ref={optionPickerRef} id="listing-option-picker">
                  {/* Volume Selector */}
                  {hasVolumes && (
                    <VolumeSelector
                      volumes={productData.volumes!}
                      volumePrices={productData.volumePrices!}
                      currency={productData.currency}
                      selectedVolume={selectedVolume}
                      onVolumeChange={setSelectedVolume}
                      isRequired={true}
                    />
                  )}

                  {/* Weight Selector */}
                  {hasWeights && (
                    <WeightSelector
                      weights={productData.weights!}
                      weightPrices={productData.weightPrices!}
                      currency={productData.currency}
                      selectedWeight={selectedWeight}
                      onWeightChange={setSelectedWeight}
                      isRequired={true}
                    />
                  )}

                  {/* Size Grid */}
                  {hasSizes && renderSizeGrid()}

                  {/* Variant Selector */}
                  {hasVariants && renderVariantGrid()}
                </div>

                {hasBulkPrices && activeBulkPrices && (
                  <BulkSelector
                    bulkPrices={activeBulkPrices}
                    basePrice={
                      selectedVolume &&
                      productData.volumePrices?.get(selectedVolume) !==
                        undefined
                        ? productData.volumePrices.get(selectedVolume)!
                        : selectedWeight &&
                            productData.weightPrices?.get(selectedWeight) !==
                              undefined
                          ? productData.weightPrices.get(selectedWeight)!
                          : productData.price
                    }
                    currency={productData.currency}
                    selectedBulkOption={selectedBulkOption}
                    onBulkChange={setSelectedBulkOption}
                  />
                )}
                {hasSubscription && (
                  <div className="mt-4">
                    <SubscriptionPricingCards
                      basePrice={currentPrice}
                      currency={productData.currency}
                      discountPercent={productData.subscriptionDiscount!}
                      frequencies={productData.subscriptionFrequency!}
                      selectedFrequency={selectedFrequency}
                      onFrequencyChange={setSelectedFrequency}
                      isSubscription={isSubscriptionSelected}
                      onSelectionChange={setIsSubscriptionSelected}
                    />
                  </div>
                )}
                {!hasSubscription && (
                  <div className="mt-4">
                    <DisplayCheckoutCost
                      monetaryInfo={updatedProductData}
                      satsEstimate={satsEstimate}
                    />
                    {selectedBulkOption && selectedBulkOption !== "1" && (
                      <p className="mt-1 text-sm text-black">
                        Bundle: {selectedBulkOption} units
                      </p>
                    )}
                  </div>
                )}

                {isZapsnag ? (
                  <div className="mt-4">
                    {sellerAccountDeleted ? null : (
                      <ZapsnagButton product={productData} />
                    )}
                  </div>
                ) : (
                  <>
                    {productData.pubkey !== userPubkey &&
                      (() => {
                        // A code is "active" when it carries EITHER a product
                        // percent discount OR a shipping discount (free /
                        // percent / fixed). Gating purely on appliedDiscount
                        // > 0 hid the Applied/Remove UI for shipping-only
                        // welcome codes — the buyer would hit Apply, the
                        // code validated, but nothing visibly changed.
                        const shipType = appliedShippingDiscount.type;
                        const shipVal = appliedShippingDiscount.value;
                        const hasShip = shipType !== "none";
                        const isApplied = appliedDiscount > 0 || hasShip;
                        const shipLabel =
                          shipType === "free"
                            ? "free shipping"
                            : shipType === "percent"
                              ? `${shipVal}% off shipping`
                              : shipType === "fixed"
                                ? `${shipVal} off shipping`
                                : "";
                        if (!discountOpen && !isApplied) {
                          return (
                            <button
                              type="button"
                              className="mt-4 text-left text-sm font-semibold text-black underline"
                              onClick={() => setDiscountOpen(true)}
                            >
                              Have a discount code?
                            </button>
                          );
                        }
                        return (
                          <div className="mt-4 space-y-2">
                            <div className="flex gap-2">
                              <Input
                                label="Discount Code"
                                placeholder="Enter code"
                                value={discountCode}
                                onChange={(e) =>
                                  setDiscountCode(e.target.value.toUpperCase())
                                }
                                className="flex-1 text-white"
                                disabled={isApplied}
                                isInvalid={!!discountError}
                                errorMessage={discountError}
                              />
                              {isApplied ? (
                                <Button
                                  color="warning"
                                  onClick={handleRemoveDiscount}
                                >
                                  Remove
                                </Button>
                              ) : (
                                <Button
                                  className={BLUEBUTTONCLASSNAMES}
                                  onClick={() => void handleApplyDiscount()}
                                >
                                  Apply
                                </Button>
                              )}
                            </div>
                            {isApplied && (
                              <p className="text-sm text-green-600">
                                {appliedDiscount > 0 && hasShip
                                  ? `${appliedDiscount}% discount + ${shipLabel} applied!`
                                  : appliedDiscount > 0
                                    ? `${appliedDiscount}% discount applied! You save ${formatWithCommas(currentPrice - discountedPrice, productData.currency)}`
                                    : `${shipLabel.charAt(0).toUpperCase()}${shipLabel.slice(1)} applied!`}
                              </p>
                            )}
                          </div>
                        );
                      })()}

                    {/* Location Chip */}
                    <div className="flex items-center gap-2">
                      <Chip
                        startContent={locationAvatar(productData.location)}
                        className="shadow-neo rounded-full border-2 border-black bg-white px-3 py-1 font-bold"
                      >
                        <span className="text-black">
                          <MapPinIcon
                            aria-hidden="true"
                            className="inline h-[1em] w-[1em] align-[-0.125em]"
                          />{" "}
                          {productData.location}
                        </span>
                      </Chip>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap gap-3">
                      {sellerAccountDeleted ? (
                        <Button
                          className="shadow-neo cursor-not-allowed rounded-md border-2 border-black bg-gray-300 px-6 py-2 font-bold text-gray-600 opacity-50"
                          disabled
                          size="lg"
                        >
                          Seller unavailable
                        </Button>
                      ) : productData.status !== "sold" ? (
                        <>
                          {/* Buy Now - Solid Yellow. Hidden on small screens
                              because the sticky bar carries the same action. */}
                          <Button
                            className={joinClassNames(
                              "bg-primary-yellow shadow-neo hidden rounded-md border-2 border-black px-6 py-2 font-bold text-black transition-transform hover:-translate-y-0.5 active:translate-y-0.5 lg:inline-flex",
                              purchaseBlocked
                                ? "cursor-not-allowed opacity-50"
                                : ""
                            )}
                            onClick={toggleBuyNow}
                            disabled={purchaseBlocked}
                            size="lg"
                          >
                            Buy Now
                          </Button>

                          {/* Add To Cart - secondary */}
                          <Button
                            className={joinClassNames(
                              "shadow-neo rounded-md border-2 border-black bg-white px-6 py-2 font-bold text-black transition-transform hover:-translate-y-0.5 hover:bg-gray-100 active:translate-y-0.5",
                              isAdded || needsOption
                                ? "cursor-not-allowed opacity-50"
                                : ""
                            )}
                            onClick={handleAddToCart}
                            disabled={isAdded || purchaseBlocked}
                            size="lg"
                          >
                            Add To Cart
                          </Button>
                        </>
                      ) : (
                        <Button
                          className="shadow-neo cursor-not-allowed rounded-md border-2 border-black bg-gray-300 px-6 py-2 font-bold text-gray-600 opacity-50"
                          disabled
                          size="lg"
                        >
                          Sold Out
                        </Button>
                      )}

                      {/* Share - secondary */}
                      <Button
                        className="shadow-neo rounded-md border-2 border-black bg-white px-6 py-2 font-bold text-black transition-transform hover:-translate-y-0.5 hover:bg-gray-100 active:translate-y-0.5"
                        onClick={() => handleShare()}
                        size="lg"
                      >
                        Share
                      </Button>
                    </div>
                  </>
                )}

                {/* Contact Vendor */}
                {productData.pubkey !== userPubkey && !sellerAccountDeleted && (
                  <p className="text-sm text-black">
                    or{" "}
                    <span
                      onClick={() => handleSendMessage(productData.pubkey)}
                      className="hover:text-primary-green cursor-pointer font-semibold underline"
                    >
                      contact seller
                    </span>
                  </p>
                )}
              </div>
            </div>

            {!isZapsnag && (
              <div
                ref={buyBarRef}
                data-listing-buy-bar
                className="fixed inset-x-0 z-40 border-t-2 border-black bg-white px-4 py-3 lg:hidden"
                style={{
                  bottom: "var(--ss-consent-banner-height, 0px)",
                }}
              >
                <div className="mx-auto flex max-w-7xl items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-bold whitespace-nowrap text-black">
                      {formatWithCommas(effectivePrice, productData.currency)}
                    </p>
                    {optionPrompt && !sellerAccountDeleted && (
                      <p className="text-sm whitespace-nowrap text-black">
                        {optionPrompt} to buy
                      </p>
                    )}
                  </div>
                  {sellerAccountDeleted ? (
                    <Button
                      className="shadow-neo shrink-0 cursor-not-allowed rounded-md border-2 border-black bg-gray-300 px-6 py-2 font-bold text-gray-600 opacity-50"
                      disabled
                      size="lg"
                    >
                      Seller unavailable
                    </Button>
                  ) : productData.status !== "sold" ? (
                    <Button
                      className="bg-primary-yellow shadow-neo shrink-0 rounded-md border-2 border-black px-6 py-2 font-bold text-black"
                      onClick={handleBuyNowClick}
                      disabled={isExpired}
                      size="lg"
                    >
                      {optionPrompt ?? "Buy Now"}
                    </Button>
                  ) : (
                    <Button
                      className="shadow-neo shrink-0 cursor-not-allowed rounded-md border-2 border-black bg-gray-300 px-6 py-2 font-bold text-gray-600 opacity-50"
                      disabled
                      size="lg"
                    >
                      Sold Out
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Product Reviews Section */}
            {!isFetchingReviews && productReviews && (
              <div className="mt-8">
                <h2 className="mb-4 text-2xl font-bold text-black">
                  Product Reviews
                </h2>
                {productReviews.size > 0 ? (
                  <div className="space-y-4">
                    {Array.from(productReviews.entries()).map(
                      ([reviewerPubkey, reviewData]) => (
                        <div
                          key={reviewerPubkey}
                          className="shadow-neo rounded-md border-2 border-black bg-white p-4"
                        >
                          <div className="mb-3 flex items-center gap-2">
                            <ProfileWithDropdown
                              pubkey={reviewerPubkey}
                              dropDownKeys={
                                reviewerPubkey === userPubkey
                                  ? ["shop_profile"]
                                  : [
                                      "shop",
                                      "inquiry",
                                      "copy_npub",
                                      "report_profile",
                                    ]
                              }
                            />
                          </div>
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap gap-2">
                              {reviewData.map(([_, value, category], index) => {
                                if (category === undefined) {
                                  return null;
                                } else if (category === "thumb") {
                                  return (
                                    <Chip
                                      key={index}
                                      className={joinClassNames(
                                        "shadow-neo border-2 border-black font-bold",
                                        value === "1"
                                          ? "bg-green-400"
                                          : "bg-red-400"
                                      )}
                                    >
                                      overall:{" "}
                                      {value === "1" ? (
                                        <HandThumbUpIcon
                                          aria-hidden={false}
                                          role="img"
                                          aria-label="thumbs up"
                                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                                        />
                                      ) : (
                                        <HandThumbDownIcon
                                          aria-hidden={false}
                                          role="img"
                                          aria-label="thumbs down"
                                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                                        />
                                      )}
                                    </Chip>
                                  );
                                } else {
                                  return (
                                    <Chip
                                      key={index}
                                      className={joinClassNames(
                                        "shadow-neo border-2 border-black font-bold",
                                        value === "1"
                                          ? "bg-green-400"
                                          : "bg-red-400"
                                      )}
                                    >
                                      {category}:{" "}
                                      {value === "1" ? (
                                        <HandThumbUpIcon
                                          aria-hidden={false}
                                          role="img"
                                          aria-label="thumbs up"
                                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                                        />
                                      ) : (
                                        <HandThumbDownIcon
                                          aria-hidden={false}
                                          role="img"
                                          aria-label="thumbs down"
                                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                                        />
                                      )}
                                    </Chip>
                                  );
                                }
                              })}
                            </div>
                            {reviewData.map(([category, value], index) => {
                              if (category === "comment" && value !== "") {
                                return (
                                  <p key={index} className="text-black italic">
                                    &ldquo;{value}&rdquo;
                                  </p>
                                );
                              }
                              return null;
                            })}
                          </div>
                          <SellerReviewReply
                            reviewEventId={reviewsContext.reviewEventIds.get(
                              `${productData.d}:${reviewerPubkey}`
                            )}
                            reviewerPubkey={reviewerPubkey}
                            merchantPubkey={productData.pubkey}
                          />
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <div className="shadow-neo rounded-md border-2 border-black bg-white p-10 text-center">
                    <p className="text-3xl font-bold text-black">
                      No reviews . . . yet!
                    </p>
                    <p className="mt-3 text-lg text-black">
                      Be the first to leave a review!
                    </p>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center">
            <ProductInvoiceCard
              productData={updatedProductData}
              setIsBeingPaid={setIsBeingPaid}
              setFiatOrderIsPlaced={setFiatOrderIsPlaced}
              setFiatOrderFailed={setFiatOrderFailed}
              setInvoiceIsPaid={setInvoiceIsPaid}
              setInvoiceGenerationFailed={setInvoiceGenerationFailed}
              setCashuPaymentSent={setCashuPaymentSent}
              setCashuPaymentFailed={setCashuPaymentFailed}
              selectedSize={selectedSize}
              selectedVolume={selectedVolume}
              selectedWeight={selectedWeight}
              selectedVariant={selectedVariant}
              variantLabel={productData.variantLabel}
              selectedBulkOption={
                selectedBulkOption ? parseInt(selectedBulkOption) : undefined
              }
              discountCode={
                appliedDiscount > 0 || appliedShippingDiscount.type !== "none"
                  ? discountCode
                  : undefined
              }
              discountPercentage={
                appliedDiscount > 0 ? appliedDiscount : undefined
              }
              shippingDiscountType={appliedShippingDiscount.type}
              shippingDiscountValue={appliedShippingDiscount.value}
              affiliateMeta={affiliateMeta}
              originalPrice={currentPrice}
              isSubscription={hasSubscription && isSubscriptionSelected}
              subscriptionFrequency={
                hasSubscription && isSubscriptionSelected
                  ? selectedFrequency
                  : undefined
              }
              subscriptionDiscount={
                hasSubscription && isSubscriptionSelected
                  ? productData.subscriptionDiscount
                  : undefined
              }
            />
          </div>
        )}
        <SignInModal isOpen={isOpen} onClose={onClose} />
        <FailureModal
          bodyText={failureText}
          isOpen={showFailureModal}
          onClose={() => setShowFailureModal(false)}
        />
        <SuccessModal
          bodyText="Listing URL copied to clipboard!"
          isOpen={showSuccessModal}
          onClose={() => setShowSuccessModal(false)}
        />
        <RawEventModal
          isOpen={showRawEventModal}
          onClose={() => setShowRawEventModal(false)}
          rawEvent={rawEvent}
        />
        <EventIdModal
          isOpen={showEventIdModal}
          onClose={() => setShowEventIdModal(false)}
          rawEvent={rawEvent}
        />
        <FreeShippingNotification
          isVisible={showFreeShippingNotification}
          onClose={() => setShowFreeShippingNotification(false)}
          shopData={shopMapContext.shopData}
          cart={cart}
        />
        {reportFlowUi}
      </div>
    </div>
  );
}
