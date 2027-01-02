import { formatDate } from "@/utils/format-date";
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  BanknotesIcon,
  BoltIcon,
  CheckIcon,
  ClipboardIcon,
  CreditCardIcon,
  WalletIcon,
} from "@heroicons/react/24/outline";
import {
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
  Fragment,
  type ReactNode,
} from "react";
import { trackEvent } from "@/utils/analytics";
import { joinClassNames } from "@/utils/class-names";
import {
  orderedPaymentMethodGroups,
  type StorefrontPaymentMethodGroup,
} from "@self-sown/domain";
import {
  CashuWalletContext,
  ChatsContext,
  ProfileMapContext,
  ShopMapContext,
} from "../utils/context/context";
import { copyToClipboard } from "@/utils/clipboard";
import { useForm } from "react-hook-form";
import {
  Button,
  Image,
  useDisclosure,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Select,
  SelectItem,
  Input,
  Spinner,
  Checkbox,
} from "@heroui/react";
import {
  Mint as CashuMint,
  Wallet as CashuWallet,
  getEncodedToken,
  Proof,
  Keyset as MintKeyset,
} from "@cashu/cashu-ts";
import { safeSwap } from "@/utils/cashu/swap-retry-service";
import { pickMintForPayment } from "@/utils/cashu/wallet-mint-sync";
import {
  buildEscrowLockOutputConfig,
  defaultEscrowExpiresAt,
  isEscrowAvailableForSeller,
  recordBuyerEscrow,
  registerEscrowCommitmentWithServer,
} from "@/utils/cashu/escrow-checkout";
import {
  describeEscrowBackupWarning,
  publishEscrowBackup,
} from "@/utils/cashu/escrow-backup";
import {
  buildEscrowCommitmentEventTemplate,
  ESCROW_DEFAULT_LOCK_SECONDS,
} from "@/utils/cashu/escrow-commitment";
import { safeMeltProofs } from "@/utils/cashu/melt-retry-service";
import { stashProofsLocally } from "@/utils/cashu/local-wallet-stash";
import { allocateSellerAmounts } from "@/utils/cashu/allocate-seller-amounts";
import {
  RecoverableProofTracker,
  SendTokensRecoverableError,
} from "@/utils/cashu/recoverable-proof-tracker";
import {
  recordPendingMintQuote,
  markMintQuotePaid,
  markMintQuoteClaimed,
  removePendingMintQuote,
} from "@/utils/cashu/pending-mint-operations";
import WalletRecoveryModal from "@/components/utility-components/wallet-recovery-modal";
import {
  PaymentCountdown,
  PaymentElapsed,
} from "@/components/utility-components/payment-countdown";
import {
  constructGiftWrappedEvent,
  constructMessageSeal,
  constructMessageGiftWrap,
  getSavedAddresses,
  sendGiftWrappedMessageEvent,
  generateKeys,
  getLocalStorageData,
  publishProofEvent,
  saveAddress,
} from "@/utils/nostr/nostr-helper-functions";
import { LightningAddress } from "@getalby/lightning-tools";
import {
  derivePaymentPreference,
  isDirectLightningCandidate,
  requestDirectLightningInvoice,
  DirectLightningInvoice,
} from "@/utils/lightning/direct-lnurl";
import QRCode from "qrcode";
import { v4 as uuidv4 } from "uuid";
import { nip19 } from "nostr-tools";
import { ProductData } from "@/utils/parsers/product-parser-functions";
import {
  computeMultiSellerCardEligible,
  buildMultiCardQueue,
  resolveMultiCardOrderId,
  computeSellerCardCharge,
  runMultiCardStepAdvance,
  multiCardAdvanceFailureMessage,
} from "@/utils/cart/multi-seller-card";
import { NostrWebLNProvider } from "@getalby/sdk";
import { createSellerActionAuthEventTemplate } from "@self-sown/nostr";
import { formatWithCommas } from "./utility-components/display-monetary-info";
import { BLUEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import SignInModal from "./sign-in/SignInModal";
import FailureModal from "@/components/utility-components/failure-modal";
import { PaymentOptionLabel } from "@/components/utility-components/apple-pay-mark";
import CountryDropdown from "./utility-components/dropdowns/country-dropdown";
import AddressPicker from "./utility-components/address-picker";
import {
  NostrContext,
  SignerContext,
} from "@/components/utility-components/nostr-context-provider";
import {
  ShippingFormData,
  ContactFormData,
  CombinedFormData,
  SavedAddress,
  ShopProfile,
} from "@/utils/types/types";
import { Controller } from "react-hook-form";
import StripeCardForm from "./utility-components/stripe-card-form";
import SquareCardForm from "./utility-components/square-card-form";
import {
  isSatsCurrency,
  applyStripeFloor,
  isAtStripeFloor,
  STRIPE_MINIMUM_CHARGE_USD,
  ZERO_DECIMAL_CURRENCIES,
  isExchangeRateError,
  ExchangeRateError,
  EXCHANGE_RATE_BUYER_MESSAGE,
  getSatoshiValueResilient,
  getFiatValueResilient,
} from "@/utils/stripe/currency";

// Identity-stable default for omitted object props. Inline `= {}` defaults
// mint a NEW object on every render, which churns the dependency arrays of
// effects/memos that list these props — the FX-total effect below sets state
// each run, so unstable deps turn it into an infinite render loop.
import type { ShippingCheckoutContext } from "@/utils/shipping/checkout-context";
import SmsOptIn, { EMPTY_SMS_OPT_IN } from "@/components/sms-opt-in";

const STABLE_EMPTY_OBJECT = Object.freeze({});

// Build the checkout-time shipping binding the payment-creation routes persist
// server-side (keyed by the verified payment id): one entry per seller with
// that seller's first product — the parcel profile the auto-label purchase
// ships against — and the destination the buyer just entered. The post-payment
// auto-purchase POST carries only the payment id + seller, so these contexts
// are the ONLY source of order/product/destination the server will trust.
// Returns undefined when the checkout has no usable shipping address (e.g.
// pickup) — nothing is persisted then and auto-purchase later skips.
function buildShippingCheckoutContexts(
  data: any,
  orderId: string,
  products: any[],
  sellerPubkeys: (string | undefined | null)[]
): ShippingCheckoutContext[] | undefined {
  if (
    !data?.shippingName ||
    !data?.shippingAddress ||
    !data?.shippingCity ||
    !data?.shippingState ||
    !data?.shippingPostalCode
  ) {
    return undefined;
  }
  const toAddress = {
    name: data.shippingName,
    street1: data.shippingAddress,
    street2: data.shippingUnitNo || undefined,
    city: data.shippingCity,
    state: data.shippingState,
    zip: data.shippingPostalCode,
    country: (data.shippingCountry || "US").trim() || "US",
  };
  const contexts: ShippingCheckoutContext[] = [];
  for (const pk of sellerPubkeys) {
    if (!pk) continue;
    const firstProduct = products.filter((p) => p.pubkey === pk)[0];
    if (!firstProduct?.id) continue;
    contexts.push({
      sellerPubkey: pk,
      orderId,
      productId: firstProduct.id,
      toAddress,
    });
  }
  return contexts.length > 0 ? contexts : undefined;
}

export default function CartInvoiceCard({
  products,
  quantities,
  shippingTypes,
  totalCostsInSats,
  satPrices = STABLE_EMPTY_OBJECT,
  subtotalCost,
  appliedDiscounts = STABLE_EMPTY_OBJECT,
  appliedShippingDiscounts = STABLE_EMPTY_OBJECT,
  discountCodes = STABLE_EMPTY_OBJECT,
  affiliateMetaBySeller = STABLE_EMPTY_OBJECT,
  shopProfiles,
  onBackToCart,
  setInvoiceIsPaid,
  setInvoiceGenerationFailed,
  setCashuPaymentSent,
  setCashuPaymentFailed,
  subscriptionSelections = STABLE_EMPTY_OBJECT,
}: {
  products: ProductData[];
  quantities: { [key: string]: number };
  shippingTypes: { [key: string]: string };
  totalCostsInSats: { [key: string]: number };
  // Per-PRODUCT (product.id) sat price of the items, reliable and set in
  // pages/cart. Used to weight the distribution of the actually-minted
  // proofs across products (fixes the pubkey-keyed last-write-wins /
  // pm-discount overcharge in totalCostsInSats). `null` marks a failed
  // currency conversion — Cashu checkout aborts before minting in that case.
  satPrices?: { [key: string]: number | null };
  subtotalCost: number;
  appliedDiscounts?: { [key: string]: number };
  // Per-seller shipping discount carried by the buyer's redeemed discount
  // code. Applied at every per-seller shipping accumulator below. 'free'
  // zeroes shipping, 'percent' multiplies, 'fixed' subtracts (treated as
  // the same unit as the accumulator — for sats accumulators this means
  // the value is in sats).
  appliedShippingDiscounts?: {
    [key: string]: {
      type: "none" | "free" | "percent" | "fixed";
      value: number;
    };
  };
  discountCodes?: { [key: string]: string };
  affiliateMetaBySeller?: {
    [pubkey: string]: {
      code: string;
      codeId: number;
      affiliateId: number;
      rebateType: "percent" | "fixed";
      rebateValue: number;
    };
  };
  shopProfiles?: Map<string, ShopProfile>;
  onBackToCart?: () => void;
  setInvoiceIsPaid?: (invoiceIsPaid: boolean) => void;
  setInvoiceGenerationFailed?: (invoiceGenerationFailed: boolean) => void;
  setCashuPaymentSent?: (cashuPaymentSent: boolean) => void;
  setCashuPaymentFailed?: (cashuPaymentFailed: boolean) => void;
  subscriptionSelections?: {
    [productId: string]: { enabled: boolean; frequency: string };
  };
}) {
  const { mints, tokens, history } = getLocalStorageData();
  const {
    pubkey: userPubkey,
    npub: userNPub,
    isLoggedIn,
    signer,
  } = useContext(SignerContext);

  // Check if there are tokens available for Cashu payment
  const hasTokensAvailable = tokens && tokens.length > 0;
  const chatsContext = useContext(ChatsContext);
  const profileContext = useContext(ProfileMapContext);

  const { nostr } = useContext(NostrContext);
  const shopContext = useContext(ShopMapContext);

  const recordAffiliateReferrals = async (
    orderId: string,
    paymentRail: "stripe" | "lightning" | "cashu"
  ) => {
    const entries = Object.entries(affiliateMetaBySeller || {});
    if (entries.length === 0) return;
    await Promise.all(
      entries.map(async ([sellerPubkey, aff]) => {
        try {
          const sellerProducts = products.filter(
            (p) => p.pubkey === sellerPubkey
          );
          if (sellerProducts.length === 0) return;
          const sellerCurrency = (
            sellerProducts[0]?.currency || "usd"
          ).toLowerCase();
          const isZero =
            isSatsCurrency(sellerCurrency) ||
            ZERO_DECIMAL_CURRENCIES.has(sellerCurrency);
          let grossSmallest = 0;
          for (const p of sellerProducts) {
            const price =
              p.bulkPrice !== undefined
                ? p.bulkPrice
                : p.weightPrice !== undefined
                  ? p.weightPrice
                  : p.volumePrice !== undefined
                    ? p.volumePrice
                    : p.price;
            const qty = quantities[p.id] || 1;
            const line = price * qty;
            grossSmallest += isZero ? Math.ceil(line) : Math.ceil(line * 100);
          }
          await fetch("/api/affiliates/record-referral", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orderId,
              sellerPubkey,
              code: aff.code,
              grossSmallest,
              currency: sellerCurrency,
              paymentRail,
            }),
          });
        } catch (e) {
          console.error("record-referral failed:", e);
        }
      })
    );
  };

  const clearPurchasedFromCart = () => {
    const sfPubkey =
      typeof window !== "undefined"
        ? sessionStorage.getItem("sf_seller_pubkey")
        : null;
    if (sfPubkey) {
      const fullCart = localStorage.getItem("cart");
      if (fullCart) {
        const allItems = JSON.parse(fullCart) as ProductData[];
        const purchasedIds = new Set(products.map((p) => p.id));
        const remaining = allItems.filter((item) => !purchasedIds.has(item.id));
        localStorage.setItem("cart", JSON.stringify(remaining));
      } else {
        localStorage.setItem("cart", JSON.stringify([]));
      }
    } else {
      localStorage.setItem("cart", JSON.stringify([]));
    }
  };

  const [showInvoiceCard, setShowInvoiceCard] = useState(false);

  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [saveDetails, setSaveDetails] = useState(false);
  const [saveAddressLabel, setSaveAddressLabel] = useState("");
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<
    string | null
  >(null);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [invoice, setInvoice] = useState("");
  const [copiedToClipboard, setCopiedToClipboard] = useState(false);
  // Wall-clock deadline (ms) the Lightning polling loop will give up at; null
  // when no poll is in flight. Drives the visible countdown above the "don't
  // refresh" message so the buyer can see we're still actively watching.
  const [pollDeadlineMs, setPollDeadlineMs] = useState<number | null>(null);
  // Wall-clock start (ms) of a direct Cashu swap+melt; null when no payment
  // is in flight. Drives the count-up timer in the processing overlay so the
  // buyer can see the swap/melt is still alive when the mint is slow.
  const [cashuStartedAtMs, setCashuStartedAtMs] = useState<number | null>(null);

  const [orderConfirmed, setOrderConfirmed] = useState(false);

  const isSingleSeller = useMemo(() => {
    if (products.length === 0) return false;
    const firstPubkey = products[0]!.pubkey;
    return products.every((p) => p.pubkey === firstPubkey);
  }, [products]);

  const hasActiveSubscription = useMemo(() => {
    return products.some((p) => subscriptionSelections[p.id]?.enabled);
  }, [products, subscriptionSelections]);

  // One nonce per checkout attempt (cart state): submit retries reuse it so
  // the server replays the SAME Stripe subscription; a changed cart is a new
  // attempt — fresh split record, fresh Stripe objects — so reordering after
  // a cancellation never inherits a dead attempt.
  const subscriptionAttemptNonceRef = useRef<string | null>(null);
  useEffect(() => {
    subscriptionAttemptNonceRef.current = null;
  }, [products, quantities, subscriptionSelections]);

  const uniqueSellerPubkeys = useMemo(() => {
    return [...new Set(products.map((p) => p.pubkey))];
  }, [products]);

  const singleSellerPubkey = useMemo(() => {
    if (!isSingleSeller || products.length === 0) return null;
    return products[0]!.pubkey;
  }, [isSingleSeller, products]);

  // Buyer opt-in for escrowed Cashu (single-seller carts only; rendered only
  // when the deployment flag is on AND that seller accepts escrow). Direct
  // Cashu stays the default.
  const [escrowOptIn, setEscrowOptIn] = useState(false);

  const [fiatPaymentOptions, setFiatPaymentOptions] = useState<{
    [key: string]: string;
  }>({});
  const [showFiatTypeOption, setShowFiatTypeOption] = useState(false);
  const [selectedFiatOption, setSelectedFiatOption] = useState("");
  const [showFiatPaymentInstructions, setShowFiatPaymentInstructions] =
    useState(false);
  const [fiatPaymentConfirmed, setFiatPaymentConfirmed] = useState(false);
  const [pendingPaymentData, setPendingPaymentData] = useState<any>(null);

  const [multiFiatOptions, setMultiFiatOptions] = useState<{
    [sellerPubkey: string]: { [method: string]: string };
  }>({});
  const [multiFiatSelections, setMultiFiatSelections] = useState<{
    [sellerPubkey: string]: string;
  }>({});
  const [multiFiatConfirmed, setMultiFiatConfirmed] = useState<{
    [sellerPubkey: string]: boolean;
  }>({});

  const [isStripeMerchant, setIsStripeMerchant] = useState(false);
  const [allSellersHaveStripe, setAllSellersHaveStripe] = useState(false);

  const sellersWithFiat = useMemo(() => {
    if (isSingleSeller) return [];
    return uniqueSellerPubkeys.filter((pk) => {
      const opts = multiFiatOptions[pk];
      return opts && Object.keys(opts).length > 0;
    });
  }, [isSingleSeller, uniqueSellerPubkeys, multiFiatOptions]);

  const allSellersHaveFiat =
    !isSingleSeller &&
    uniqueSellerPubkeys.length > 0 &&
    sellersWithFiat.length === uniqueSellerPubkeys.length;

  const isMultiFiatAvailable = allSellersHaveFiat;

  const getSellerDisplayName = (pubkey: string): string => {
    const profile = profileContext.profileData.get(pubkey);
    return profile?.content?.name || pubkey.substring(0, 8) + "...";
  };

  const getSellerCostBreakdown = (pubkey: string) => {
    const sellerProducts = products.filter((p) => p.pubkey === pubkey);
    let nativeTotal: number | null = null;
    let satsTotal = 0;
    if (!isSatsCart && nativeCostsPerProduct) {
      nativeTotal = sellerProducts.reduce(
        (sum, p) => sum + (nativeCostsPerProduct[p.id] || 0),
        0
      );
    }
    satsTotal =
      totalCostsInSats[pubkey] ||
      sellerProducts.reduce((sum, p) => sum + (totalCostsInSats[p.id] || 0), 0);
    return { nativeTotal, satsTotal, products: sellerProducts };
  };

  const allMultiFiatConfirmed = useMemo(() => {
    if (sellersWithFiat.length === 0) return false;
    return sellersWithFiat.every((pk) => multiFiatConfirmed[pk] === true);
  }, [sellersWithFiat, multiFiatConfirmed]);

  const allMultiFiatSelected = useMemo(() => {
    if (sellersWithFiat.length === 0) return false;
    return sellersWithFiat.every((pk) => {
      const sel = multiFiatSelections[pk];
      return sel !== undefined && sel.length > 0;
    });
  }, [sellersWithFiat, multiFiatSelections]);

  const hasSubscriptionStripeConflict = useMemo(() => {
    if (!hasActiveSubscription) return false;
    if (isSingleSeller && isStripeMerchant) return false;
    if (isSingleSeller && !isStripeMerchant) return true;
    if (!isSingleSeller && allSellersHaveStripe) return false;
    if (!isSingleSeller && !allSellersHaveStripe) return true;
    return false;
  }, [
    hasActiveSubscription,
    isSingleSeller,
    isStripeMerchant,
    allSellersHaveStripe,
  ]);
  const [_sellerStripeAccounts, setSellerStripeAccounts] = useState<
    Record<string, string>
  >({});
  const [sellerConnectedAccountId, setSellerConnectedAccountId] = useState<
    string | null
  >(null);
  const [multiMerchantTransferGroup, setMultiMerchantTransferGroup] = useState<
    string | null
  >(null);
  const [multiMerchantSellerSplits, setMultiMerchantSellerSplits] = useState<
    { pubkey: string; amountCents: number; accountId: string }[] | null
  >(null);
  const [stripeClientSecret, setStripeClientSecret] = useState<string | null>(
    null
  );
  const [_stripePaymentIntentId, setStripePaymentIntentId] = useState<
    string | null
  >(null);
  const [stripePaymentConfirmed, setStripePaymentConfirmed] = useState(false);
  // Analytics: remember which payment method this card instance started
  // checkout with, so the completion effect can attribute it exactly once.
  const orderAnalyticsRef = useRef<{ method: string | null; fired: boolean }>({
    method: null,
    fired: false,
  });

  useEffect(() => {
    if (!paymentConfirmed && !stripePaymentConfirmed) return;
    const analytics = orderAnalyticsRef.current;
    if (!analytics.method || analytics.fired) return;
    analytics.fired = true;
    trackEvent("order_completed", {
      method: analytics.method,
      surface: "cart",
    });
  }, [paymentConfirmed, stripePaymentConfirmed]);
  const STRIPE_TIMEOUT_SECONDS = 600;
  const [_stripeTimeoutSeconds, setStripeTimeoutSeconds] = useState<number>(
    STRIPE_TIMEOUT_SECONDS
  );
  const [hasTimedOut, setHasTimedOut] = useState(false);
  const [stripeConnectedAccountForForm, setStripeConnectedAccountForForm] =
    useState<string | null>(null);
  const [pendingStripeData, setPendingStripeData] = useState<any>(null);
  const [stripeSubscriptionId, setStripeSubscriptionId] = useState<
    string | null
  >(null);
  const [usdEstimate, setUsdEstimate] = useState<number | null>(null);

  // Square (alternative per-seller card processor; a seller has EITHER Stripe OR
  // Square, never both). `squareCheckout` holds the active embedded-form payload;
  // unlike Stripe there is no pre-created intent (the form tokenizes + charges).
  // Single-seller Square uses `squareSellerStatus`/`squareCardEligible`;
  // multi-seller carts that include Square sellers charge each seller
  // sequentially on their own account (see `sellerCardProcessors` +
  // `multiCardQueue` below).
  const [isSquareMerchant, setIsSquareMerchant] = useState(false);
  const [squareSellerStatus, setSquareSellerStatus] = useState<{
    applicationId: string;
    locationId: string;
    environment: "sandbox" | "production";
    currency: string;
    countryCode?: string;
  } | null>(null);
  const [squareCheckout, setSquareCheckout] = useState<{
    sellerPubkey: string;
    amount: number;
    currency: string;
    productTitle: string;
    applicationId: string;
    locationId: string;
    environment: "sandbox" | "production";
    countryCode?: string;
    metadata: Record<string, unknown>;
    shippingContext?: ShippingCheckoutContext;
  } | null>(null);

  // Per-seller card processor for MULTI-seller carts. Each seller uses EITHER
  // Stripe OR Square (server-enforced XOR). Built by the seller-status detection
  // effect; drives `multiSellerCardEligible` + the sequential per-seller charge
  // queue. `stripeAccountId` is the connected account (or "platform"); `square`
  // carries that seller's Web Payments SDK config.
  const [sellerCardProcessors, setSellerCardProcessors] = useState<
    Record<
      string,
      {
        processor: "stripe" | "square";
        stripeAccountId?: string;
        square?: {
          applicationId: string;
          locationId: string;
          environment: "sandbox" | "production";
          currency: string;
          countryCode?: string;
        };
      }
    >
  >({});

  // Sequential per-seller card checkout for multi-seller carts that include a
  // Square seller. Square Web Payments tokens are single-use and bound to one
  // location, and each seller is charged on their OWN account (no combined
  // charge), so the buyer enters card details once per seller in order.
  // `multiCardQueue` is the ordered list of remaining steps; `multiCardIndex`
  // is the active step; `multiCardResultsRef` accumulates each seller's verified
  // payment (and survives a mid-sequence cancel so a resubmit never re-charges
  // an already-paid seller). `multiCardOrderIdRef` is the single order id shared
  // across every seller's DMs/emails/buyer-receipts.
  const [multiCardQueue, setMultiCardQueue] = useState<
    { pubkey: string; processor: "stripe" | "square" }[] | null
  >(null);
  const [multiCardIndex, setMultiCardIndex] = useState(0);
  const multiCardResultsRef = useRef<
    Record<string, { processor: "stripe" | "square"; paymentId: string }>
  >({});
  const multiCardOrderIdRef = useRef<string>("");

  const pendingOrderEmailRef = useRef<Array<{
    orderId: string;
    productTitle: string;
    amount: string;
    currency: string;
    paymentMethod: string;
    sellerPubkey: string;
    buyerName?: string;
    shippingAddress?: string;
    buyerContact?: string;
    pickupLocation?: string;
    selectedSize?: string;
    selectedVolume?: string;
    selectedWeight?: string;
    selectedVariant?: string;
    variantLabel?: string;
    selectedBulkOption?: string;
    donationAmount?: number;
    donationPercentage?: number;
    salesTax?: number;
    paymentIntentId?: string;
  }> | null>(null);

  const [buyerEmail, setBuyerEmail] = useState("");
  const [smsOptIn, setSmsOptIn] = useState(EMPTY_SMS_OPT_IN);
  const [buyerEmailAutoFilled, setBuyerEmailAutoFilled] = useState(false);
  const [emailError, setEmailError] = useState("");

  // Stripe sales tax — calculated against shipping address once it's filled.
  // `salesTaxNative` is in the cart's display currency (e.g. USD); the
  // smallest-unit value sent to Stripe is in `salesTaxSmallest`.
  const [salesTaxSmallest, setSalesTaxSmallest] = useState<number>(0);
  const [salesTaxNative, setSalesTaxNative] = useState<number>(0);
  const [salesTaxCurrency, setSalesTaxCurrency] = useState<string>("");
  const [taxCalculationId, setTaxCalculationId] = useState<string | null>(null);
  const [isCalculatingTax, setIsCalculatingTax] = useState(false);

  // Live USPS shipping rates fetched from Shippo, keyed by seller pubkey.
  // When present, overrides the seller's static shipping cost in cart math.
  interface LiveShippingEntry {
    amountUsd: number;
    shipmentId: string;
    rateId: string;
    service: string;
    carrier: string;
  }
  const [liveShippingBySeller, setLiveShippingBySeller] = useState<
    Map<string, LiveShippingEntry>
  >(new Map());
  const [isFetchingLiveRates, setIsFetchingLiveRates] = useState(false);

  // Shippo address verification result for the buyer's shipping address.
  type AddressVerificationStatus =
    | "idle"
    | "checking"
    | "verified"
    | "issues"
    | "error";
  interface AddressVerificationState {
    status: AddressVerificationStatus;
    suggestion?: {
      street1: string;
      street2?: string;
      city: string;
      state: string;
      zip: string;
      country: string;
    };
    messages: string[];
  }
  const [addressVerification, setAddressVerification] =
    useState<AddressVerificationState>({ status: "idle", messages: [] });

  const triggerOrderEmail = async (params: {
    orderId: string;
    productTitle: string;
    amount: string;
    currency: string;
    paymentMethod: string;
    sellerPubkey: string;
    buyerName?: string;
    shippingAddress?: string;
    buyerContact?: string;
    pickupLocation?: string;
    selectedSize?: string;
    selectedVolume?: string;
    selectedWeight?: string;
    selectedVariant?: string;
    variantLabel?: string;
    selectedBulkOption?: string;
    includeBuyerEmail?: boolean;
    subscriptionFrequency?: string;
    productId?: string;
    quantity?: number;
    donationAmount?: number;
    donationPercentage?: number;
    salesTax?: number;
    paymentIntentId?: string;
  }) => {
    try {
      const shouldIncludeBuyer = params.includeBuyerEmail !== false;
      const res = await fetch("/api/email/send-order-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          buyerEmail: shouldIncludeBuyer ? buyerEmail || undefined : undefined,
          buyerEmailForSeller: buyerEmail || undefined,
          buyerPubkey: shouldIncludeBuyer ? userPubkey || undefined : undefined,
          sellerPubkey: params.sellerPubkey,
          orderId: params.orderId,
          productTitle: params.productTitle,
          amount: params.amount,
          currency: params.currency,
          paymentMethod: params.paymentMethod,
          buyerName: params.buyerName,
          shippingAddress: params.shippingAddress,
          buyerContact: params.buyerContact,
          pickupLocation: params.pickupLocation,
          selectedSize: params.selectedSize,
          selectedVolume: params.selectedVolume,
          selectedWeight: params.selectedWeight,
          selectedVariant: params.selectedVariant,
          variantLabel: params.variantLabel,
          selectedBulkOption: params.selectedBulkOption,
          subscriptionFrequency: params.subscriptionFrequency,
          productId: params.productId,
          quantity: params.quantity,
          donationAmount: params.donationAmount,
          donationPercentage: params.donationPercentage,
          salesTax: params.salesTax,
          paymentIntentId: params.paymentIntentId,
          smsPhone: smsOptIn.consent ? smsOptIn.phone : undefined,
          smsConsent: smsOptIn.consent,
          smsSource:
            typeof window !== "undefined" ? window.location.pathname : "/cart",
        }),
      });
      if (!res.ok) {
        console.error("Order email API returned non-OK", {
          status: res.status,
          orderId: params.orderId,
          sellerPubkey: params.sellerPubkey,
        });
      } else {
        try {
          const data = await res.json();
          if (
            data?.buyerEmailSent === false ||
            data?.sellerEmailSent === false
          ) {
            console.error("Order email partial failure", {
              orderId: params.orderId,
              sellerPubkey: params.sellerPubkey,
              buyerEmailSent: data?.buyerEmailSent,
              sellerEmailSent: data?.sellerEmailSent,
            });
          }
        } catch {}
      }
    } catch (e) {
      console.error("Failed to send order email:", e);
    }
  };

  // Dispatch all queued order-confirmation emails (and supporting side-effects
  // like inventory deduction + order summary) immediately. Called inline from
  // every payment handler the moment payment confirms so the request is in
  // flight before any re-render or tab navigation. `keepalive: true` on the
  // fetch lets the POST survive even if the page closes mid-flight. The
  // useEffect below remains as a safety net; it short-circuits once
  // `pendingOrderEmailRef.current` is nulled here.
  //
  // `skipEmails` is set by the multi-seller card finalize: there each paid
  // seller (and the buyer's per-purchase copy) was already emailed inline via
  // `sendOrderEmailForPaidSeller` the moment that seller's charge settled, so
  // re-sending here would double-email. Inventory deduction + the order summary
  // still run.
  const flushPendingOrderEmails = (opts?: { skipEmails?: boolean }) => {
    if (
      !pendingOrderEmailRef.current ||
      pendingOrderEmailRef.current.length === 0
    ) {
      return;
    }
    const emailEntries = pendingOrderEmailRef.current;
    pendingOrderEmailRef.current = null;

    if (!opts?.skipEmails) {
      emailEntries.forEach((entry, index) => {
        triggerOrderEmail({
          ...entry,
          includeBuyerEmail: index === 0,
        });
      });
    }

    // Best-effort buyer-side stock deduction. Authoritative deduction also runs
    // server-side at order completion; deductStock is idempotent per orderId, so
    // this can't double-deduct. Retry once and log on failure instead of silently
    // swallowing, so a network blip / 500 doesn't quietly leave stock uncorrected.
    const deductInventory = async (
      productId: string,
      amount: number,
      orderId: string,
      variantKey: string
    ) => {
      const body = JSON.stringify({
        action: "deduct",
        productId,
        amount,
        orderId,
        variantKey,
      });
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const resp = await fetch("/api/inventory", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body,
          });
          // 200 = deducted (or idempotent no-op); 409 = insufficient stock, a real
          // server state that a retry won't change. Either way we're done.
          if (resp.ok || resp.status === 409) return;
        } catch {
          // Network error — fall through to retry once.
        }
      }
      console.error(
        `Inventory deduction request failed for product ${productId} (order ${orderId}); server-side deduction should reconcile.`
      );
    };

    // One orderId for the whole flush so idempotency groups the cart correctly.
    // Fall back to a fresh uuid (never a shared constant, which would make the
    // first fallback deduct permanently no-op every later one for that product).
    const deductOrderId = emailEntries[0]?.orderId || uuidv4();
    products.forEach((p: any) => {
      const qty = quantities[p.id] || 1;
      const bulkMultiplier = p.selectedBulkOption
        ? Number(p.selectedBulkOption)
        : 1;
      const effectiveQty = qty * (isNaN(bulkMultiplier) ? 1 : bulkMultiplier);
      const variantKey = p.selectedSize ? `size:${p.selectedSize}` : "_default";
      void deductInventory(p.id, effectiveQty, deductOrderId, variantKey);
    });

    try {
      const firstEntry = emailEntries[0]!;
      const allProductTitles = emailEntries
        .map((e) => e.productTitle)
        .join("; ");
      const cartItems = products.map((p: any) => ({
        title: p.title || p.productName,
        image: p.images?.[0] || "",
        amount:
          !isSatsCart && nativeCostsPerProduct
            ? String(nativeCostsPerProduct[p.id] || 0)
            : String(totalCostsInSats[p.id] || 0),
        currency: !isSatsCart && cartCurrency ? cartCurrency : "sats",
        quantity: quantities[p.id] || 1,
        shipping: selectedPickupLocations[p.id]
          ? "Pickup"
          : shippingTypes[p.id] &&
              shippingTypes[p.id] !== "N/A" &&
              shippingTypes[p.id] !== "Pickup"
            ? "Shipping"
            : undefined,
        pickupLocation: selectedPickupLocations[p.id] || undefined,
        selectedSize: p.selectedSize || undefined,
        selectedVolume: p.selectedVolume || undefined,
        selectedWeight: p.selectedWeight || undefined,
        selectedVariant: p.selectedVariant || undefined,
        variantLabel: p.variantLabel || undefined,
        selectedBulkOption: p.selectedBulkOption
          ? String(p.selectedBulkOption)
          : undefined,
      }));
      const anyFreeShipping = Object.values(sellerFreeShippingStatus).some(
        (s) => s.qualifies
      );
      let originalShipping = 0;
      if (anyFreeShipping) {
        const sellersSeen = new Set<string>();
        products.forEach((p) => {
          if (sellersSeen.has(p.pubkey)) return;
          sellersSeen.add(p.pubkey);
          if (sellerFreeShippingStatus[p.pubkey]?.qualifies) {
            const { highestShippingCost } = getConsolidatedShippingForSeller(
              p.pubkey
            );
            originalShipping += highestShippingCost;
          }
        });
      }
      sessionStorage.setItem(
        "orderSummary",
        JSON.stringify({
          productTitle: allProductTitles,
          productImage: products[0]?.images?.[0] || "",
          amount:
            !isSatsCart && nativeTotalCost !== null
              ? String(nativeTotalCost)
              : String(totalCost),
          subtotal:
            !isSatsCart && nativeTotalCost !== null
              ? String(nativeTotalCost)
              : String(subtotalCost),
          currency: firstEntry.currency,
          paymentMethod: firstEntry.paymentMethod,
          orderId: firstEntry.orderId,
          buyerEmail: buyerEmail || undefined,
          shippingAddress: firstEntry.shippingAddress,
          sellerPubkey: firstEntry.sellerPubkey,
          isCart: true,
          cartItems,
          freeShippingApplied: anyFreeShipping,
          originalShippingCost: anyFreeShipping
            ? String(originalShipping)
            : undefined,
        })
      );
    } catch {}
  };

  // Multi-seller card sequential path: send ONE paid seller's order-confirmation
  // email (and the buyer's per-purchase copy) inline, the moment that seller's
  // charge settles — so an abandoned later step can never drop the email for a
  // seller who was actually paid. Each such purchase is a SEPARATE payment, so
  // the buyer gets one email per purchase (includeBuyerEmail: true); the
  // finalize flush then skips emails (see flushPendingOrderEmails `skipEmails`).
  const sendOrderEmailForPaidSeller = (
    sellerPubkey: string,
    paymentIntentId?: string
  ) => {
    const entry = pendingOrderEmailRef.current?.find(
      (e) => e.sellerPubkey === sellerPubkey
    );
    if (!entry) return;
    triggerOrderEmail({
      ...entry,
      includeBuyerEmail: true,
      ...(paymentIntentId ? { paymentIntentId } : {}),
    });
  };

  useEffect(() => {
    if (
      (paymentConfirmed || stripePaymentConfirmed) &&
      pendingOrderEmailRef.current &&
      pendingOrderEmailRef.current.length > 0
    ) {
      // Safety-net flush in case a payment handler somehow didn't call
      // flushPendingOrderEmails inline before confirming. Normal happy path:
      // the ref is already nulled by the inline call and this is a no-op.
      flushPendingOrderEmails();
    }
  }, [paymentConfirmed, stripePaymentConfirmed]);

  useEffect(() => {
    if (isLoggedIn && userPubkey && signer?.sign && !buyerEmailAutoFilled) {
      const loadBuyerEmail = async () => {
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
              role: "buyer",
              signedEvent,
            }),
          });
          const data = await res.json();
          if (res.ok && data.email) {
            setBuyerEmail(data.email);
            setBuyerEmailAutoFilled(true);
          }
        } catch {}
      };

      loadBuyerEmail();
    }
  }, [buyerEmailAutoFilled, isLoggedIn, signer, userPubkey]);

  const cartReportedRef = useRef(false);

  const reportCartActivity = async (email: string) => {
    if (!email || cartReportedRef.current) return;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) return;

    cartReportedRef.current = true;

    const productsBySeller: { [pubkey: string]: typeof products } = {};
    for (const p of products) {
      if (!productsBySeller[p.pubkey]) {
        productsBySeller[p.pubkey] = [];
      }
      productsBySeller[p.pubkey]!.push(p);
    }

    for (const [sellerPubkey, sellerProducts] of Object.entries(
      productsBySeller
    )) {
      try {
        await fetch("/api/email/flows/report-cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            seller_pubkey: sellerPubkey,
            buyer_email: email,
            buyer_pubkey: userPubkey || undefined,
            cart_items: sellerProducts.map((p) => ({
              title: p.title,
              id: p.id,
              price: p.price,
              currency: p.currency,
              quantity: quantities[p.id] || 1,
            })),
          }),
        });
      } catch {}
    }
  };

  useEffect(() => {
    if (buyerEmail && buyerEmailAutoFilled && products.length > 0) {
      reportCartActivity(buyerEmail);
    }
  }, [buyerEmailAutoFilled, buyerEmail, products.length]);

  const walletContext = useContext(CashuWalletContext);

  const { isOpen, onOpen, onClose } = useDisclosure();

  const [formType, setFormType] = useState<
    "shipping" | "contact" | "combined" | null
  >(null);
  const [showOrderTypeSelection, setShowOrderTypeSelection] = useState(true);

  const sendInquiryDM = async (
    sellerPubkey: string,
    productTitle: string
  ): Promise<boolean> => {
    if (!signer || !nostr) return false;

    const actualUserPubkey = await signer.getPubKey?.();
    if (!actualUserPubkey) return false;

    const inquiryMessage = `I just placed an order for your ${productTitle} listing on Self-sown! Please check your Self-sown order dashboard for any relevant information.`;

    // 1) Seller-critical delivery FIRST, fully isolated. This is the copy the
    //    seller actually needs; if it fails we must NOT report the inquiry as
    //    sent, and a buyer-side failure below must never block it.
    let sellerDelivered = false;
    try {
      const { nsec: nsecForSellerReceiver, npub: npubForSellerReceiver } =
        await generateKeys();
      const decodedRandomPubkeyForSellerReceiver = nip19.decode(
        npubForSellerReceiver
      );
      const decodedRandomPrivkeyForSellerReceiver = nip19.decode(
        nsecForSellerReceiver
      );

      const giftWrappedMessageEventForSeller = await constructGiftWrappedEvent(
        actualUserPubkey,
        sellerPubkey,
        inquiryMessage,
        "listing-inquiry"
      );
      const sealedEventForSeller = await constructMessageSeal(
        signer,
        giftWrappedMessageEventForSeller,
        actualUserPubkey,
        sellerPubkey
      );
      const giftWrappedEventForSeller = await constructMessageGiftWrap(
        sealedEventForSeller,
        decodedRandomPubkeyForSellerReceiver.data as string,
        decodedRandomPrivkeyForSellerReceiver.data as Uint8Array,
        sellerPubkey
      );
      await sendGiftWrappedMessageEvent(
        nostr,
        giftWrappedEventForSeller,
        signer
      );
      sellerDelivered = true;
    } catch (error) {
      console.error("Failed to deliver inquiry DM to seller:", error);
      return false;
    }

    // 2) Buyer's own copy + local UI feedback, isolated. A failure here is
    //    non-critical (the seller already has the message) and must not undo
    //    the confirmed seller delivery above.
    try {
      const { nsec: nsecForBuyerReceiver, npub: npubForBuyerReceiver } =
        await generateKeys();
      const decodedRandomPubkeyForBuyerReceiver =
        nip19.decode(npubForBuyerReceiver);
      const decodedRandomPrivkeyForBuyerReceiver =
        nip19.decode(nsecForBuyerReceiver);

      const giftWrappedMessageEventForBuyer = await constructGiftWrappedEvent(
        actualUserPubkey,
        actualUserPubkey,
        inquiryMessage,
        "listing-inquiry"
      );
      const sealedEventForBuyer = await constructMessageSeal(
        signer,
        giftWrappedMessageEventForBuyer,
        actualUserPubkey,
        actualUserPubkey
      );
      const giftWrappedEventForBuyer = await constructMessageGiftWrap(
        sealedEventForBuyer,
        decodedRandomPubkeyForBuyerReceiver.data as string,
        decodedRandomPrivkeyForBuyerReceiver.data as Uint8Array,
        actualUserPubkey
      );
      await sendGiftWrappedMessageEvent(
        nostr,
        giftWrappedEventForBuyer,
        signer
      );

      // Add to local context for immediate UI feedback
      chatsContext.addNewlyCreatedMessageEvent(
        {
          ...giftWrappedMessageEventForBuyer,
          sig: "",
          read: false,
        },
        true
      );
    } catch (error) {
      console.error("Failed to store buyer copy of inquiry DM:", error);
    }

    return sellerDelivered;
  };

  const [showFailureModal, setShowFailureModal] = useState(false);
  const [walletRecovery, setWalletRecovery] = useState<{
    isOpen: boolean;
    amountSats: number;
    mintUrl?: string;
    pendingRecovery?: boolean;
  }>({ isOpen: false, amountSats: 0 });

  // NWC State
  const [nwcInfo, setNwcInfo] = useState<any | null>(null);
  const [isNwcLoading, setIsNwcLoading] = useState(false);
  const [failureText, setFailureText] = useState("");
  // Non-fatal: payment locked fine, but the kind-7375 recovery backup of the
  // escrowed proofs didn't publish (e.g. a remote signer without NIP-44).
  const [escrowBackupWarning, setEscrowBackupWarning] = useState<string | null>(
    null
  );

  const [isFormValid, setIsFormValid] = useState(false);
  const [shippingPickupPreference, setShippingPickupPreference] = useState<
    "shipping" | "contact"
  >("shipping");
  const [showFreePickupSelection, setShowFreePickupSelection] = useState(false);
  const [selectedPickupLocations, setSelectedPickupLocations] = useState<{
    [productId: string]: string;
  }>({});

  const [totalCost, setTotalCost] = useState<number>(subtotalCost);

  const cartCurrency = useMemo(() => {
    if (products.length === 0) return null;
    const currencyCounts: { [key: string]: number } = {};
    products.forEach((p) => {
      const c = p.currency.toUpperCase();
      currencyCounts[c] = (currencyCounts[c] || 0) + 1;
    });
    let best: string | null = null;
    let maxCount = 0;
    for (const [cur, count] of Object.entries(currencyCounts)) {
      if (
        count > maxCount ||
        (count === maxCount &&
          best &&
          (cur === "USD"
            ? true
            : best === "USD"
              ? false
              : cur === "SATS" || cur === "SAT"
                ? true
                : cur < best))
      ) {
        maxCount = count;
        best = cur;
      }
    }
    return best
      ? (products.find((p) => p.currency.toUpperCase() === best)?.currency ??
          best)
      : null;
  }, [products]);

  const {
    handleSubmit: handleFormSubmit,
    control: formControl,
    watch,
    setValue: formSetValue,
  } = useForm();

  // Watch form values to validate completion
  const watchedValues = watch();

  const uniqueShippingTypes = useMemo(() => {
    return Array.from(new Set(Object.values(shippingTypes)));
  }, [shippingTypes]);

  const hasShippingPickupProducts = useMemo(() => {
    return (
      Object.values(shippingTypes).includes("Free/Pickup") ||
      Object.values(shippingTypes).includes("Added Cost/Pickup")
    );
  }, [shippingTypes]);

  const hasMixedShippingWithPickup = useMemo(() => {
    return uniqueShippingTypes.length > 1 && hasShippingPickupProducts;
  }, [uniqueShippingTypes, hasShippingPickupProducts]);

  // Returns true if a redemption POST should be sent for this seller's
  // discount code on the current order. Rule (per spec): a SHIPPING-ONLY
  // code (product percent == 0) must only consume a use when the buyer
  // actually paid for shipping for that seller — pickup orders extract no
  // value from the code, so it stays available for later. Codes that carry
  // a product percent (with or without a shipping discount) always consume
  // because the product discount was applied regardless of fulfillment.
  const shouldRedeemCodeForSeller = (pubkey: string): boolean => {
    const pct = appliedDiscounts[pubkey] || 0;
    if (pct > 0) return true;
    const shipType = appliedShippingDiscounts[pubkey]?.type || "none";
    if (shipType === "none") return true;
    // Shipping-only code → only consume if shipping was actually charged
    // for at least one of this seller's products. The cart's formType is
    // "shipping" | "contact" | "combined" | null. "contact" is the
    // pickup-only flow (no shipping), "shipping" always charges shipping,
    // and "combined" carries a per-product decision recorded in
    // shippingTypes.
    if (!formType || formType === "contact") return false;
    if (formType === "shipping") return true;
    if (formType === "combined") {
      return products.some(
        (p) =>
          p.pubkey === pubkey &&
          (shippingTypes[p.id] === "Added Cost" ||
            shippingTypes[p.id] === "Free")
      );
    }
    return true;
  };

  // Apply the per-seller shipping discount to a shipping `amount`. The
  // `amount` may be sats or native currency — the helper treats the value
  // in the same unit. Returns a non-negative number; callers are
  // responsible for any final `Math.ceil` rounding.
  const applyShippingDiscount = (amount: number, pubkey: string): number => {
    const d = appliedShippingDiscounts[pubkey];
    if (!d || d.type === "none") return amount;
    if (d.type === "free") return 0;
    if (d.type === "percent") {
      const pct = Math.max(0, Math.min(100, d.value));
      return Math.max(0, amount * (1 - pct / 100));
    }
    if (d.type === "fixed") {
      return Math.max(0, amount - Math.max(0, d.value));
    }
    return amount;
  };

  // Build the per-seller shipping rows the cost breakdown renders. Used by
  // both the pre-payment summary and the in-payment summary, so the two
  // views stay in sync. Each row carries the price the buyer is actually
  // charged (`cost`), the pre-discount price for strike-through display
  // (`originalCost`), and a label that names the discount (`discountBadge`,
  // null when shipping is not discounted). Three discount paths can mark a
  // row as discounted: (1) freeShippingThreshold met → "Free", (2) a
  // redeemed code with type === 'free' → "Free", (3) a redeemed code with
  // percent/fixed → "X% off" or "$X off". The numeric `cost` value is
  // derived from `applyShippingDiscount`, which is the same helper the
  // shippingTotal accumulator uses to compute `totalCost`, so the
  // displayed shipping number always matches what Bitcoin / Lightning /
  // Cashu / Stripe / fiat invoices ultimately charge.
  type ShippingLine = {
    pubkey: string;
    name: string;
    cost: number;
    originalCost: number;
    currency: string;
    discountBadge: string | null;
  };
  const buildShippingLines = (sellersSeen: Set<string>): ShippingLine[] => {
    const lines: ShippingLine[] = [];
    products.forEach((product) => {
      if (sellersSeen.has(product.pubkey)) return;
      sellersSeen.add(product.pubkey);
      const freeStatus = sellerFreeShippingStatus[product.pubkey];
      const shipDisc = appliedShippingDiscounts?.[product.pubkey];
      const shipType = shipDisc?.type || "none";
      const shipVal = shipDisc?.value || 0;
      if (freeStatus?.qualifies) {
        const { highestShippingCost, highestShippingProduct } =
          getConsolidatedShippingForSeller(product.pubkey);
        // Shipping prices are denominated in the shipping-tag currency
        // (which may differ from the product currency, e.g. USD shipping
        // on a sats-priced product). Match that label here so the row's
        // formatted amount agrees with what charge accumulators use.
        lines.push({
          pubkey: product.pubkey,
          name: freeStatus.sellerName,
          cost: 0,
          originalCost: highestShippingCost,
          currency:
            highestShippingProduct?.shippingCurrency ||
            highestShippingProduct?.currency ||
            product.currency,
          discountBadge: "Free",
        });
        return;
      }
      const sellerProducts = products.filter(
        (p) => p.pubkey === product.pubkey
      );
      const buildBadge = (curr: string): string | null => {
        if (shipType === "free") return "Free";
        if (shipType === "percent") {
          const pct = Math.max(0, Math.min(100, shipVal));
          return pct > 0 ? `${pct}% off` : null;
        }
        if (shipType === "fixed" && shipVal > 0) {
          return `${formatWithCommas(shipVal, curr)} off`;
        }
        return null;
      };
      if (sellerProducts.length > 1) {
        const { highestShippingCost, highestShippingProduct } =
          getConsolidatedShippingForSeller(product.pubkey);
        if (highestShippingCost > 0) {
          const discounted = applyShippingDiscount(
            highestShippingCost,
            product.pubkey
          );
          const curr =
            highestShippingProduct?.shippingCurrency ||
            highestShippingProduct?.currency ||
            product.currency;
          lines.push({
            pubkey: product.pubkey,
            name:
              shopProfiles?.get(product.pubkey)?.content?.name ||
              product.pubkey.substring(0, 8),
            cost: discounted,
            originalCost: highestShippingCost,
            currency: curr,
            discountBadge: buildBadge(curr),
          });
        }
      } else {
        const eff = getEffectiveSingleProductShipping(product);
        if (eff.cost > 0) {
          const discounted = applyShippingDiscount(eff.cost, product.pubkey);
          lines.push({
            pubkey: product.pubkey,
            name:
              shopProfiles?.get(product.pubkey)?.content?.name ||
              product.pubkey.substring(0, 8),
            cost: discounted,
            originalCost: eff.cost,
            currency: eff.currency,
            discountBadge: buildBadge(eff.currency),
          });
        }
      }
    });
    return lines;
  };

  const sellerFreeShippingStatus = useMemo(() => {
    const statusMap: {
      [pubkey: string]: {
        qualifies: boolean;
        threshold: number;
        currency: string;
        sellerSubtotal: number;
        sellerName: string;
      };
    } = {};
    const productsBySeller: { [pubkey: string]: ProductData[] } = {};
    products.forEach((p) => {
      if (!productsBySeller[p.pubkey]) productsBySeller[p.pubkey] = [];
      productsBySeller[p.pubkey]!.push(p);
    });

    Object.entries(productsBySeller).forEach(([pubkey, sellerProducts]) => {
      const profile = shopProfiles?.get(pubkey);
      if (
        !profile?.content?.freeShippingThreshold ||
        profile.content.freeShippingThreshold <= 0
      )
        return;
      let sellerSubtotal = 0;
      sellerProducts.forEach((product) => {
        const discount = appliedDiscounts[pubkey] || 0;
        const basePrice =
          product.bulkPrice !== undefined
            ? product.bulkPrice
            : product.weightPrice !== undefined
              ? product.weightPrice
              : product.volumePrice !== undefined
                ? product.volumePrice
                : product.price;
        const qty = quantities[product.id] || 1;
        const rawDiscountedPrice =
          discount > 0 ? basePrice * (1 - discount / 100) : basePrice;
        const discountedPrice = isSatsCurrency(product.currency)
          ? Math.ceil(rawDiscountedPrice)
          : Math.ceil(rawDiscountedPrice * 100) / 100;
        sellerSubtotal += discountedPrice * qty;
      });
      statusMap[pubkey] = {
        qualifies: sellerSubtotal >= profile.content.freeShippingThreshold,
        threshold: profile.content.freeShippingThreshold,
        currency: profile.content.freeShippingCurrency || "USD",
        sellerSubtotal,
        sellerName: profile.content.name || pubkey.substring(0, 8),
      };
    });
    return statusMap;
  }, [products, quantities, appliedDiscounts, shopProfiles]);

  const getConsolidatedShippingForSeller = (
    sellerPubkey: string
  ): {
    highestShippingProduct: ProductData | null;
    highestShippingCost: number;
  } => {
    const sellerProducts = products.filter((p) => p.pubkey === sellerPubkey);
    // Live USPS rate overrides static shipping when present. We synthesize
    // a product carrying the live USD cost so downstream code (currency
    // FX, label display) uses the live amount in USD.
    const live = liveShippingBySeller.get(sellerPubkey);
    if (live && sellerProducts.length > 0) {
      const base = sellerProducts[0]!;
      return {
        highestShippingProduct: {
          ...base,
          shippingCost: live.amountUsd,
          shippingCurrency: "USD",
        },
        highestShippingCost: live.amountUsd,
      };
    }
    let highestShippingCost = 0;
    let highestShippingProduct: ProductData | null = null;
    sellerProducts.forEach((product) => {
      const cost = product.shippingCost || 0;
      if (cost > highestShippingCost) {
        highestShippingCost = cost;
        highestShippingProduct = product;
      }
    });
    return { highestShippingProduct, highestShippingCost };
  };

  // Returns the effective shipping cost + currency for a single-product
  // seller, preferring live USPS rate over the static (qty-multiplied)
  // value. Used to keep all single-product code paths consistent.
  const getEffectiveSingleProductShipping = (
    product: ProductData
  ): {
    cost: number;
    currency: string;
    syntheticProduct: ProductData;
    isLive: boolean;
  } => {
    const live = liveShippingBySeller.get(product.pubkey);
    if (live) {
      return {
        cost: live.amountUsd,
        currency: "USD",
        syntheticProduct: {
          ...product,
          shippingCost: live.amountUsd,
          shippingCurrency: "USD",
        },
        isLive: true,
      };
    }
    const qty = quantities[product.id] || 1;
    const cost = (product.shippingCost || 0) * qty;
    return {
      cost,
      currency: product.shippingCurrency || product.currency,
      syntheticProduct: { ...product, shippingCost: cost },
      isLive: false,
    };
  };

  const [nativeTotalCost, setNativeTotalCost] = useState<number | null>(null);
  // True when computing `nativeTotalCost` required an FX conversion that the
  // exchange-rate feed could not provide (persistent outage), so the displayed
  // total fell back to a raw/0 amount. The fallback is fine for DISPLAY, but a
  // card CHARGE must never be derived from it — see the guard in
  // handleStripePayment which blocks single-seller card checkout when this is
  // set. Multi-merchant charges are summed per-seller in native currency (no
  // cross-FX) so they are unaffected.
  const [chargeFxFailed, setChargeFxFailed] = useState<boolean>(false);
  // Per-seller shipping total expressed in the cart's display currency.
  // Computed alongside `nativeTotalCost` (which needs the same FX work) so
  // downstream consumers like `getMethodDiscountedCosts` can add shipping in
  // the correct unit without re-doing the conversion.
  const [nativeShippingTotal, setNativeShippingTotal] = useState<number>(0);

  // Per-seller discounted shipping, kept in two units so the reported order
  // totals (DMs / email / dashboard) can include the shipping the buyer is
  // actually charged. These are REPORTING-ONLY mirrors of the same per-seller
  // shipping math the charge accumulators use — they never feed fund
  // distribution (ecash proofs, Stripe intents, etc.).
  const [shippingCostsInSats, setShippingCostsInSats] = useState<
    Record<string, number>
  >({});
  const [nativeShippingPerSeller, setNativeShippingPerSeller] = useState<
    Record<string, number>
  >({});

  useEffect(() => {
    if (
      !cartCurrency ||
      cartCurrency.toLowerCase() === "sats" ||
      cartCurrency.toLowerCase() === "sat"
    ) {
      setNativeTotalCost(null);
      setNativeShippingTotal(0);
      setNativeShippingPerSeller({});
      // Sats carts charge natively (no FX), so a charge can never be blocked
      // by an FX outage here.
      setChargeFxFailed(false);
      return;
    }
    let cancelled = false;
    const compute = async () => {
      // Tracks whether any charge-contributing FX conversion below fell back to
      // a raw/0 amount because the rate feed was unavailable.
      let fxFailed = false;
      const cartCurrencyUpper = cartCurrency.toUpperCase();
      const cartIsZeroDecimal =
        isSatsCurrency(cartCurrencyUpper) ||
        ZERO_DECIMAL_CURRENCIES.has(cartCurrencyUpper.toLowerCase());
      // Accumulate the cart total as an integer count of cart-currency smallest
      // units (cents for normal fiat, whole sats for sats, whole units for
      // zero-decimal fiat). This prevents floating-point drift from causing
      // an over-ceiled grand total — e.g. summing 0.10 * 7 in floats yields
      // 0.7000000000000001 which a final ceil would inflate to $0.71.
      const lineToSmallest = (val: number): number =>
        cartIsZeroDecimal ? Math.ceil(val) : Math.ceil(val * 100);
      let totalSmallest = 0;
      for (const product of products) {
        const basePrice =
          product.bulkPrice !== undefined
            ? product.bulkPrice
            : product.weightPrice !== undefined
              ? product.weightPrice
              : product.volumePrice !== undefined
                ? product.volumePrice
                : product.price;
        const discount = appliedDiscounts[product.pubkey] || 0;
        const rawDiscountedPrice =
          discount > 0 ? basePrice * (1 - discount / 100) : basePrice;
        const discountedPrice = isSatsCurrency(product.currency)
          ? Math.ceil(rawDiscountedPrice)
          : Math.ceil(rawDiscountedPrice * 100) / 100;
        const qty = quantities[product.id] || 1;
        const productCurrencyUpper = product.currency.toUpperCase();
        let lineInCartCurrency: number;
        if (productCurrencyUpper === cartCurrencyUpper) {
          lineInCartCurrency = discountedPrice * qty;
        } else {
          try {
            const satVal =
              productCurrencyUpper === "SATS" || productCurrencyUpper === "SAT"
                ? discountedPrice * qty
                : await getSatoshiValueResilient({
                    amount: discountedPrice * qty,
                    currency: product.currency,
                  });
            const fiatVal =
              satVal == null
                ? null
                : await getFiatValueResilient({
                    satoshi: Math.ceil(satVal),
                    currency: cartCurrencyUpper,
                  });
            // On a persistent FX outage fall back to the raw amount rather than
            // dropping the line; retries + a fresh cache cover brief hiccups.
            // Flag it so a CARD charge can be blocked (display tolerates it).
            if (fiatVal == null) fxFailed = true;
            lineInCartCurrency = fiatVal ?? discountedPrice * qty;
          } catch {
            fxFailed = true;
            lineInCartCurrency = discountedPrice * qty;
          }
        }
        totalSmallest += lineToSmallest(lineInCartCurrency);
      }
      let nativeShippingSum = 0;
      const nativeShipPerSeller: Record<string, number> = {};
      if (
        formType === "shipping" ||
        (formType === "combined" && shippingPickupPreference === "shipping")
      ) {
        const sellersSeen = new Set<string>();
        for (const product of products) {
          if (sellersSeen.has(product.pubkey)) continue;
          // In a combined cart, only products the buyer chose to ship (Added
          // Cost / Free) contribute shipping; pickup products must be skipped
          // so this fiat total charges the same set of products as the sats
          // `recompute` effect (which applies the identical per-product gate).
          // Check BEFORE marking the seller seen so a later shipped product of
          // the same seller can still be processed if the first one was pickup.
          if (formType === "combined") {
            const st = shippingTypes[product.id];
            if (st !== "Added Cost" && st !== "Free") continue;
          }
          sellersSeen.add(product.pubkey);
          if (sellerFreeShippingStatus[product.pubkey]?.qualifies) continue;
          const sellerProducts = products.filter(
            (p) =>
              p.pubkey === product.pubkey &&
              (formType !== "combined" ||
                shippingTypes[p.id] === "Added Cost" ||
                shippingTypes[p.id] === "Free")
          );
          let shippingForSeller: number;
          let shippingProductCurrency: string;
          if (sellerProducts.length > 1) {
            const { highestShippingCost, highestShippingProduct } =
              getConsolidatedShippingForSeller(product.pubkey);
            shippingForSeller = highestShippingCost;
            const hsp = highestShippingProduct as ProductData | null;
            // Prefer the explicit shipping-tag currency over the product
            // price currency: a seller can legitimately price the product in
            // USD while denominating shipping in sats.
            shippingProductCurrency =
              hsp?.shippingCurrency || hsp?.currency || product.currency;
          } else {
            const eff = getEffectiveSingleProductShipping(product);
            shippingForSeller = eff.cost;
            shippingProductCurrency = eff.currency;
          }
          // Apply any per-seller shipping discount carried by the redeemed
          // discount code, in the seller's shipping-currency units. For
          // 'fixed' codes this treats `value` as the same unit (best-effort
          // when the code's denomination differs from the seller's
          // shipping currency).
          shippingForSeller = applyShippingDiscount(
            shippingForSeller,
            product.pubkey
          );
          // Shipping is denominated in the seller's product currency. Convert
          // it to the cart's display currency before adding — otherwise a
          // sats-priced product's shipping (e.g. 38000 sats) added to a USD
          // cart inflates the total to $38,030 instead of ~$30.
          const shipCurUpper = (shippingProductCurrency || "").toUpperCase();
          let shippingInCartCurrency = shippingForSeller;
          if (shipCurUpper && shipCurUpper !== cartCurrencyUpper) {
            try {
              const satVal =
                shipCurUpper === "SATS" || shipCurUpper === "SAT"
                  ? shippingForSeller
                  : await getSatoshiValueResilient({
                      amount: shippingForSeller,
                      currency: shippingProductCurrency,
                    });
              const fiatVal =
                satVal == null
                  ? null
                  : await getFiatValueResilient({
                      satoshi: Math.ceil(satVal),
                      currency: cartCurrencyUpper,
                    });
              // If FX lookup persistently fails, fall back to 0 rather than
              // misrepresenting the total in the wrong unit. Flag it so a CARD
              // charge can be blocked (display tolerates the dropped shipping).
              if (fiatVal == null) fxFailed = true;
              shippingInCartCurrency = fiatVal ?? 0;
            } catch {
              // If FX lookup fails, fall back to 0 rather than misrepresenting
              // the total in the wrong unit.
              fxFailed = true;
              shippingInCartCurrency = 0;
            }
          }
          totalSmallest += lineToSmallest(shippingInCartCurrency);
          nativeShippingSum += shippingInCartCurrency;
          nativeShipPerSeller[product.pubkey] =
            (nativeShipPerSeller[product.pubkey] || 0) + shippingInCartCurrency;
        }
      }
      if (!cancelled) {
        setNativeTotalCost(
          cartIsZeroDecimal ? totalSmallest : totalSmallest / 100
        );
        setNativeShippingTotal(
          cartIsZeroDecimal
            ? Math.round(nativeShippingSum)
            : Math.round(nativeShippingSum * 100) / 100
        );
        const roundedNativeShipPerSeller: Record<string, number> = {};
        for (const pk of Object.keys(nativeShipPerSeller)) {
          const v = nativeShipPerSeller[pk] || 0;
          roundedNativeShipPerSeller[pk] = cartIsZeroDecimal
            ? Math.round(v)
            : Math.round(v * 100) / 100;
        }
        setNativeShippingPerSeller(roundedNativeShipPerSeller);
        setChargeFxFailed(fxFailed);
      }
    };
    // Fail closed: mark the FX result "not ready" before the async conversion
    // runs. A same-currency cart hits no `await`, so `compute()` synchronously
    // resets this to false in the same render batch (no false positive); a
    // cross-currency cart keeps it true through the await window, so a card
    // submit during a rate-feed outage is blocked instead of charging a stale or
    // unconfirmed total.
    setChargeFxFailed(true);
    compute();
    return () => {
      cancelled = true;
    };
  }, [
    products,
    quantities,
    appliedDiscounts,
    appliedShippingDiscounts,
    cartCurrency,
    formType,
    shippingPickupPreference,
    shippingTypes,
    sellerFreeShippingStatus,
    liveShippingBySeller,
  ]);

  const isSatsCart =
    !cartCurrency ||
    cartCurrency.toLowerCase() === "sats" ||
    cartCurrency.toLowerCase() === "sat";

  const [nativeCostsPerProduct, setNativeCostsPerProduct] = useState<{
    [productId: string]: number;
  } | null>(null);

  useEffect(() => {
    if (isSatsCart) {
      setNativeCostsPerProduct(null);
      return;
    }
    let cancelled = false;
    const compute = async () => {
      const map: { [productId: string]: number } = {};
      const cartCurrencyUpper = cartCurrency!.toUpperCase();
      for (const product of products) {
        const basePrice =
          product.bulkPrice !== undefined
            ? product.bulkPrice
            : product.weightPrice !== undefined
              ? product.weightPrice
              : product.volumePrice !== undefined
                ? product.volumePrice
                : product.price;
        const discount = appliedDiscounts[product.pubkey] || 0;
        const rawDiscountedPrice =
          discount > 0 ? basePrice * (1 - discount / 100) : basePrice;
        const discountedPrice = isSatsCurrency(product.currency)
          ? Math.ceil(rawDiscountedPrice)
          : Math.ceil(rawDiscountedPrice * 100) / 100;
        const qty = quantities[product.id] || 1;
        const productCurrencyUpper = product.currency.toUpperCase();
        if (productCurrencyUpper === cartCurrencyUpper) {
          map[product.id] = isSatsCurrency(cartCurrencyUpper)
            ? Math.ceil(discountedPrice * qty)
            : Math.ceil(discountedPrice * qty * 100) / 100;
        } else {
          try {
            const satVal =
              productCurrencyUpper === "SATS" || productCurrencyUpper === "SAT"
                ? discountedPrice * qty
                : await getSatoshiValueResilient({
                    amount: discountedPrice * qty,
                    currency: product.currency,
                  });
            const fiatVal =
              satVal == null
                ? null
                : await getFiatValueResilient({
                    satoshi: Math.ceil(satVal),
                    currency: cartCurrencyUpper,
                  });
            if (fiatVal == null) {
              // Persistent FX outage — fall back to the raw amount rather than
              // dropping the per-product cost.
              map[product.id] = isSatsCurrency(cartCurrencyUpper)
                ? Math.ceil(discountedPrice * qty)
                : Math.ceil(discountedPrice * qty * 100) / 100;
            } else {
              map[product.id] = isSatsCurrency(cartCurrencyUpper)
                ? Math.ceil(fiatVal)
                : Math.ceil(fiatVal * 100) / 100;
            }
          } catch {
            map[product.id] = isSatsCurrency(cartCurrencyUpper)
              ? Math.ceil(discountedPrice * qty)
              : Math.ceil(discountedPrice * qty * 100) / 100;
          }
        }
      }
      if (!cancelled) setNativeCostsPerProduct(map);
    };
    compute();
    return () => {
      cancelled = true;
    };
  }, [products, quantities, appliedDiscounts, isSatsCart, cartCurrency]);

  useEffect(() => {
    if (!isSatsCart) {
      setUsdEstimate(null);
      return;
    }
    const fetchUsdEstimate = async () => {
      try {
        const satsPerUsd = await getSatoshiValueResilient({
          amount: 1,
          currency: "USD",
        });
        if (satsPerUsd != null && satsPerUsd > 0) {
          setUsdEstimate(Math.ceil((totalCost / satsPerUsd) * 100) / 100);
        } else {
          // Persistent outage — clear the estimate so the UI shows a
          // placeholder rather than a stale value.
          setUsdEstimate(null);
        }
      } catch {
        setUsdEstimate(null);
      }
    };
    fetchUsdEstimate();
  }, [totalCost, isSatsCart]);

  const [requiredInfo, setRequiredInfo] = useState("");

  useEffect(() => {
    if (products && products.length > 0) {
      const requiredFields = products
        .map((product) => product.required)
        .filter((field) => field)
        .join(", ");
      setRequiredInfo(requiredFields);
    }
  }, [products]);

  useEffect(() => {
    const loadSavedAddresses = () => {
      setSavedAddresses(getSavedAddresses());
    };

    loadSavedAddresses();
    window.addEventListener("storage", loadSavedAddresses);

    return () => {
      window.removeEventListener("storage", loadSavedAddresses);
    };
  }, []);

  const applySavedAddress = (address: SavedAddress) => {
    formSetValue("Name", address.name);
    formSetValue("Address", address.address);
    formSetValue("Unit", address.unit || "");
    formSetValue("City", address.city);
    formSetValue("Postal Code", address.zip);
    formSetValue("State/Province", address.state);
    formSetValue("Country", address.country);
    setSelectedSavedAddressId(address.id);
  };

  // Check if any products have pickup locations
  const productsWithPickupLocations = useMemo(() => {
    return products.filter(
      (product) =>
        (product.shippingType === "Added Cost/Pickup" ||
          product.shippingType === "Free/Pickup" ||
          product.shippingType === "Pickup") &&
        product.pickupLocations &&
        product.pickupLocations.length > 0
    );
  }, [products]);

  // Load NWC info and check cart for NWC compatibility
  useEffect(() => {
    const loadNwcInfo = () => {
      const { nwcInfo: infoString } = getLocalStorageData();
      if (infoString) {
        try {
          const info = JSON.parse(infoString);
          setNwcInfo(info);
        } catch (e) {
          console.error("Failed to parse NWC info", e);
          setNwcInfo(null);
        }
      } else {
        setNwcInfo(null);
      }
    };

    loadNwcInfo();
    window.addEventListener("storage", loadNwcInfo);
    return () => window.removeEventListener("storage", loadNwcInfo);
  }, [products, profileContext.profileData]);

  useEffect(() => {
    setIsStripeMerchant(false);
    setAllSellersHaveStripe(false);
    setSellerConnectedAccountId(null);
    setSellerStripeAccounts({});
    setStripeClientSecret(null);
    setSquareCheckout(null);
    setStripePaymentIntentId(null);
    setStripePaymentConfirmed(false);
    setHasTimedOut(false);
    setStripeTimeoutSeconds(STRIPE_TIMEOUT_SECONDS);
    setMultiMerchantTransferGroup(null);
    setMultiMerchantSellerSplits(null);
    setSellerCardProcessors({});
    setMultiCardQueue(null);
    setMultiCardIndex(0);
    multiCardResultsRef.current = {};
    multiCardOrderIdRef.current = "";

    if (products.length === 0 || uniqueSellerPubkeys.length === 0) {
      setFiatPaymentOptions({});
      setShowFiatTypeOption(false);
      setShowFiatPaymentInstructions(false);
      setSelectedFiatOption("");
      setFiatPaymentConfirmed(false);
      setPendingPaymentData(null);
      return;
    }

    if (!isSingleSeller) {
      setFiatPaymentOptions({});
      setShowFiatTypeOption(false);
      setShowFiatPaymentInstructions(false);
      setSelectedFiatOption("");
      setFiatPaymentConfirmed(false);
      setPendingPaymentData(null);
    }

    const checkAllSellersStripe = async () => {
      try {
        const accounts: Record<string, string> = {};
        let allHaveStripe = true;
        // Per-seller card processor map. A seller without a usable Stripe account
        // is probed for Square (multi-seller carts only — single-seller Square is
        // handled by its own detection effect). Fail closed: a seller missing
        // from this map makes the cart card-ineligible.
        const processors: Record<
          string,
          {
            processor: "stripe" | "square";
            stripeAccountId?: string;
            square?: {
              applicationId: string;
              locationId: string;
              environment: "sandbox" | "production";
              currency: string;
              countryCode?: string;
            };
          }
        > = {};

        for (const pubkey of uniqueSellerPubkeys) {
          if (pubkey === process.env.NEXT_PUBLIC_SELF_SOWN_PK) {
            accounts[pubkey] = "platform";
            processors[pubkey] = {
              processor: "stripe",
              stripeAccountId: "platform",
            };
            continue;
          }
          const res = await fetch("/api/stripe/connect/seller-status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pubkey }),
          });
          let hasUsableStripe = false;
          if (res.ok) {
            const data = await res.json();
            if (data.hasStripeAccount && data.chargesEnabled) {
              hasUsableStripe = true;
              if (data.connectedAccountId) {
                accounts[pubkey] = data.connectedAccountId;
                processors[pubkey] = {
                  processor: "stripe",
                  stripeAccountId: data.connectedAccountId,
                };
              }
            }
          }
          if (!hasUsableStripe) {
            allHaveStripe = false;
            // Stripe unavailable for this seller — probe Square so a multi-seller
            // cart can still complete card checkout by charging this seller's own
            // Square account. Skipped for single-seller carts (handled elsewhere).
            if (!isSingleSeller) {
              try {
                const sqRes = await fetch("/api/square/seller-status", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ pubkey }),
                });
                if (sqRes.ok) {
                  const sq = await sqRes.json();
                  if (
                    sq.configured &&
                    sq.hasSquareAccount &&
                    sq.chargesEnabled &&
                    sq.applicationId &&
                    sq.locationId &&
                    sq.currency
                  ) {
                    processors[pubkey] = {
                      processor: "square",
                      square: {
                        applicationId: String(sq.applicationId),
                        locationId: String(sq.locationId),
                        environment:
                          sq.environment === "production"
                            ? "production"
                            : "sandbox",
                        currency: String(sq.currency).toUpperCase(),
                        countryCode:
                          typeof sq.countryCode === "string"
                            ? sq.countryCode
                            : undefined,
                      },
                    };
                  }
                }
              } catch {
                /* fail closed: seller stays absent from the processor map */
              }
            }
          }
        }

        setSellerStripeAccounts(accounts);
        setSellerCardProcessors(processors);

        if (isSingleSeller && singleSellerPubkey) {
          const hasStripe = !!accounts[singleSellerPubkey];
          setIsStripeMerchant(hasStripe);
          if (hasStripe && accounts[singleSellerPubkey] !== "platform") {
            setSellerConnectedAccountId(accounts[singleSellerPubkey]!);
          }
        }

        setAllSellersHaveStripe(
          allHaveStripe &&
            Object.keys(accounts).length === uniqueSellerPubkeys.length
        );
      } catch {
        setAllSellersHaveStripe(false);
      }
    };

    checkAllSellersStripe();
  }, [
    isSingleSeller,
    singleSellerPubkey,
    uniqueSellerPubkeys.length,
    products.length,
  ]);

  // Detect whether the single seller accepts Square card payments. Square is the
  // per-seller alternative to Stripe (server-enforced XOR) and is single-seller
  // only — multi-seller carts are never Square card-eligible. Fail closed: any
  // error or missing field means no Square card option is offered.
  useEffect(() => {
    let cancelled = false;
    setIsSquareMerchant(false);
    setSquareSellerStatus(null);
    if (!isSingleSeller || !singleSellerPubkey) return;
    if (singleSellerPubkey === process.env.NEXT_PUBLIC_SELF_SOWN_PK) return;
    (async () => {
      try {
        const res = await fetch("/api/square/seller-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pubkey: singleSellerPubkey }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (
          data.configured &&
          data.hasSquareAccount &&
          data.chargesEnabled &&
          data.applicationId &&
          data.locationId &&
          data.currency
        ) {
          setIsSquareMerchant(true);
          setSquareSellerStatus({
            applicationId: String(data.applicationId),
            locationId: String(data.locationId),
            environment:
              data.environment === "production" ? "production" : "sandbox",
            currency: String(data.currency).toUpperCase(),
            countryCode:
              typeof data.countryCode === "string"
                ? data.countryCode
                : undefined,
          });
        }
      } catch {
        /* fail closed: no Square card option */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSingleSeller, singleSellerPubkey, products.length]);

  useEffect(() => {
    if (isSingleSeller && singleSellerPubkey) {
      const sellerProfile = profileContext.profileData.get(singleSellerPubkey);
      const fiatOptions = sellerProfile?.content?.fiat_options || {};
      setFiatPaymentOptions(fiatOptions);
      setMultiFiatOptions({});
    } else if (!isSingleSeller && uniqueSellerPubkeys.length > 1) {
      setFiatPaymentOptions({});
      const perSeller: { [pubkey: string]: { [method: string]: string } } = {};
      for (const pubkey of uniqueSellerPubkeys) {
        const profile = profileContext.profileData.get(pubkey);
        const opts = profile?.content?.fiat_options || {};
        if (Object.keys(opts).length > 0) {
          perSeller[pubkey] = opts;
        }
      }
      setMultiFiatOptions(perSeller);
    } else {
      setFiatPaymentOptions({});
      setMultiFiatOptions({});
    }
  }, [
    isSingleSeller,
    singleSellerPubkey,
    uniqueSellerPubkeys,
    profileContext.profileData,
  ]);

  useEffect(() => {
    if (!stripeClientSecret || stripePaymentConfirmed || hasTimedOut) {
      return;
    }
    const interval = setInterval(() => {
      setStripeTimeoutSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setHasTimedOut(true);
          setShowInvoiceCard(false);
          setStripeClientSecret(null);
          setStripePaymentIntentId(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [stripeClientSecret, stripePaymentConfirmed, hasTimedOut]);

  // Validate form completion
  useEffect(() => {
    if (!formType || !watchedValues) {
      setIsFormValid(false);
      return;
    }

    let isValid = false;

    // Check pickup location requirements
    const pickupLocationValid = productsWithPickupLocations.every((product) => {
      const shouldCheckPickup =
        formType === "contact" ||
        (formType === "combined" && shippingPickupPreference === "contact");

      if (shouldCheckPickup) {
        return watchedValues[`pickupLocation_${product.id}`]?.trim();
      }
      return true;
    });

    if (formType === "shipping") {
      isValid = !!(
        watchedValues.Name?.trim() &&
        watchedValues.Address?.trim() &&
        watchedValues.City?.trim() &&
        watchedValues["Postal Code"]?.trim() &&
        watchedValues["State/Province"]?.trim() &&
        watchedValues.Country?.trim() &&
        (!saveDetails || saveAddressLabel.trim()) &&
        (!requiredInfo || watchedValues.Required?.trim()) &&
        pickupLocationValid
      );
    } else if (formType === "contact") {
      isValid = true;
    } else if (formType === "combined") {
      isValid = !!(
        watchedValues.Name?.trim() &&
        watchedValues.Address?.trim() &&
        watchedValues.City?.trim() &&
        watchedValues["Postal Code"]?.trim() &&
        watchedValues["State/Province"]?.trim() &&
        watchedValues.Country?.trim() &&
        (!saveDetails || saveAddressLabel.trim()) &&
        (!requiredInfo || watchedValues.Required?.trim()) &&
        pickupLocationValid
      );
    }

    setIsFormValid(isValid);
  }, [
    watchedValues,
    formType,
    requiredInfo,
    productsWithPickupLocations,
    shippingPickupPreference,
    saveDetails,
    saveAddressLabel,
  ]);

  const generateNewKeys = async () => {
    try {
      const { nsec: nsecForSender, npub: npubForSender } = await generateKeys();
      const { nsec: nsecForReceiver, npub: npubForReceiver } =
        await generateKeys();

      return {
        senderNpub: npubForSender,
        senderNsec: nsecForSender,
        receiverNpub: npubForReceiver,
        receiverNsec: nsecForReceiver,
      };
    } catch {
      return null;
    }
  };

  // Returns true iff a delivery attempt to the recipient succeeded. Callers
  // that pass a cashu token in the message gate proof-tracker consumption on
  // this so that proofs in a fully-failed send remain recoverable.
  const sendPaymentAndContactMessage = async (
    pubkeyToReceiveMessage: string,
    message: string,
    product: ProductData,
    isPayment?: boolean,
    isReceipt?: boolean,
    isDonation?: boolean,
    isHerdshare?: boolean,
    orderId?: string,
    paymentType?: string,
    paymentReference?: string,
    paymentProof?: string,
    messageAmount?: number,
    productQuantity?: number,
    contact?: string,
    address?: string,
    pickup?: string,
    donationAmountValue?: number,
    donationPercentageValue?: number,
    retryCount: number = 3,
    subscriptionInfo?: {
      enabled: boolean;
      frequency: string;
      stripeSubscriptionId: string;
    },
    orderCurrency?: string,
    salesTaxValue?: number,
    salesTaxCurrencyValue?: string
  ): Promise<boolean> => {
    if (!pubkeyToReceiveMessage) {
      return false;
    }
    const newKeys = await generateNewKeys();
    if (!newKeys) {
      setFailureText("Failed to generate new keys for messages!");
      setShowFailureModal(true);
      return false;
    }

    for (let attempt = 0; attempt < retryCount; attempt++) {
      try {
        await sendPaymentAndContactMessageWithKeys(
          pubkeyToReceiveMessage,
          message,
          product,
          isPayment,
          isReceipt,
          isDonation,
          isHerdshare,
          orderId,
          paymentType,
          paymentReference,
          paymentProof,
          messageAmount,
          productQuantity,
          newKeys,
          contact,
          address,
          pickup,
          donationAmountValue,
          donationPercentageValue,
          subscriptionInfo,
          orderCurrency,
          salesTaxValue,
          salesTaxCurrencyValue
        );
        // If we get here, the message was sent successfully
        return true;
      } catch (error) {
        console.warn(
          // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- This is a template literal or extra console argument, not a printf format string.
          `Attempt ${attempt + 1} failed for message sending:`,
          error
        );

        if (attempt === retryCount - 1) {
          // This was the last attempt, log the error but don't throw.
          // Returning `false` lets proof-carrying callers keep the
          // associated proofs in the recoverable-tracker.
          console.error("Failed to send message after all retries:", error);
          return false;
        }

        // Wait before retrying (exponential backoff)
        await new Promise((resolve) =>
          setTimeout(resolve, Math.pow(2, attempt) * 1000)
        );
      }
    }
    return false;
  };

  const sendPaymentAndContactMessageWithKeys = async (
    pubkeyToReceiveMessage: string,
    message: string,
    product: ProductData,
    isPayment?: boolean,
    isReceipt?: boolean,
    isDonation?: boolean,
    isHerdshare?: boolean,
    orderId?: string,
    paymentType?: string,
    paymentReference?: string,
    paymentProof?: string,
    messageAmount?: number,
    productQuantity?: number,
    keys?: {
      senderNpub: string;
      senderNsec: string;
      receiverNpub: string;
      receiverNsec: string;
    },
    contact?: string,
    address?: string,
    pickup?: string,
    donationAmountValue?: number,
    donationPercentageValue?: number,
    subscriptionInfo?: {
      enabled: boolean;
      frequency: string;
      stripeSubscriptionId: string;
    },
    orderCurrency?: string,
    salesTaxValue?: number,
    salesTaxCurrencyValue?: string
  ) => {
    if (!pubkeyToReceiveMessage) {
      return;
    }
    if (!keys) {
      setFailureText("Message keys are required!");
      setShowFailureModal(true);
      return;
    }

    const decodedRandomPubkeyForSender = nip19.decode(keys.senderNpub);
    const decodedRandomPrivkeyForSender = nip19.decode(keys.senderNsec);
    const decodedRandomPubkeyForReceiver = nip19.decode(keys.receiverNpub);
    const decodedRandomPrivkeyForReceiver = nip19.decode(keys.receiverNsec);

    const realBuyerPubkey = await signer?.getPubKey?.();
    const isGuest = !realBuyerPubkey;
    const buyerPubkey = realBuyerPubkey
      ? realBuyerPubkey
      : (decodedRandomPubkeyForSender.data as string);
    const guestBuyerEmail =
      isGuest && buyerEmail && buyerEmail.trim()
        ? buyerEmail.trim()
        : undefined;

    let messageSubject = "";
    let messageOptions: any = {};
    if (isPayment) {
      messageSubject = "order-payment";
      messageOptions = {
        isOrder: true,
        type: 2,
        // Only emit an amount when the caller explicitly passed one. The old
        // `messageAmount || totalCost` fallback paired a sats-denominated
        // totalCost with whatever orderCurrency the caller passed (e.g. USD),
        // which the orders dashboard would render as ~1500x the real amount.
        // We also treat 0 as "no amount" so the dashboard can fall back to
        // productPrice * quantity in the product's own currency.
        orderAmount:
          messageAmount && messageAmount > 0 ? messageAmount : undefined,
        orderCurrency: orderCurrency || undefined,
        orderId,
        productData: product,
        quantity: productQuantity ? productQuantity : 1,
        paymentType,
        paymentReference,
        paymentProof,
        contact,
        address,
        buyerPubkey,
        buyerEmail: guestBuyerEmail,
        isGuest,
        pickup,
        donationAmount: donationAmountValue,
        donationPercentage: donationPercentageValue,
        selectedSize: product.selectedSize,
        selectedVolume: product.selectedVolume,
        selectedWeight: product.selectedWeight,
        selectedVariant: product.selectedVariant,
        variantLabel: product.variantLabel,
        selectedBulkOption: product.selectedBulkOption,
        subscriptionInfo,
        salesTax: salesTaxValue,
        salesTaxCurrency: salesTaxCurrencyValue,
      };
    } else if (isReceipt) {
      messageSubject = "order-receipt";
      messageOptions = {
        isOrder: true,
        type: 4,
        // See note on order-payment above — don't fall back to sats totalCost
        // when the caller's orderCurrency may be a fiat currency.
        orderAmount:
          messageAmount && messageAmount > 0 ? messageAmount : undefined,
        orderCurrency: orderCurrency || undefined,
        orderId,
        productData: product,
        status: "confirmed",
        paymentType,
        paymentReference,
        paymentProof,
        address,
        buyerPubkey,
        pickup,
        donationAmount: donationAmountValue,
        donationPercentage: donationPercentageValue,
        selectedSize: product.selectedSize,
        selectedVolume: product.selectedVolume,
        selectedWeight: product.selectedWeight,
        selectedVariant: product.selectedVariant,
        variantLabel: product.variantLabel,
        selectedBulkOption: product.selectedBulkOption,
      };
    } else if (isDonation) {
      messageSubject = "donation";
    } else if (isHerdshare) {
      messageSubject = "order-info";
      messageOptions = {
        isOrder: true,
        type: 1,
        orderAmount:
          messageAmount && messageAmount > 0 ? messageAmount : undefined,
        orderCurrency: orderCurrency || undefined,
        orderId,
        productData: product,
        quantity: productQuantity ? productQuantity : 1,
      };
    } else if (orderId) {
      messageSubject = "order-info";
      messageOptions = {
        isOrder: true,
        type: 1,
        // See note on order-payment above — don't fall back to sats totalCost
        // when the caller's orderCurrency may be a fiat currency.
        orderAmount:
          messageAmount && messageAmount > 0 ? messageAmount : undefined,
        orderCurrency: orderCurrency || undefined,
        orderId,
        productData: product,
        quantity: productQuantity ? productQuantity : 1,
        contact,
        address,
        buyerPubkey,
        buyerEmail: guestBuyerEmail,
        isGuest,
        pickup,
        donationAmount: donationAmountValue,
        donationPercentage: donationPercentageValue,
        selectedSize: product.selectedSize,
        selectedVolume: product.selectedVolume,
        selectedWeight: product.selectedWeight,
        selectedVariant: product.selectedVariant,
        variantLabel: product.variantLabel,
        selectedBulkOption: product.selectedBulkOption,
      };
    }

    const giftWrappedMessageEvent = await constructGiftWrappedEvent(
      decodedRandomPubkeyForSender.data as string,
      pubkeyToReceiveMessage,
      message,
      messageSubject,
      messageOptions
    );
    const sealedEvent = await constructMessageSeal(
      signer || ({} as any),
      giftWrappedMessageEvent,
      decodedRandomPubkeyForSender.data as string,
      pubkeyToReceiveMessage,
      decodedRandomPrivkeyForSender.data as Uint8Array
    );
    const giftWrappedEvent = await constructMessageGiftWrap(
      sealedEvent,
      decodedRandomPubkeyForReceiver.data as string,
      decodedRandomPrivkeyForReceiver.data as Uint8Array,
      pubkeyToReceiveMessage
    );
    // Only seller-bound order messages drive the orders dashboard; deliver
    // those to the seller's own relays (server + client fallback). Buyer
    // receipts and donations don't need this and would just add latency.
    const deliverToRecipientRelays = !!orderId && !isReceipt && !isDonation;
    await sendGiftWrappedMessageEvent(nostr!, giftWrappedEvent, signer, {
      deliverToRecipientRelays,
    });

    if (isReceipt || isHerdshare) {
      chatsContext.addNewlyCreatedMessageEvent(
        {
          ...giftWrappedMessageEvent,
          sig: "",
          read: false,
        },
        true
      );
    }
  };

  const validatePaymentData = (
    price: number,
    data?: ShippingFormData | ContactFormData | CombinedFormData
  ) => {
    if (price < 1) {
      throw new Error("Payment amount must be greater than 0 sats");
    }

    if (data) {
      if ("Name" in data && "Contact" in data) {
        const combinedData = data as CombinedFormData;
        if (
          !combinedData.Name?.trim() ||
          !combinedData.Address?.trim() ||
          !combinedData.City?.trim() ||
          !combinedData["Postal Code"]?.trim() ||
          !combinedData["State/Province"]?.trim() ||
          !combinedData.Country?.trim() ||
          !combinedData.Contact?.trim() ||
          !combinedData["Contact Type"]?.trim() ||
          !combinedData.Instructions?.trim()
        ) {
          throw new Error("Required fields are missing");
        }
      } else if ("Name" in data) {
        const shippingData = data as ShippingFormData;
        if (
          !shippingData.Name?.trim() ||
          !shippingData.Address?.trim() ||
          !shippingData.City?.trim() ||
          !shippingData["Postal Code"]?.trim() ||
          !shippingData["State/Province"]?.trim() ||
          !shippingData.Country?.trim()
        ) {
          throw new Error("Required shipping fields are missing");
        }
      } else if ("Contact" in data) {
        const contactData = data as ContactFormData;
        if (
          !contactData.Contact?.trim() ||
          !contactData["Contact Type"]?.trim() ||
          !contactData.Instructions?.trim()
        ) {
          throw new Error("Required contact fields are missing");
        }
      }
      if ("Required" in data && data["Required"] !== "") {
        if (!data["Required"]?.trim()) {
          throw new Error("Required fields are missing");
        }
      }
    }
  };

  const onFormSubmit = async (
    data: { [x: string]: string },
    paymentType?:
      | "lightning"
      | "cashu"
      | "nwc"
      | "stripe"
      | "square"
      | "fiat"
      | "multicard"
  ) => {
    try {
      if (buyerEmail) {
        reportCartActivity(buyerEmail);
      }

      const methodCosts =
        paymentType === "lightning" ||
        paymentType === "cashu" ||
        paymentType === "nwc"
          ? bitcoinCosts
          : paymentType === "stripe" || paymentType === "square"
            ? stripeCosts
            : { nativeTotal: nativeTotalCost, satsTotal: totalCost };
      const price = methodCosts.satsTotal;

      if (price < 1) {
        throw new Error("Total price is less than 1 sat.");
      }

      const commonData = {
        additionalInfo: data["Required"],
      };

      let paymentData: any = commonData;

      if (formType === "shipping") {
        paymentData = {
          ...paymentData,
          shippingName: data["Name"],
          shippingAddress: data["Address"],
          shippingUnitNo: data["Unit"],
          shippingCity: data["City"],
          shippingPostalCode: data["Postal Code"],
          shippingState: data["State/Province"],
          shippingCountry: data["Country"],
        };
      } else if (formType === "combined") {
        paymentData = {
          ...paymentData,
          shippingName: data["Name"],
          shippingAddress: data["Address"],
          shippingUnitNo: data["Unit"],
          shippingCity: data["City"],
          shippingPostalCode: data["Postal Code"],
          shippingState: data["State/Province"],
          shippingCountry: data["Country"],
        };
      }

      if (
        saveDetails &&
        (formType === "shipping" || formType === "combined") &&
        paymentData.shippingName &&
        paymentData.shippingAddress
      ) {
        saveAddress({
          id: selectedSavedAddressId || undefined,
          name: paymentData.shippingName,
          address: paymentData.shippingAddress,
          unit: paymentData.shippingUnitNo || "",
          city: paymentData.shippingCity,
          state: paymentData.shippingState,
          zip: paymentData.shippingPostalCode,
          country: paymentData.shippingCountry,
          label: saveAddressLabel.trim(),
          isDefault: false,
        });
      }

      if (paymentType === "fiat") {
        setPendingPaymentData(paymentData);
        if (isSingleSeller) {
          const fiatOptionKeys = Object.keys(fiatPaymentOptions);
          if (fiatOptionKeys.length === 1) {
            setSelectedFiatOption(fiatOptionKeys[0]!);
            setShowFiatPaymentInstructions(true);
          } else if (fiatOptionKeys.length > 1) {
            setShowFiatTypeOption(true);
          }
        } else {
          setMultiFiatSelections({});
          setMultiFiatConfirmed({});
          const autoSelections: { [pk: string]: string } = {};
          for (const pk of sellersWithFiat) {
            const opts = multiFiatOptions[pk];
            if (opts && Object.keys(opts).length === 1) {
              autoSelections[pk] = Object.keys(opts)[0]!;
            }
          }
          setMultiFiatSelections(autoSelections);
          const allAutoSelected = sellersWithFiat.every(
            (pk) => autoSelections[pk]
          );
          if (allAutoSelected) {
            setShowFiatPaymentInstructions(true);
          } else {
            setShowFiatTypeOption(true);
          }
        }
        return;
      }

      const emailAddressTag =
        paymentData.shippingName && paymentData.shippingAddress
          ? `${paymentData.shippingName}, ${paymentData.shippingAddress}, ${
              paymentData.shippingUnitNo
                ? `${paymentData.shippingUnitNo}, `
                : ""
            }${paymentData.shippingCity || ""}, ${
              paymentData.shippingState || ""
            }, ${paymentData.shippingPostalCode || ""}, ${
              paymentData.shippingCountry || ""
            }`
          : undefined;
      const productsBySeller: { [pubkey: string]: typeof products } = {};
      for (const p of products) {
        if (!productsBySeller[p.pubkey]) {
          productsBySeller[p.pubkey] = [];
        }
        productsBySeller[p.pubkey]!.push(p);
      }

      pendingOrderEmailRef.current = Object.entries(productsBySeller).map(
        ([sellerPubkey, sellerProducts]) => {
          const sellerProductTitles = sellerProducts
            .map((p: any) => {
              const parts = [p.title || p.productName];
              if (p.selectedSize) parts.push(`Size: ${p.selectedSize}`);
              if (p.selectedVolume) parts.push(`Volume: ${p.selectedVolume}`);
              if (p.selectedWeight) parts.push(`Weight: ${p.selectedWeight}`);
              if (p.selectedVariant)
                parts.push(
                  `${p.variantLabel || "Option"}: ${p.selectedVariant}`
                );
              if (p.selectedBulkOption)
                parts.push(`Bundle: ${p.selectedBulkOption} units`);
              const qty = quantities[p.id];
              if (qty && qty > 1) parts.push(`Qty: ${qty}`);
              return parts.join(" - ");
            })
            .join("; ");
          const sellerPickupSummary = sellerProducts
            .map((p: any) => selectedPickupLocations[p.id])
            .filter(Boolean)
            .join(", ");
          const sellerShipSats = shippingCostsInSats[sellerPubkey] || 0;
          const sellerShipNative = nativeShippingPerSeller[sellerPubkey] || 0;
          const sellerAmountSats =
            (totalCostsInSats[sellerPubkey] || 0) + sellerShipSats;
          const sellerAmountNative =
            !isSatsCart && nativeCostsPerProduct
              ? sellerProducts.reduce(
                  (sum: number, p: any) =>
                    sum + (nativeCostsPerProduct[p.id] || 0),
                  0
                ) + sellerShipNative
              : null;
          const orderCurrency =
            !isSatsCart && cartCurrency ? cartCurrency : "sats";
          const orderAmount =
            sellerAmountNative !== null
              ? String(Math.ceil(sellerAmountNative * 100) / 100)
              : String(sellerAmountSats || price);
          const sellerSubFrequencies = sellerProducts
            .map((p: any) => subscriptionSelections[p.id])
            .filter((s: any) => s?.enabled)
            .map((s: any) => s.frequency);
          const sellerSubFrequency =
            sellerSubFrequencies.length > 0
              ? sellerSubFrequencies[0]
              : undefined;
          const sellerProfileForEmailDonation =
            profileContext.profileData.get(sellerPubkey);
          const isPlatformSeller =
            sellerPubkey === process.env.NEXT_PUBLIC_SELF_SOWN_PK;
          // Multi-seller card carts charge each seller on their OWN processor,
          // so resolve this seller's effective method (stripe vs square) and
          // whether a platform donation applies (Stripe only; Square charges go
          // straight to the seller with no platform fee).
          const sellerProcessor =
            paymentType === "multicard"
              ? sellerCardProcessors[sellerPubkey]?.processor || "stripe"
              : undefined;
          const effectivePaymentMethod =
            paymentType === "multicard"
              ? sellerProcessor!
              : paymentType || "lightning";
          const onPlatformPayment =
            paymentType === "cashu" ||
            paymentType === "nwc" ||
            paymentType === "lightning" ||
            paymentType === "stripe" ||
            (paymentType === "multicard" && sellerProcessor === "stripe");
          const orderAmountNumeric = parseFloat(orderAmount) || 0;
          const emailDonationPercentage =
            !isPlatformSeller && onPlatformPayment
              ? (sellerProfileForEmailDonation?.content?.ss_donation ??
                sellerProfileForEmailDonation?.content?.mm_donation ??
                0)
              : 0;
          const emailDonationAmount =
            emailDonationPercentage > 0 && orderAmountNumeric > 0
              ? Math.ceil((orderAmountNumeric * emailDonationPercentage) / 100)
              : 0;
          return {
            orderId: "",
            productTitle: sellerProductTitles,
            amount: orderAmount,
            currency: orderCurrency,
            paymentMethod: effectivePaymentMethod,
            sellerPubkey,
            buyerName: paymentData.shippingName || undefined,
            shippingAddress: emailAddressTag,
            buyerContact:
              paymentData.contactEmail || paymentData.contactPhone || undefined,
            pickupLocation: sellerPickupSummary || undefined,
            subscriptionFrequency: sellerSubFrequency,
            donationAmount: emailDonationAmount,
            donationPercentage: emailDonationPercentage,
          };
        }
      );

      orderAnalyticsRef.current.method = paymentType || "lightning";
      trackEvent("checkout_started", {
        method: paymentType || "lightning",
        surface: "cart",
      });

      if (paymentType === "cashu") {
        await handleCashuPayment(price, paymentData);
      } else if (paymentType === "nwc") {
        await handleNWCPayment(price, paymentData);
      } else if (paymentType === "stripe") {
        await handleStripePayment(price, paymentData);
      } else if (paymentType === "square") {
        await handleSquarePayment(price, paymentData);
      } else if (paymentType === "multicard") {
        await handleMultiSellerCardPayment(paymentData);
      } else {
        await handleLightningPayment(price, paymentData);
      }
    } catch {
      setFailureText("Payment failed. Please try again.");
      setShowFailureModal(true);
    }
  };

  // Auto-skip the order-type selection screen when there is only one possible
  // path. Buyers should never have to click a button that has no alternative.
  // - Mixed shipping types: only "Mixed delivery" is offered, so auto-pick
  //   "combined" (the downstream pickup-vs-shipping preference is a real
  //   2-option choice and is preserved).
  // - All-Free / All-Added-Cost cart: only shipping is offered, auto-pick it.
  // - All-Pickup cart: only contact is offered, auto-pick it.
  // - Single-type carts of "Free/Pickup" or "Added Cost/Pickup" still
  //   present a genuine 2-option choice (shipping vs pickup) and are
  //   left untouched.
  useEffect(() => {
    if (!showOrderTypeSelection) return;
    if (products.length === 0) return;
    if (uniqueShippingTypes.length === 0) return;
    if (uniqueShippingTypes.length > 1) {
      handleOrderTypeSelection("combined");
      return;
    }
    const st = uniqueShippingTypes[0];
    if (st === "Free/Pickup" || st === "Added Cost/Pickup") return;
    if (st === "Free" || st === "Added Cost") {
      handleOrderTypeSelection("shipping");
    } else {
      handleOrderTypeSelection("contact");
    }
  }, [showOrderTypeSelection, uniqueShippingTypes, products.length]);

  const handleOrderTypeSelection = async (selectedOrderType: string) => {
    setShowOrderTypeSelection(false);

    if (selectedOrderType === "shipping") {
      setFormType("shipping");
      let shippingTotal = 0;
      const updatedTotalCostsInSats: { [productId: string]: number } = {};
      const processedSellers = new Set<string>();

      for (const product of products) {
        const sellerPubkey = product.pubkey;
        if (sellerFreeShippingStatus[sellerPubkey]?.qualifies) {
          updatedTotalCostsInSats[product.id] =
            totalCostsInSats[product.id] || 0;
          continue;
        }
        if (!processedSellers.has(sellerPubkey)) {
          processedSellers.add(sellerPubkey);
          const sellerProducts = products.filter(
            (p) => p.pubkey === sellerPubkey
          );
          if (sellerProducts.length > 1) {
            const { highestShippingProduct } =
              getConsolidatedShippingForSeller(sellerPubkey);
            if (highestShippingProduct) {
              const shippingCostInSats = await convertShippingToSats(
                highestShippingProduct
              );
              shippingTotal += Math.ceil(
                applyShippingDiscount(shippingCostInSats, sellerPubkey)
              );
            }
            sellerProducts.forEach((sp) => {
              updatedTotalCostsInSats[sp.id] = totalCostsInSats[sp.id] || 0;
            });
          } else {
            const eff = getEffectiveSingleProductShipping(product);
            const shippingCostInSats = await convertShippingToSats(
              eff.syntheticProduct
            );
            const productShippingCost = Math.ceil(
              applyShippingDiscount(shippingCostInSats, sellerPubkey)
            );
            shippingTotal += productShippingCost;
            updatedTotalCostsInSats[product.id] =
              (totalCostsInSats[product.id] || 0) + productShippingCost;
          }
        }
      }

      setTotalCost(subtotalCost + shippingTotal);
    } else if (selectedOrderType === "contact") {
      setFormType("contact");
      setIsFormValid(true);
      setTotalCost(subtotalCost);
    } else if (selectedOrderType === "combined") {
      setFormType("combined");
      if (hasMixedShippingWithPickup) {
        setShowFreePickupSelection(true);
      } else {
        let shippingTotal = 0;
        const updatedTotalCostsInSats: { [productId: string]: number } = {};
        const processedSellers = new Set<string>();

        for (const product of products) {
          const sellerPubkey = product.pubkey;
          const productShippingType = shippingTypes[product.id];

          if (sellerFreeShippingStatus[sellerPubkey]?.qualifies) {
            updatedTotalCostsInSats[product.id] =
              totalCostsInSats[product.id] || 0;
            continue;
          }

          if (
            productShippingType === "Added Cost" ||
            productShippingType === "Free"
          ) {
            if (!processedSellers.has(sellerPubkey)) {
              processedSellers.add(sellerPubkey);
              const sellerProducts = products.filter(
                (p) =>
                  p.pubkey === sellerPubkey &&
                  (shippingTypes[p.id] === "Added Cost" ||
                    shippingTypes[p.id] === "Free")
              );
              if (sellerProducts.length > 1) {
                const { highestShippingProduct } =
                  getConsolidatedShippingForSeller(sellerPubkey);
                if (highestShippingProduct) {
                  const shippingCostInSats = await convertShippingToSats(
                    highestShippingProduct
                  );
                  shippingTotal += Math.ceil(
                    applyShippingDiscount(shippingCostInSats, sellerPubkey)
                  );
                }
                sellerProducts.forEach((sp) => {
                  updatedTotalCostsInSats[sp.id] = totalCostsInSats[sp.id] || 0;
                });
              } else {
                const eff = getEffectiveSingleProductShipping(product);
                const shippingCostInSats = await convertShippingToSats(
                  eff.syntheticProduct
                );
                const productShippingCost = Math.ceil(
                  applyShippingDiscount(shippingCostInSats, sellerPubkey)
                );
                shippingTotal += productShippingCost;
                updatedTotalCostsInSats[product.id] =
                  (totalCostsInSats[product.id] || 0) + productShippingCost;
              }
            }
          } else {
            updatedTotalCostsInSats[product.id] =
              totalCostsInSats[product.id] || 0;
          }
        }

        setTotalCost(subtotalCost + shippingTotal);
      }
    }
  };

  // Reactively recompute totalCost (sats) whenever inputs that affect the
  // shipping math change AFTER the buyer has already picked an order type.
  // handleOrderTypeSelection runs once on click and sets totalCost; without
  // this effect, applying/changing a shipping discount code after that point
  // would leave totalCost stale and the buyer would be charged the
  // un-discounted shipping. Mirrors the per-seller logic in
  // handleOrderTypeSelection — consolidated shipping, free-shipping
  // threshold, and applyShippingDiscount in the same order.
  useEffect(() => {
    let cancelled = false;
    const recompute = async () => {
      if (formType !== "shipping" && formType !== "combined") {
        if (!cancelled) {
          setTotalCost(subtotalCost);
          setShippingCostsInSats({});
        }
        return;
      }
      let shippingTotal = 0;
      const shipPerSeller: Record<string, number> = {};
      const processedSellers = new Set<string>();
      // In a combined cart, shipping is only charged when the buyer chose the
      // "shipping" preference; switching to pickup ("contact") must drop all
      // shipping. This mirrors the fiat `nativeTotalCost` effect's
      // `shippingPickupPreference === "shipping"` guard so the sats total never
      // diverges from the card total on the pickup-vs-shipping axis.
      const includeShipping =
        formType === "shipping" ||
        (formType === "combined" && shippingPickupPreference === "shipping");
      for (const product of products) {
        if (!includeShipping) break;
        const sellerPubkey = product.pubkey;
        if (sellerFreeShippingStatus[sellerPubkey]?.qualifies) continue;
        if (formType === "combined") {
          const st = shippingTypes[product.id];
          if (st !== "Added Cost" && st !== "Free") continue;
        }
        if (processedSellers.has(sellerPubkey)) continue;
        processedSellers.add(sellerPubkey);
        const sellerProducts = products.filter(
          (p) =>
            p.pubkey === sellerPubkey &&
            (formType !== "combined" ||
              shippingTypes[p.id] === "Added Cost" ||
              shippingTypes[p.id] === "Free")
        );
        if (sellerProducts.length > 1) {
          const { highestShippingProduct } =
            getConsolidatedShippingForSeller(sellerPubkey);
          if (highestShippingProduct) {
            const shippingCostInSats = await convertShippingToSats(
              highestShippingProduct
            );
            const discountedShip = Math.ceil(
              applyShippingDiscount(shippingCostInSats, sellerPubkey)
            );
            shippingTotal += discountedShip;
            shipPerSeller[sellerPubkey] = discountedShip;
          }
        } else if (sellerProducts.length === 1) {
          const eff = getEffectiveSingleProductShipping(sellerProducts[0]!);
          const shippingCostInSats = await convertShippingToSats(
            eff.syntheticProduct
          );
          // eff.syntheticProduct.shippingCost already encodes quantity (static
          // path multiplies by qty; live rates are per-shipment), so do NOT
          // multiply by quantity again here or shipping is charged qty².
          const discountedShip = Math.ceil(
            applyShippingDiscount(shippingCostInSats, sellerPubkey)
          );
          shippingTotal += discountedShip;
          shipPerSeller[sellerPubkey] = discountedShip;
        }
      }
      if (!cancelled) {
        setTotalCost(subtotalCost + shippingTotal);
        setShippingCostsInSats(shipPerSeller);
      }
    };
    recompute();
    return () => {
      cancelled = true;
    };
  }, [
    appliedShippingDiscounts,
    formType,
    shippingPickupPreference,
    subtotalCost,
    products,
    quantities,
    shippingTypes,
    sellerFreeShippingStatus,
    liveShippingBySeller,
  ]);

  const handleNWCError = (error: any) => {
    console.error("NWC Payment failed:", error);
    let message = "Payment failed. Please try again.";
    if (error && typeof error === "object" && "code" in error) {
      switch (error.code) {
        case "INSUFFICIENT_BALANCE":
          message = "Payment failed: Insufficient balance in your wallet.";
          break;
        case "QUOTA_EXCEEDED":
          message =
            "Payment failed: Your wallet's spending quota has been exceeded.";
          break;
        case "PAYMENT_FAILED":
          message =
            "The payment failed. Please check your wallet and try again.";
          break;
        case "RATE_LIMITED":
          message =
            "You are sending payments too quickly. Please wait a moment.";
          break;
        default:
          message = error.message || "An unknown wallet error occurred.";
      }
    } else if (error instanceof Error) {
      message = error.message;
    }
    setFailureText(`NWC Error: ${message}`);
    setShowFailureModal(true);
  };

  const handleNWCPayment = async (convertedPrice: number, data: any) => {
    setIsNwcLoading(true);
    let nwc: NostrWebLNProvider | null = null;

    try {
      validatePaymentData(convertedPrice, data);

      // Direct seller-LNURL path (NWC, single-seller carts only): the
      // wallet returns a preimage we can validate against the invoice, so
      // LUD-21 verify support isn't needed. Failures before the payment
      // attempt fall through to the mint flow; failures after it surface
      // via handleNWCError (the wallet may have actually paid, so falling
      // back would risk a double charge).
      const directLud16 = getDirectCartLud16();
      if (isDirectLightningCandidate(directLud16)) {
        const direct = await requestDirectLightningInvoice(
          directLud16,
          convertedPrice,
          { requireVerify: false }
        );
        if (direct) {
          const { nwcString: directNwcString } = getLocalStorageData();
          if (!directNwcString) throw new Error("NWC connection not found.");
          nwc = new NostrWebLNProvider({
            nostrWalletConnectUrl: directNwcString,
          });
          await nwc.enable();
          const response = await nwc.sendPayment(direct.invoice.paymentRequest);
          const preimage = response?.preimage;
          if (!preimage || !direct.invoice.validatePreimage(preimage)) {
            throw new Error(
              "Your wallet returned an invalid payment preimage. Please check your wallet before retrying."
            );
          }
          await sendDirectCartLightningOrderMessages(
            direct.lnurl,
            data,
            preimage
          );
          finalizeDirectCartLightningSuccess();
          return;
        }
      }

      const wallet = new CashuWallet(new CashuMint(mints[0]!));
      await wallet.loadMint();
      const { request: pr, quote: hash } =
        await wallet.createMintQuoteBolt11(convertedPrice);
      recordPendingMintQuote({
        quoteId: hash,
        mintUrl: mints[0]!,
        amount: convertedPrice,
        invoice: pr,
      });

      const { nwcString } = getLocalStorageData();
      if (!nwcString) throw new Error("NWC connection not found.");

      nwc = new NostrWebLNProvider({ nostrWalletConnectUrl: nwcString });
      await nwc.enable();

      await nwc.sendPayment(pr);
      await invoiceHasBeenPaid(wallet, convertedPrice, hash, data);
    } catch (error: any) {
      handleNWCError(error);
    } finally {
      nwc?.close();
      setIsNwcLoading(false);
    }
  };

  const handleStripePayment = async (convertedPrice: number, data: any) => {
    try {
      validatePaymentData(convertedPrice, data);

      const orderId = uuidv4();

      if (pendingOrderEmailRef.current) {
        pendingOrderEmailRef.current.forEach((entry) => {
          if (!entry.orderId) entry.orderId = orderId;
        });
      }

      const productTitles = products
        .map((p: any) => p.title || p.productName)
        .join(", ");

      // Use the discounted Stripe-method totals (matches what's shown on the
      // "Pay with Card" button) so the buyer is charged exactly the price
      // they see. Falling back to the un-discounted nativeTotalCost would
      // double-charge the discount or under/over-charge the merchant.
      const stripeAmount =
        stripeCosts.nativeTotal !== null && cartCurrency
          ? stripeCosts.nativeTotal
          : stripeCosts.satsTotal;
      const stripeCurrency =
        stripeCosts.nativeTotal !== null && cartCurrency
          ? cartCurrency
          : "sats";

      const isMultiMerchant = !isSingleSeller && allSellersHaveStripe;

      // Fail closed: a single-seller card charge is derived from the
      // FX-converted `nativeTotalCost`. If that conversion fell back to a raw/0
      // amount during a rate-feed outage, block the charge rather than silently
      // under/over-charging — the buyer is told to retry or use another method.
      // Multi-merchant charges below are summed per-seller in each seller's own
      // native currency (no cross-FX), so they are intentionally exempt.
      if (!isMultiMerchant && !isSatsCart && cartCurrency && chargeFxFailed) {
        throw new ExchangeRateError();
      }

      if (hasActiveSubscription) {
        const shippingAddressObj =
          data.shippingName && data.shippingAddress
            ? {
                name: data.shippingName,
                address: data.shippingAddress,
                unit: data.shippingUnitNo || "",
                city: data.shippingCity || "",
                state: data.shippingState || "",
                postalCode: data.shippingPostalCode || "",
                country: data.shippingCountry || "",
              }
            : undefined;

        const cartItems = products.map((product) => {
          const sel = subscriptionSelections[product.id];
          const basePrice =
            product.bulkPrice !== undefined
              ? product.bulkPrice
              : product.weightPrice !== undefined
                ? product.weightPrice
                : product.volumePrice !== undefined
                  ? product.volumePrice
                  : product.price;
          const qty = quantities[product.id] || 1;

          return {
            productTitle: product.title,
            productEventId: `30402:${product.pubkey}:${product.d}`,
            amount: basePrice * qty,
            currency: product.currency,
            quantity: qty,
            isSubscription: !!(sel && sel.enabled),
            frequency: sel?.enabled ? sel.frequency : undefined,
            discountPercent: appliedDiscounts[product.pubkey] || 0,
            subscriptionDiscount: sel?.enabled
              ? product.subscriptionDiscount || 0
              : 0,
            sellerPubkey: product.pubkey,
            variantInfo:
              product.selectedSize ||
              product.selectedVolume ||
              product.selectedWeight ||
              product.selectedVariant ||
              product.selectedBulkOption
                ? {
                    size: product.selectedSize || undefined,
                    volume: product.selectedVolume || undefined,
                    weight: product.selectedWeight || undefined,
                    selectedVariant: product.selectedVariant || undefined,
                    variantLabel: product.variantLabel || undefined,
                    bulk: product.selectedBulkOption || undefined,
                  }
                : undefined,
          };
        });

        const response = await fetch("/api/stripe/create-cart-subscription", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            // Stable per cart state (see subscriptionAttemptNonceRef):
            // submit retries replay the same server-side attempt.
            attemptNonce: (subscriptionAttemptNonceRef.current ||=
              crypto.randomUUID()),
            items: cartItems,
            customerEmail: buyerEmail,
            sellerPubkey: isSingleSeller
              ? singleSellerPubkey || products[0]?.pubkey || ""
              : undefined,
            buyerPubkey: userPubkey || null,
            shippingAddress: shippingAddressObj,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          const err = new Error(
            errorData.details || "Failed to create cart subscription"
          );
          if (errorData.code)
            (err as Error & { code?: string }).code = errorData.code;
          throw err;
        }

        const respData = await response.json();

        setStripeSubscriptionId(respData.subscriptionId);
        setStripeClientSecret(respData.clientSecret);
        setStripePaymentIntentId(null);
        setStripeConnectedAccountForForm(
          respData.isMultiMerchant
            ? null
            : respData.connectedAccountId || sellerConnectedAccountId || null
        );
        if (respData.isMultiMerchant) {
          setMultiMerchantTransferGroup(respData.transferGroup);
          setMultiMerchantSellerSplits(respData.sellerSplits);
        }
        setPendingStripeData(data);
        setShowInvoiceCard(true);
        setStripeTimeoutSeconds(STRIPE_TIMEOUT_SECONDS);
        setHasTimedOut(false);
      } else {
        const sellerSplitsPayload = isMultiMerchant
          ? uniqueSellerPubkeys.map((pubkey) => {
              const sellerProducts = products.filter(
                (p) => p.pubkey === pubkey
              );
              const sellerCurrency = sellerProducts[0]?.currency || "usd";
              const sellerCurrencyLower = sellerCurrency.toLowerCase();
              const sellerIsZeroDecimal =
                isSatsCurrency(sellerCurrencyLower) ||
                ZERO_DECIMAL_CURRENCIES.has(sellerCurrencyLower);
              // Sum each line in the seller's native currency, ceiling each
              // line to the seller-currency smallest unit. Then ceil the
              // shipping. The per-seller smallest-unit total is the single
              // source of truth: the API sums these to compute the buyer
              // charge, so the buyer is never billed less than the merchants
              // expect to receive in aggregate.
              let sellerSmallest = 0;
              for (const p of sellerProducts) {
                const price =
                  p.bulkPrice !== undefined
                    ? p.bulkPrice
                    : p.weightPrice !== undefined
                      ? p.weightPrice
                      : p.volumePrice !== undefined
                        ? p.volumePrice
                        : p.price;
                const qty = quantities[p.id] || 1;
                const discount = appliedDiscounts[p.pubkey] || 0;
                const discountedPrice =
                  discount > 0 ? price * (1 - discount / 100) : price;
                const lineNative = discountedPrice * qty;
                sellerSmallest += sellerIsZeroDecimal
                  ? Math.ceil(lineNative)
                  : Math.ceil(lineNative * 100);
              }
              const { highestShippingCost } =
                getConsolidatedShippingForSeller(pubkey);
              // Apply per-seller shipping discount (free / % / fixed) before
              // converting to Stripe's smallest-unit so the buyer is charged
              // the discounted amount.
              const discountedSellerShipping = applyShippingDiscount(
                highestShippingCost,
                pubkey
              );
              if (discountedSellerShipping > 0) {
                sellerSmallest += sellerIsZeroDecimal
                  ? Math.ceil(discountedSellerShipping)
                  : Math.ceil(discountedSellerShipping * 100);
              }
              const aff = affiliateMetaBySeller[pubkey];
              let affiliateRebateSmallest: number | undefined;
              if (aff) {
                if (aff.rebateType === "percent") {
                  affiliateRebateSmallest = Math.floor(
                    (sellerSmallest * aff.rebateValue) / 100
                  );
                } else {
                  affiliateRebateSmallest = sellerIsZeroDecimal
                    ? Math.floor(aff.rebateValue)
                    : Math.floor(aff.rebateValue * 100);
                }
              }
              return {
                sellerPubkey: pubkey,
                amountSmallest: sellerSmallest,
                currency: sellerCurrency,
                ...(aff
                  ? {
                      affiliateId: aff.affiliateId,
                      affiliateCodeId: aff.codeId,
                      affiliateCode: aff.code,
                      affiliateRebateSmallest,
                    }
                  : {}),
              };
            })
          : undefined;

        const singleSellerAffiliate =
          !isMultiMerchant && singleSellerPubkey
            ? affiliateMetaBySeller[singleSellerPubkey]
            : undefined;

        const response = await fetch("/api/stripe/create-payment-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: stripeAmount,
            currency: stripeCurrency,
            customerEmail:
              buyerEmail ||
              (userPubkey
                ? `${userPubkey.substring(0, 8)}@nostr.com`
                : `guest-${orderId.substring(0, 8)}@nostr.com`),
            productTitle: `Cart Order: ${productTitles}`,
            metadata: {
              orderId,
              productId: products.map((p) => p.id).join(","),
              sellerPubkey: singleSellerPubkey || uniqueSellerPubkeys.join(","),
              buyerPubkey: userPubkey || "",
              productTitle: productTitles,
              isCart: "true",
            },
            sellerSplits: sellerSplitsPayload,
            // Checkout-time shipping binding the server persists against the
            // verified PaymentIntent id (auto-label purchase derives the
            // order/product/destination from it, never from the post-payment
            // request body). One entry per seller being charged.
            shippingContexts: buildShippingCheckoutContexts(
              data,
              orderId,
              products,
              isMultiMerchant ? uniqueSellerPubkeys : [singleSellerPubkey]
            ),
            ...(salesTaxSmallest > 0 && {
              salesTaxSmallest,
              taxCalculationId: taxCalculationId || undefined,
            }),
            ...(singleSellerAffiliate
              ? {
                  affiliateId: singleSellerAffiliate.affiliateId,
                  affiliateCodeId: singleSellerAffiliate.codeId,
                  affiliateCode: singleSellerAffiliate.code,
                  affiliateRebateSmallest:
                    singleSellerAffiliate.rebateType === "percent"
                      ? Math.floor(
                          (stripeAmount * singleSellerAffiliate.rebateValue) /
                            100
                        )
                      : Math.floor(singleSellerAffiliate.rebateValue * 100),
                }
              : {}),
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          const err = new Error(
            errorData.details || "Failed to create payment"
          );
          if (errorData.code)
            (err as Error & { code?: string }).code = errorData.code;
          throw err;
        }

        const respData = await response.json();

        setStripeClientSecret(respData.clientSecret);
        setStripePaymentIntentId(respData.paymentIntentId);
        setStripeConnectedAccountForForm(
          respData.isMultiMerchant
            ? null
            : respData.connectedAccountId || sellerConnectedAccountId || null
        );
        if (respData.isMultiMerchant) {
          setMultiMerchantTransferGroup(respData.transferGroup);
          setMultiMerchantSellerSplits(respData.sellerSplits);
        }
        setPendingStripeData(data);
        setShowInvoiceCard(true);
        setStripeTimeoutSeconds(STRIPE_TIMEOUT_SECONDS);
        setHasTimedOut(false);
      }
    } catch (error) {
      console.error("Stripe payment error:", error);
      if (setInvoiceGenerationFailed) {
        setInvoiceGenerationFailed(true);
      }
      setShowInvoiceCard(false);
      if (isExchangeRateError(error)) {
        setFailureText(EXCHANGE_RATE_BUYER_MESSAGE);
      } else {
        const detail = error instanceof Error ? error.message : "Unknown error";
        setFailureText(`Card payment setup failed: ${detail}`);
      }
      setShowFailureModal(true);
    }
  };

  const handleSquarePayment = async (convertedPrice: number, data: any) => {
    try {
      validatePaymentData(convertedPrice, data);

      if (!isSingleSeller || !singleSellerPubkey || !squareSellerStatus) {
        throw new Error(
          "Square checkout is only available for single-seller carts."
        );
      }

      // Use the discounted card totals (same basis as Stripe) so the buyer is
      // charged exactly what the "Pay with Card" button shows.
      const squareAmount =
        stripeCosts.nativeTotal !== null && cartCurrency
          ? stripeCosts.nativeTotal
          : stripeCosts.satsTotal;
      const squareCurrency =
        stripeCosts.nativeTotal !== null && cartCurrency
          ? cartCurrency
          : "sats";

      // Fail closed on an FX-feed outage — the single-seller card charge is
      // derived from the FX-converted native total (matches the Stripe path).
      if (!isSatsCart && cartCurrency && chargeFxFailed) {
        throw new ExchangeRateError();
      }

      const orderId = uuidv4();
      if (pendingOrderEmailRef.current) {
        pendingOrderEmailRef.current.forEach((entry) => {
          if (!entry.orderId) entry.orderId = orderId;
        });
      }

      const productTitles = products
        .map((p: any) => p.title || p.productName)
        .join(", ");

      // Square has no pre-created intent; the embedded Web Payments SDK form
      // tokenizes the card and POSTs the charge to /api/square/create-payment,
      // then calls back into handleCardPaymentSuccess.
      setSquareCheckout({
        sellerPubkey: singleSellerPubkey,
        amount: squareAmount,
        currency: squareCurrency,
        productTitle: `Cart Order: ${productTitles}`,
        applicationId: squareSellerStatus.applicationId,
        locationId: squareSellerStatus.locationId,
        environment: squareSellerStatus.environment,
        countryCode: squareSellerStatus.countryCode,
        metadata: {
          orderId,
          productId: products.map((p) => p.id).join(","),
          sellerPubkey: singleSellerPubkey,
          buyerPubkey: userPubkey || "",
          productTitle: productTitles,
          isCart: "true",
        },
        // Checkout-time shipping binding the server persists against the
        // verified Square payment id (see the Stripe path above).
        shippingContext: buildShippingCheckoutContexts(
          data,
          orderId,
          products,
          [singleSellerPubkey]
        )?.[0],
      });
      setPendingStripeData(data);
      setShowInvoiceCard(true);
    } catch (error) {
      console.error("Square payment error:", error);
      if (setInvoiceGenerationFailed) {
        setInvoiceGenerationFailed(true);
      }
      setShowInvoiceCard(false);
      if (isExchangeRateError(error)) {
        setFailureText(EXCHANGE_RATE_BUYER_MESSAGE);
      } else {
        const detail = error instanceof Error ? error.message : "Unknown error";
        setFailureText(`Card payment setup failed: ${detail}`);
      }
      setShowFailureModal(true);
    }
  };

  // Configure the invoice card for one step of the multi-seller card sequence:
  // show that seller's card form, charging on their OWN account. Square sellers
  // get an embedded Web Payments form; Stripe sellers get a freshly created
  // single-seller direct-charge PaymentIntent. Clears the other processor's
  // state so only one form is mounted at a time.
  const configureMultiCardStep = async (
    index: number,
    queue: { pubkey: string; processor: "stripe" | "square" }[],
    data: any
  ) => {
    const step = queue[index];
    if (!step) return;
    const proc = sellerCardProcessors[step.pubkey];
    const { amount, currency } = getSellerCardCharge(step.pubkey);
    const sellerProducts = products.filter((p) => p.pubkey === step.pubkey);
    const sellerProductTitles = sellerProducts
      .map((p: any) => p.title || p.productName)
      .join(", ");
    const metadata = {
      orderId: multiCardOrderIdRef.current,
      productId: sellerProducts.map((p) => p.id).join(","),
      sellerPubkey: step.pubkey,
      buyerPubkey: userPubkey || "",
      productTitle: sellerProductTitles,
      isCart: "true",
    };

    if (step.processor === "square") {
      if (!proc?.square) {
        throw new Error("Square is not available for one of the sellers.");
      }
      setStripeClientSecret(null);
      setStripePaymentIntentId(null);
      setStripeConnectedAccountForForm(null);
      setSquareCheckout({
        sellerPubkey: step.pubkey,
        amount,
        currency,
        productTitle: `Cart Order: ${sellerProductTitles}`,
        applicationId: proc.square.applicationId,
        locationId: proc.square.locationId,
        environment: proc.square.environment,
        countryCode: proc.square.countryCode,
        metadata,
        // Checkout-time shipping binding (see the single-seller path above).
        shippingContext: buildShippingCheckoutContexts(
          data,
          multiCardOrderIdRef.current,
          products,
          [step.pubkey]
        )?.[0],
      });
      setMultiCardIndex(index);
      setShowInvoiceCard(true);
      return;
    }

    // Stripe seller: create a single-seller DIRECT-charge PaymentIntent on the
    // seller's own connected account (no sellerSplits → no multi-merchant
    // transfer group; donation handled server-side via resolveDonationCut).
    const response = await fetch("/api/stripe/create-payment-intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount,
        currency,
        customerEmail:
          buyerEmail ||
          (userPubkey
            ? `${userPubkey.substring(0, 8)}@nostr.com`
            : `guest-${multiCardOrderIdRef.current.substring(0, 8)}@nostr.com`),
        productTitle: `Cart Order: ${sellerProductTitles}`,
        metadata,
        // Checkout-time shipping binding (see the single-seller path above).
        shippingContexts: buildShippingCheckoutContexts(
          data,
          multiCardOrderIdRef.current,
          products,
          [step.pubkey]
        ),
      }),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const err = new Error(errorData.details || "Failed to create payment");
      if (errorData.code)
        (err as Error & { code?: string }).code = errorData.code;
      throw err;
    }
    const respData = await response.json();
    setSquareCheckout(null);
    setStripeClientSecret(respData.clientSecret);
    setStripePaymentIntentId(respData.paymentIntentId);
    setStripeConnectedAccountForForm(respData.connectedAccountId || null);
    setStripeTimeoutSeconds(STRIPE_TIMEOUT_SECONDS);
    setHasTimedOut(false);
    setMultiCardIndex(index);
    setShowInvoiceCard(true);
  };

  // Entry point for a multi-seller cart that includes a Square seller. Each
  // seller is charged separately on their own account, one card-entry step at a
  // time. Generates the shared order id, builds the email entries, and starts
  // the queue — skipping any seller already paid in a prior (cancelled) attempt
  // so a resubmit never double-charges.
  const handleMultiSellerCardPayment = async (data: any) => {
    try {
      validatePaymentData(1, data);

      // Reuse the order id from a prior partial attempt so per-step DMs,
      // emails, and buyer receipts all line up under one order.
      multiCardOrderIdRef.current = resolveMultiCardOrderId(
        multiCardOrderIdRef.current,
        uuidv4
      );
      const orderId = multiCardOrderIdRef.current;
      if (pendingOrderEmailRef.current) {
        pendingOrderEmailRef.current.forEach((entry) => {
          if (!entry.orderId) entry.orderId = orderId;
        });
      }

      // Build the queue from sellers NOT already charged in a prior attempt.
      const queue = buildMultiCardQueue(
        uniqueSellerPubkeys,
        sellerCardProcessors,
        multiCardResultsRef.current
      );

      setPendingStripeData(data);

      if (queue.length === 0) {
        // Everything already paid (resubmit after all steps succeeded) — just
        // finalize emails/receipts/confirm state.
        await handleCardPaymentSuccess({
          processor: "stripe",
          paymentId: "",
          sellerPayments: multiCardResultsRef.current,
          skipSellerEffects: true,
          orderIdOverride: orderId,
        });
        return;
      }

      setMultiCardQueue(queue);
      await configureMultiCardStep(0, queue, data);
    } catch (error) {
      console.error("Multi-seller card payment error:", error);
      if (setInvoiceGenerationFailed) {
        setInvoiceGenerationFailed(true);
      }
      setShowInvoiceCard(false);
      if (isExchangeRateError(error)) {
        setFailureText(EXCHANGE_RATE_BUYER_MESSAGE);
      } else {
        const detail = error instanceof Error ? error.message : "Unknown error";
        setFailureText(`Card payment setup failed: ${detail}`);
      }
      setShowFailureModal(true);
    }
  };

  // Called when one seller's card charge in the multi-seller sequence succeeds.
  // Records the verified payment, then (via runMultiCardStepAdvance) notifies
  // that seller FIRST — their order DMs + auto-ship AND their order-confirmation
  // email (plus the buyer's per-purchase copy) — before advancing to the next
  // seller or finalizing, so a paid seller is always notified even if the buyer
  // abandons a later step or the next seller's card form fails to load.
  const onMultiCardStepSuccess = async (paymentId: string) => {
    const queue = multiCardQueue;
    if (!queue) return;
    const index = multiCardIndex;
    const step = queue[index];
    if (!step) return;

    multiCardResultsRef.current[step.pubkey] = {
      processor: step.processor,
      paymentId,
    };

    const data = pendingStripeData;
    const addressTag =
      data?.shippingName && data?.shippingAddress
        ? data.shippingUnitNo
          ? `${data.shippingName}, ${data.shippingAddress}, ${data.shippingUnitNo}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
          : `${data.shippingName}, ${data.shippingAddress}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
        : undefined;

    const sellerProducts = products.filter((p) => p.pubkey === step.pubkey);

    await runMultiCardStepAdvance({
      index,
      queueLength: queue.length,
      notifyPaidSeller: async () => {
        try {
          await sendSellerCardOrderEffects(step.pubkey, sellerProducts, {
            processor: step.processor,
            paymentId,
            orderId: multiCardOrderIdRef.current,
            data,
            addressTag,
            subscriptionLabel: "",
          });
        } catch (e) {
          console.warn("Per-seller order effects failed:", e);
        }
        // Email this paid seller their order confirmation (and the buyer's
        // per-purchase copy) inline. Stripe pins the verified PaymentIntent
        // (server-re-verifiable for the seller's authenticated-domain
        // confirmation); Square has no such reference, so it's left unset.
        sendOrderEmailForPaidSeller(
          step.pubkey,
          step.processor === "stripe" ? paymentId : undefined
        );
      },
      configureNextStep: () => configureMultiCardStep(index + 1, queue, data),
      onAdvanceError: (error) => {
        console.error("Failed to set up next seller's card form:", error);
        const detail = error instanceof Error ? error.message : "Unknown error";
        setFailureText(multiCardAdvanceFailureMessage(detail));
        setShowFailureModal(true);
      },
      finalizeOrder: async () => {
        // Last seller paid — finalize the whole order (buyer receipts,
        // inventory, order summary, confirm state). Seller DMs AND order emails
        // already fired per-step, so the finalize flush skips emails.
        setMultiCardQueue(null);
        await handleCardPaymentSuccess({
          processor: "stripe",
          paymentId,
          sellerPayments: multiCardResultsRef.current,
          skipSellerEffects: true,
          orderIdOverride: multiCardOrderIdRef.current,
        });
      },
    });
  };

  // Per-seller order side-effects for a card payment: the seller's order DM,
  // the fire-and-forget auto-ship label purchase (on the seller's own Shippo
  // account), and one order DM per product. Shared by the single-charge path
  // (`handleCardPaymentSuccess`) and the multi-seller sequential path, where it
  // fires incrementally as each seller is charged on their own account so a
  // paid seller is always notified even if the buyer abandons later steps.
  const sendSellerCardOrderEffects = async (
    sellerPk: string,
    sellerProducts: typeof products,
    ctx: {
      processor: "stripe" | "square";
      paymentId: string;
      orderId: string;
      data: any;
      addressTag?: string;
      subscriptionLabel: string;
      // Order-level sales tax is single-seller Stripe only; pass a shared
      // mutable flag so it's attributed to exactly one DM line. Omit (the
      // multi-seller path) to never attach tax.
      taxState?: { attributed: boolean };
    }
  ) => {
    const isStripe = ctx.processor === "stripe";
    const paymentIntentId = ctx.paymentId;
    const { orderId, data, addressTag, subscriptionLabel } = ctx;

    const sellerProductTitles = sellerProducts
      .map((p: any) => p.title || p.productName)
      .join(", ");

    const paymentMessage =
      "You have received a " +
      (isStripe ? "Stripe" : "Square") +
      " card payment from " +
      (userNPub || "a guest buyer") +
      " for your cart order (" +
      sellerProductTitles +
      ")" +
      subscriptionLabel +
      " on Self-sown! Check your " +
      (isStripe ? "Stripe" : "Square") +
      " account for the payment.";

    // Fire-and-forget automatic shipping-label purchase on the seller's own
    // Shippo account (card path, US destinations only). The server re-verifies
    // the payment (Stripe PaymentIntent or Square payment) and derives the
    // order, product, and destination from the checkout-time binding recorded
    // when the payment was CREATED — this POST carries only the payment id and
    // seller, so nothing the buyer sends here can redirect the seller-billed
    // label. The per-(seller, order) claim dedups concurrent line POSTs, so
    // one label is bought per seller.
    const autoShipCountry = (data.shippingCountry || "").trim().toUpperCase();
    const autoShipIsUs =
      autoShipCountry === "US" ||
      autoShipCountry === "USA" ||
      autoShipCountry === "UNITED STATES";
    const autoShipLineProduct = sellerProducts[0];
    if (
      autoShipIsUs &&
      autoShipLineProduct &&
      data.shippingName &&
      data.shippingAddress &&
      data.shippingCity &&
      data.shippingState &&
      data.shippingPostalCode
    ) {
      const autoShipUrl = isStripe
        ? "/api/shipping/auto-purchase"
        : "/api/shipping/auto-purchase-square";
      const autoShipBody = isStripe
        ? { paymentIntentId, sellerPubkey: sellerPk }
        : { squarePaymentId: paymentIntentId, sellerPubkey: sellerPk };
      fetch(autoShipUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(autoShipBody),
      }).catch((e) => console.warn("Auto label purchase request failed:", e));
    }

    for (const product of sellerProducts) {
      const sel = subscriptionSelections[product.id];
      const subInfo =
        sel?.enabled && stripeSubscriptionId
          ? {
              enabled: true,
              frequency: sel.frequency,
              stripeSubscriptionId: stripeSubscriptionId,
            }
          : undefined;

      // The native and sats branches must be gated by the same condition,
      // otherwise we can pick the sats value (from totalCostsInSats) while
      // still tagging it as the cart's native currency (e.g. USD) — which
      // renders as ~1500x the actual amount in the orders dashboard. We
      // also intentionally do NOT fall back to product.price, because for
      // a product priced in a currency that differs from the cart's
      // native currency, product.price would be in the wrong unit.
      const nativeAmt = nativeCostsPerProduct?.[product.id];
      const useNativeForMsg =
        !isSatsCart &&
        !!cartCurrency &&
        typeof nativeAmt === "number" &&
        nativeAmt > 0;
      const productAmount = useNativeForMsg
        ? nativeAmt
        : totalCostsInSats[product.id] || totalCostsInSats[product.pubkey] || 0;
      const productCurrency = useNativeForMsg
        ? (cartCurrency as string)
        : "sats";

      // Fold the seller's discounted shipping into the REPORTED amount only
      // (attributed to the first product so multi-product sellers don't
      // double-count). The card charge and donation base are unchanged.
      const reportShipStripe =
        product === sellerProducts[0]
          ? useNativeForMsg
            ? nativeShippingPerSeller[product.pubkey] || 0
            : shippingCostsInSats[product.pubkey] || 0
          : 0;
      const reportedProductAmount = productAmount + reportShipStripe;

      const sellerProfileForDonation = profileContext.profileData.get(
        product.pubkey
      );
      const stripeDonationPercentage =
        sellerProfileForDonation?.content?.ss_donation ??
        sellerProfileForDonation?.content?.mm_donation ??
        0;
      const stripeDonationAmount =
        stripeDonationPercentage > 0 && productAmount
          ? Math.ceil((productAmount * stripeDonationPercentage) / 100)
          : 0;

      const canTax = !!ctx.taxState && !multiMerchantSellerSplits;
      const taxForDmLine =
        canTax && !ctx.taxState!.attributed && salesTaxNative > 0
          ? salesTaxNative
          : 0;
      if (taxForDmLine > 0) ctx.taxState!.attributed = true;
      const taxCurrencyForDmLine =
        taxForDmLine > 0
          ? salesTaxCurrency || cartCurrency || "USD"
          : undefined;

      await sendPaymentAndContactMessage(
        sellerPk,
        paymentMessage,
        product,
        true,
        false,
        false,
        false,
        orderId,
        ctx.processor,
        paymentIntentId,
        paymentIntentId,
        reportedProductAmount,
        quantities[product.id] || 1,
        undefined,
        addressTag,
        selectedPickupLocations[product.id] || undefined,
        stripeDonationAmount,
        stripeDonationPercentage,
        undefined,
        subInfo,
        productCurrency,
        taxForDmLine || undefined,
        taxCurrencyForDmLine
      );
    }
  };

  const handleCardPaymentSuccess = async ({
    processor,
    paymentId,
    sellerPayments,
    skipSellerEffects,
    orderIdOverride,
  }: {
    processor: "stripe" | "square";
    paymentId: string;
    // Multi-seller card finalize: each seller was charged separately on their
    // own account (Stripe or Square), so per-seller payment refs are resolved
    // from this map instead of the single `processor`/`paymentId`.
    sellerPayments?: Record<
      string,
      { processor: "stripe" | "square"; paymentId: string }
    >;
    // Multi-seller card: per-seller order DMs + auto-ship already fired
    // incrementally as each seller was charged, so skip the seller loop here
    // (this finalize only flushes emails, buyer receipts, and confirm state).
    skipSellerEffects?: boolean;
    // Multi-seller card: reuse the single order id shared across every seller's
    // per-step DMs so emails/receipts line up.
    orderIdOverride?: string;
  }) => {
    const data = pendingStripeData;
    if (!data) return;

    const isStripe = processor === "stripe";
    // Reused as the order's payment reference across DMs/emails. For Stripe this
    // is the PaymentIntent id (server-re-verifiable for custom-domain confirms,
    // tax, transfers); for Square it's the Square payment id. Both are
    // server-re-verifiable (Stripe via the PaymentIntent, Square via the payment
    // id on the seller's own account), so the auto-label path runs for both;
    // tax/transfer/custom-domain-confirm paths remain Stripe-only and are gated
    // on `isStripe`.
    const paymentIntentId = paymentId;

    const orderId = orderIdOverride ?? uuidv4();

    if (pendingOrderEmailRef.current) {
      pendingOrderEmailRef.current.forEach((entry) => {
        if (!entry.orderId) entry.orderId = orderId;
        // Pin the verified Stripe payment so the buyer confirmation can use the
        // seller's authenticated domain (card-only; the server re-verifies it).
        // Square has no server-re-verifiable reference, so leave it unset there
        // (the confirmation falls back to the global verified sender). In a
        // multi-seller cart each entry is pinned to its OWN seller's payment.
        const sp = sellerPayments?.[entry.sellerPubkey];
        if (sp) {
          if (sp.processor === "stripe") entry.paymentIntentId = sp.paymentId;
        } else if (isStripe) {
          entry.paymentIntentId = paymentIntentId;
        }
      });
      // Sales tax is order-level; attribute it to the first email entry only so
      // multi-product carts don't repeat the line. Single-seller Stripe only.
      if (
        !multiMerchantSellerSplits &&
        salesTaxNative > 0 &&
        pendingOrderEmailRef.current[0]
      ) {
        pendingOrderEmailRef.current[0].salesTax = salesTaxNative;
      }
    }

    flushPendingOrderEmails({ skipEmails: !!skipSellerEffects });
    setStripePaymentConfirmed(true);

    // Record the Stripe Tax transaction so it shows in the seller's Stripe Tax
    // reports. Single-seller direct charges only; best-effort, never blocks the
    // order.
    if (
      isStripe &&
      !multiMerchantSellerSplits &&
      stripeConnectedAccountForForm &&
      salesTaxSmallest > 0
    ) {
      try {
        await fetch("/api/stripe/record-tax-transaction", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paymentIntentId,
            connectedAccountId: stripeConnectedAccountForForm,
          }),
        });
      } catch (e) {
        console.warn("Failed to record tax transaction:", e);
      }
    }

    const productTitles = products
      .map((p: any) => p.title || p.productName)
      .join(", ");

    const addressTag =
      data.shippingName && data.shippingAddress
        ? data.shippingUnitNo
          ? `${data.shippingName}, ${data.shippingAddress}, ${data.shippingUnitNo}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
          : `${data.shippingName}, ${data.shippingAddress}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
        : undefined;

    // Subscription carts are paid through the subscription's first-invoice
    // PaymentIntent; their seller transfers (recurring AND bundled one-time
    // items) run in the invoice.paid webhook, which derives payouts from the
    // paid invoice lines. Calling process-transfers for them would reject —
    // subscription PIs carry no top-level transfer_group — and surface a
    // false "issue distributing funds" failure modal.
    if (
      isStripe &&
      multiMerchantSellerSplits &&
      multiMerchantTransferGroup &&
      !hasActiveSubscription
    ) {
      try {
        const transferResponse = await fetch("/api/stripe/process-transfers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paymentIntentId,
            sellerSplits: multiMerchantSellerSplits,
            transferGroup: multiMerchantTransferGroup,
          }),
        });
        const transferResult = await transferResponse.json();
        if (!transferResult.success) {
          const failedSellers = (transferResult.results || [])
            .filter((r: any) => r.error)
            .map((r: any) => r.sellerPubkey?.substring(0, 8) + "...")
            .join(", ");
          console.error("Some merchant transfers failed:", failedSellers);
          setFailureText(
            "Your payment was received, but there was an issue distributing funds to some sellers. The platform will resolve this. Your order is confirmed."
          );
          setShowFailureModal(true);
        }
      } catch (e) {
        console.error("Failed to process merchant transfers:", e);
        setFailureText(
          "Your payment was received, but there was an issue distributing funds to sellers. The platform will resolve this. Your order is confirmed."
        );
        setShowFailureModal(true);
      }
    }

    const subscriptionProductNames = products
      .filter((p) => subscriptionSelections[p.id]?.enabled)
      .map((p) => p.title)
      .join(", ");

    const subscriptionLabel = hasActiveSubscription
      ? ` (includes subscriptions: ${subscriptionProductNames})`
      : "";

    const sellerGroupedProducts: Record<string, typeof products> = {};
    for (const product of products) {
      if (!sellerGroupedProducts[product.pubkey]) {
        sellerGroupedProducts[product.pubkey] = [];
      }
      sellerGroupedProducts[product.pubkey]!.push(product);
    }

    // Per-seller order DMs + auto-ship. Skipped on the multi-seller card
    // finalize, where each seller's effects already fired as it was charged
    // (on the seller's own Stripe or Square account).
    if (!skipSellerEffects) {
      // Sales tax is order-level; attribute it to exactly one DM line
      // (single-seller Stripe orders) so it isn't repeated per product/seller.
      const taxState = { attributed: false };
      for (const [sellerPk, sellerProducts] of Object.entries(
        sellerGroupedProducts
      )) {
        await sendSellerCardOrderEffects(sellerPk, sellerProducts, {
          processor,
          paymentId: paymentIntentId,
          orderId,
          data,
          addressTag,
          subscriptionLabel,
          taxState,
        });
      }
    }

    if (hasActiveSubscription) {
      try {
        const existingSummary = sessionStorage.getItem("orderSummary");
        if (existingSummary) {
          const summaryData = JSON.parse(existingSummary);
          summaryData.isSubscription = true;
          sessionStorage.setItem("orderSummary", JSON.stringify(summaryData));
        }
      } catch (e) {
        console.error(
          "Failed to update order summary with subscription info:",
          e
        );
      }
    }

    if (data.additionalInfo) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const additionalMessage =
        "Additional customer information: " + data.additionalInfo;

      for (const sellerPk of uniqueSellerPubkeys) {
        const sellerProduct = products.find((p) => p.pubkey === sellerPk);
        if (sellerProduct) {
          await sendPaymentAndContactMessage(
            sellerPk,
            additionalMessage,
            sellerProduct,
            false,
            false,
            false,
            false,
            orderId
          );
        }
      }
    }

    if (data.shippingName && data.shippingAddress) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const contactMessage = data.shippingUnitNo
        ? "Please ship the products to " +
          data.shippingName +
          " at " +
          data.shippingAddress +
          " " +
          data.shippingUnitNo +
          ", " +
          data.shippingCity +
          ", " +
          data.shippingPostalCode +
          ", " +
          data.shippingState +
          ", " +
          data.shippingCountry +
          "."
        : "Please ship the products to " +
          data.shippingName +
          " at " +
          data.shippingAddress +
          ", " +
          data.shippingCity +
          ", " +
          data.shippingPostalCode +
          ", " +
          data.shippingState +
          ", " +
          data.shippingCountry +
          ".";
      for (const sellerPk of uniqueSellerPubkeys) {
        const sellerProduct = products.find((p) => p.pubkey === sellerPk);
        if (sellerProduct) {
          await sendPaymentAndContactMessage(
            sellerPk,
            contactMessage,
            sellerProduct,
            false,
            false,
            false,
            false,
            orderId,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            addressTag
          );
        }
      }

      await new Promise((resolve) => setTimeout(resolve, 500));
      const sellerNames = uniqueSellerPubkeys
        .map((pk) => nip19.npubEncode(pk))
        .join(", ");
      for (const product of products) {
        // Keep amount and currency tags in the same unit — see the matching
        // comment on the seller-side stripe payment message above.
        const nativeAmt = nativeCostsPerProduct?.[product.id];
        const useNativeForMsg =
          !isSatsCart &&
          !!cartCurrency &&
          typeof nativeAmt === "number" &&
          nativeAmt > 0;
        const productAmount = useNativeForMsg
          ? nativeAmt
          : totalCostsInSats[product.id] ||
            totalCostsInSats[product.pubkey] ||
            0;
        const productCurrency = useNativeForMsg
          ? (cartCurrency as string)
          : "sats";
        const qty = quantities[product.id] || 1;
        const sel = subscriptionSelections[product.id];
        const subInfo =
          sel?.enabled && stripeSubscriptionId
            ? {
                enabled: true,
                frequency: sel.frequency,
                stripeSubscriptionId: stripeSubscriptionId,
              }
            : undefined;
        // Multi-seller carts charge each product's seller on their OWN account
        // (Stripe or Square), so the receipt's "via X" wording and the payment
        // reference must come from that product's seller, not a single global
        // processor.
        const sp = sellerPayments?.[product.pubkey];
        const productProcessor = sp?.processor ?? processor;
        const productPaymentId = sp?.paymentId ?? paymentIntentId;
        const receiptMessage =
          "Your cart order (" +
          productTitles +
          ") was processed successfully via " +
          (productProcessor === "stripe" ? "Stripe" : "Square") +
          ". You should be receiving delivery information from " +
          sellerNames +
          " as soon as they review your order.";
        const sellerProfileForReceiptDonation = profileContext.profileData.get(
          product.pubkey
        );
        const receiptDonationPercentage =
          sellerProfileForReceiptDonation?.content?.ss_donation ??
          sellerProfileForReceiptDonation?.content?.mm_donation ??
          0;
        const receiptDonationAmount =
          receiptDonationPercentage > 0
            ? Math.ceil((productAmount * receiptDonationPercentage) / 100)
            : 0;
        await sendPaymentAndContactMessage(
          userPubkey!,
          receiptMessage,
          product,
          false,
          true,
          false,
          false,
          orderId,
          productProcessor,
          productPaymentId,
          productPaymentId,
          productAmount,
          qty,
          undefined,
          addressTag,
          selectedPickupLocations[product.id] || undefined,
          receiptDonationAmount,
          receiptDonationPercentage,
          undefined,
          subInfo,
          productCurrency
        );
      }
    }

    for (const product of products) {
      await sendInquiryDM(product.pubkey, product.title);
    }

    clearPurchasedFromCart();
    flushPendingOrderEmails({ skipEmails: !!skipSellerEffects });
    setPaymentConfirmed(true);
    setOrderConfirmed(true);
    if (discountCodes) {
      Object.entries(discountCodes).forEach(([pubkey, code]) => {
        if (code && shouldRedeemCodeForSeller(pubkey)) {
          fetch("/api/db/discount-code-used", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, pubkey }),
          }).catch(() => {});
        }
      });
    }
    // NOTE: Stripe referrals are recorded server-side from
    // /api/stripe/process-transfers (and reversed by the webhook on refund)
    // so we deliberately do NOT call recordAffiliateReferrals here. Calling
    // it from the browser would race with the server insert and risk
    // double-counting toward max_uses, and a buyer who closes the tab
    // before this fires would lose attribution.
    if (setInvoiceIsPaid) {
      setInvoiceIsPaid(true);
    }
  };

  const handleFiatPayment = async (convertedPrice: number, data: any) => {
    try {
      validatePaymentData(convertedPrice, data);

      const orderId = uuidv4();

      if (pendingOrderEmailRef.current) {
        pendingOrderEmailRef.current.forEach((entry) => {
          if (!entry.orderId) entry.orderId = orderId;
        });
      }

      const addressTag =
        data.shippingName && data.shippingAddress
          ? data.shippingUnitNo
            ? `${data.shippingName}, ${data.shippingAddress}, ${data.shippingUnitNo}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
            : `${data.shippingName}, ${data.shippingAddress}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
          : undefined;

      const productTitles = products
        .map((p: any) => p.title || p.productName)
        .join(", ");

      const isMultiFiat = !isSingleSeller && sellersWithFiat.length > 0;

      if (isMultiFiat) {
        for (const sellerPubkey of sellersWithFiat) {
          const sellerFiatOption = multiFiatSelections[sellerPubkey] || "";
          const sellerFiatHandle =
            multiFiatOptions[sellerPubkey]?.[sellerFiatOption] || "";
          const sellerProducts = products.filter(
            (p) => p.pubkey === sellerPubkey
          );
          const sellerProductTitles = sellerProducts
            .map((p: any) => p.title || p.productName)
            .join(", ");

          const paymentMessage =
            "You have received an order from " +
            (userNPub || "a guest buyer") +
            " for your cart order (" +
            sellerProductTitles +
            ") on Self-sown! Check your " +
            sellerFiatOption +
            " account for the payment.";

          for (const product of sellerProducts) {
            // Keep amount and currency tags in the same unit — see the
            // matching comment on the stripe payment message above.
            const nativeAmt = nativeCostsPerProduct?.[product.id];
            const useNativeForMsg =
              !isSatsCart &&
              !!cartCurrency &&
              typeof nativeAmt === "number" &&
              nativeAmt > 0;
            const fiatAmount = useNativeForMsg
              ? nativeAmt
              : totalCostsInSats[product.id] ||
                totalCostsInSats[product.pubkey] ||
                0;
            const fiatCurrency = useNativeForMsg
              ? (cartCurrency as string)
              : "sats";
            // Reporting-only: fold the seller's discounted shipping into the
            // amount tag once (first product), leaving fund handling unchanged.
            const reportShipFiat =
              product === sellerProducts[0]
                ? useNativeForMsg
                  ? nativeShippingPerSeller[product.pubkey] || 0
                  : shippingCostsInSats[product.pubkey] || 0
                : 0;
            const reportedFiatAmount = fiatAmount + reportShipFiat;
            await sendPaymentAndContactMessage(
              sellerPubkey,
              paymentMessage,
              product,
              true,
              false,
              false,
              false,
              orderId,
              sellerFiatOption,
              sellerFiatHandle,
              sellerFiatHandle,
              reportedFiatAmount,
              quantities[product.id] || 1,
              undefined,
              addressTag,
              selectedPickupLocations[product.id] || undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              fiatCurrency
            );
          }

          if (data.additionalInfo) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            const additionalMessage =
              "Additional customer information: " + data.additionalInfo;
            await sendPaymentAndContactMessage(
              sellerPubkey,
              additionalMessage,
              sellerProducts[0]!,
              false,
              false,
              false,
              false,
              orderId
            );
          }

          if (data.shippingName && data.shippingAddress) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            const contactMessage = data.shippingUnitNo
              ? "Please ship the products to " +
                data.shippingName +
                " at " +
                data.shippingAddress +
                " " +
                data.shippingUnitNo +
                ", " +
                data.shippingCity +
                ", " +
                data.shippingPostalCode +
                ", " +
                data.shippingState +
                ", " +
                data.shippingCountry +
                "."
              : "Please ship the products to " +
                data.shippingName +
                " at " +
                data.shippingAddress +
                ", " +
                data.shippingCity +
                ", " +
                data.shippingPostalCode +
                ", " +
                data.shippingState +
                ", " +
                data.shippingCountry +
                ".";
            await sendPaymentAndContactMessage(
              sellerPubkey,
              contactMessage,
              sellerProducts[0]!,
              false,
              false,
              false,
              false,
              orderId,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              addressTag
            );

            await new Promise((resolve) => setTimeout(resolve, 500));
            for (const product of sellerProducts) {
              // Keep amount and currency tags in the same unit — see the
              // matching comment on the stripe payment message above.
              const nativeAmt = nativeCostsPerProduct?.[product.id];
              const useNativeForMsg =
                !isSatsCart &&
                !!cartCurrency &&
                typeof nativeAmt === "number" &&
                nativeAmt > 0;
              const productAmount = useNativeForMsg
                ? nativeAmt
                : totalCostsInSats[product.id] ||
                  totalCostsInSats[product.pubkey] ||
                  0;
              const productCurrency = useNativeForMsg
                ? (cartCurrency as string)
                : "sats";
              const qty = quantities[product.id] || 1;
              const receiptMessage =
                "Your cart order (" +
                sellerProductTitles +
                ") was processed successfully via " +
                sellerFiatOption +
                ". You should be receiving delivery information from " +
                nip19.npubEncode(sellerPubkey) +
                " as soon as they review your order.";
              await sendPaymentAndContactMessage(
                userPubkey!,
                receiptMessage,
                product,
                false,
                true,
                false,
                false,
                orderId,
                sellerFiatOption,
                sellerFiatHandle,
                sellerFiatHandle,
                productAmount,
                qty,
                undefined,
                addressTag,
                selectedPickupLocations[product.id] || undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                productCurrency
              );
            }
          }
        }
      } else {
        const sellerPubkey = singleSellerPubkey || products[0]?.pubkey || "";

        const paymentMessage =
          "You have received an order from " +
          (userNPub || "a guest buyer") +
          " for your cart order (" +
          productTitles +
          ") on Self-sown! Check your " +
          selectedFiatOption +
          " account for the payment.";

        for (const product of products) {
          // Keep amount and currency tags in the same unit — see the
          // matching comment on the stripe payment message above.
          const nativeAmt = nativeCostsPerProduct?.[product.id];
          const useNativeForMsg =
            !isSatsCart &&
            !!cartCurrency &&
            typeof nativeAmt === "number" &&
            nativeAmt > 0;
          const fiatAmount = useNativeForMsg
            ? nativeAmt
            : totalCostsInSats[product.id] ||
              totalCostsInSats[product.pubkey] ||
              0;
          const fiatCurrency = useNativeForMsg
            ? (cartCurrency as string)
            : "sats";
          // Reporting-only: fold the seller's discounted shipping into the
          // amount tag once (first product), leaving fund handling unchanged.
          const reportShipFiat =
            product === products[0]
              ? useNativeForMsg
                ? nativeShippingPerSeller[product.pubkey] || 0
                : shippingCostsInSats[product.pubkey] || 0
              : 0;
          const reportedFiatAmount = fiatAmount + reportShipFiat;
          await sendPaymentAndContactMessage(
            sellerPubkey,
            paymentMessage,
            product,
            true,
            false,
            false,
            false,
            orderId,
            selectedFiatOption,
            (fiatPaymentOptions as any)[selectedFiatOption] || "",
            (fiatPaymentOptions as any)[selectedFiatOption] || "",
            reportedFiatAmount,
            quantities[product.id] || 1,
            undefined,
            addressTag,
            selectedPickupLocations[product.id] || undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            fiatCurrency
          );
        }

        if (data.additionalInfo) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          const additionalMessage =
            "Additional customer information: " + data.additionalInfo;
          await sendPaymentAndContactMessage(
            sellerPubkey,
            additionalMessage,
            products[0]!,
            false,
            false,
            false,
            false,
            orderId
          );
        }

        if (data.shippingName && data.shippingAddress) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          const contactMessage = data.shippingUnitNo
            ? "Please ship the products to " +
              data.shippingName +
              " at " +
              data.shippingAddress +
              " " +
              data.shippingUnitNo +
              ", " +
              data.shippingCity +
              ", " +
              data.shippingPostalCode +
              ", " +
              data.shippingState +
              ", " +
              data.shippingCountry +
              "."
            : "Please ship the products to " +
              data.shippingName +
              " at " +
              data.shippingAddress +
              ", " +
              data.shippingCity +
              ", " +
              data.shippingPostalCode +
              ", " +
              data.shippingState +
              ", " +
              data.shippingCountry +
              ".";
          await sendPaymentAndContactMessage(
            sellerPubkey,
            contactMessage,
            products[0]!,
            false,
            false,
            false,
            false,
            orderId,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            addressTag
          );

          await new Promise((resolve) => setTimeout(resolve, 500));
          for (const product of products) {
            // Keep amount and currency tags in the same unit — see the
            // matching comment on the stripe payment message above.
            const nativeAmt = nativeCostsPerProduct?.[product.id];
            const useNativeForMsg =
              !isSatsCart &&
              !!cartCurrency &&
              typeof nativeAmt === "number" &&
              nativeAmt > 0;
            const productAmount = useNativeForMsg
              ? nativeAmt
              : totalCostsInSats[product.id] ||
                totalCostsInSats[product.pubkey] ||
                0;
            const productCurrency = useNativeForMsg
              ? (cartCurrency as string)
              : "sats";
            const qty = quantities[product.id] || 1;
            const receiptMessage =
              "Your cart order (" +
              productTitles +
              ") was processed successfully via " +
              selectedFiatOption +
              ". You should be receiving delivery information from " +
              nip19.npubEncode(sellerPubkey) +
              " as soon as they review your order.";
            await sendPaymentAndContactMessage(
              userPubkey!,
              receiptMessage,
              product,
              false,
              true,
              false,
              false,
              orderId,
              selectedFiatOption,
              (fiatPaymentOptions as any)[selectedFiatOption] || "",
              (fiatPaymentOptions as any)[selectedFiatOption] || "",
              productAmount,
              qty,
              undefined,
              addressTag,
              selectedPickupLocations[product.id] || undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              productCurrency
            );
          }
        }
      }

      const emailAddressTag =
        data.shippingName && data.shippingAddress
          ? `${data.shippingName}, ${data.shippingAddress}, ${
              data.shippingUnitNo ? `${data.shippingUnitNo}, ` : ""
            }${data.shippingCity || ""}, ${data.shippingState || ""}, ${
              data.shippingPostalCode || ""
            }, ${data.shippingCountry || ""}`
          : undefined;

      if (isMultiFiat) {
        pendingOrderEmailRef.current = sellersWithFiat.map((sellerPubkey) => {
          const sellerProducts = products.filter(
            (p) => p.pubkey === sellerPubkey
          );
          const sellerProductTitles = sellerProducts
            .map((p: any) => p.title || p.productName)
            .join(", ");
          const breakdown = getSellerCostBreakdown(sellerPubkey);
          const sellerPickupSummary = sellerProducts
            .map((p: any) => selectedPickupLocations[p.id])
            .filter(Boolean)
            .join(", ");
          return {
            orderId,
            productTitle: sellerProductTitles,
            amount:
              !isSatsCart && breakdown.nativeTotal !== null
                ? String(Math.round(breakdown.nativeTotal * 100) / 100)
                : String(breakdown.satsTotal),
            currency: !isSatsCart && cartCurrency ? cartCurrency : "sats",
            paymentMethod: multiFiatSelections[sellerPubkey] || "fiat",
            sellerPubkey,
            buyerName: data.shippingName || undefined,
            shippingAddress: emailAddressTag,
            buyerContact: data.contactEmail || data.contactPhone || undefined,
            pickupLocation: sellerPickupSummary || undefined,
            // External fiat (Cash App / Venmo / Zelle / PayPal) — funds do
            // not flow through the platform, so no donation is withheld.
            donationAmount: 0,
            donationPercentage: 0,
          };
        });
      } else {
        const sellerPubkey = singleSellerPubkey || products[0]?.pubkey || "";
        pendingOrderEmailRef.current = [
          {
            orderId,
            productTitle: productTitles,
            amount:
              !isSatsCart && nativeTotalCost !== null
                ? String(nativeTotalCost)
                : String(totalCost),
            currency: !isSatsCart && cartCurrency ? cartCurrency : "sats",
            paymentMethod: selectedFiatOption || "fiat",
            sellerPubkey,
            buyerName: data.shippingName || undefined,
            shippingAddress: emailAddressTag,
            buyerContact: data.contactEmail || data.contactPhone || undefined,
            pickupLocation:
              Object.values(selectedPickupLocations)
                .filter(Boolean)
                .join(", ") || undefined,
            // External fiat path — no platform cut.
            donationAmount: 0,
            donationPercentage: 0,
          },
        ];
      }

      for (const product of products) {
        await sendInquiryDM(product.pubkey, product.title);
      }

      clearPurchasedFromCart();
      flushPendingOrderEmails();
      setPaymentConfirmed(true);
      setOrderConfirmed(true);
      if (discountCodes) {
        Object.entries(discountCodes).forEach(([pubkey, code]) => {
          if (code && shouldRedeemCodeForSeller(pubkey)) {
            fetch("/api/db/discount-code-used", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code, pubkey }),
            }).catch(() => {});
          }
        });
      }
      if (setInvoiceIsPaid) {
        setInvoiceIsPaid(true);
      }
    } catch (error) {
      console.error("Fiat payment error:", error);
      setFailureText("Payment failed. Please try again.");
      setShowFailureModal(true);
    }
  };

  // Resolve the seller's lightning address for the direct-LNURL path. Only
  // single-seller carts qualify — one Lightning payment can't be split
  // across multiple sellers' lightning addresses.
  const getDirectCartLud16 = (): string => {
    if (!isSingleSeller || !singleSellerPubkey) return "";
    return (
      profileContext.profileData.get(singleSellerPubkey)?.content?.lud16 || ""
    );
  };

  // Shared success tail for both direct-LNURL cart payment paths (QR/WebLN
  // and NWC). Mirrors the mint-flow success block minus mint-quote
  // bookkeeping (there is no quote — funds went straight to the seller).
  const finalizeDirectCartLightningSuccess = () => {
    clearPurchasedFromCart();
    flushPendingOrderEmails();
    setPaymentConfirmed(true);
    if (discountCodes) {
      Object.entries(discountCodes).forEach(([pubkey, code]) => {
        if (code && shouldRedeemCodeForSeller(pubkey)) {
          fetch("/api/db/discount-code-used", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, pubkey }),
          }).catch(() => {});
        }
      });
    }
    if (setInvoiceIsPaid) {
      setInvoiceIsPaid(true);
    }
    setQrCodeUrl(null);
  };

  // Direct seller-LNURL QR/WebLN path for single-seller carts: show the
  // seller's own invoice and poll its LUD-21 verify URL until settled.
  // There are NO proofs anywhere in this flow, so on timeout we surface a
  // distinct terminal message (never the wallet-recovery modal — there is
  // nothing to recover).
  const handleDirectCartLightningPayment = async (
    direct: DirectLightningInvoice,
    data: any
  ) => {
    const { invoice: lnInvoice, lnurl } = direct;
    const pr = lnInvoice.paymentRequest;
    setShowInvoiceCard(true);
    setInvoice(pr);

    QRCode.toDataURL(pr)
      .then((url: string) => {
        setQrCodeUrl(url);
      })
      .catch((err: unknown) => {
        console.error("ERROR", err);
      });

    if (typeof window.webln !== "undefined") {
      try {
        await window.webln.enable();
        const isEnabled = await window.webln.isEnabled();
        if (!isEnabled) {
          throw new Error("WebLN is not enabled");
        }
        try {
          const res = await window.webln.sendPayment(pr);
          if (!res) {
            throw new Error("Payment failed");
          }
        } catch (e) {
          console.error(e);
        }
      } catch (e) {
        console.error(e);
      }
    }

    let retryCount = 0;
    const maxRetries = 150;
    const pollIntervalMs = 2100;
    setPollDeadlineMs(Date.now() + maxRetries * pollIntervalMs);
    let handledTerminalOutcome = false;

    try {
      while (retryCount < maxRetries) {
        // verifyPayment() catches its own fetch errors and returns false,
        // so every iteration advances retryCount — no branch can spin
        // forever without backing off.
        const settled = await lnInvoice.verifyPayment();
        if (settled) {
          await sendDirectCartLightningOrderMessages(
            lnurl,
            data,
            lnInvoice.preimage ?? undefined
          );
          finalizeDirectCartLightningSuccess();
          handledTerminalOutcome = true;
          break;
        }
        retryCount++;
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }

      if (!handledTerminalOutcome) {
        setShowInvoiceCard(false);
        setInvoice("");
        setQrCodeUrl(null);
        setFailureText(
          "We couldn't confirm the Lightning payment in time. If your wallet shows the payment as sent, it went directly to the seller's Lightning address (" +
            lnurl +
            ") — please contact the seller to confirm your order before paying again."
        );
        setShowFailureModal(true);
      }
    } finally {
      setPollDeadlineMs(null);
    }
  };

  // Messaging sequence for a direct seller-LNURL cart payment (single-seller
  // carts only). The seller already received the FULL amount at their
  // lightning address, so there are no tokens to attach and no donation/beef
  // splits. Each side-effect is isolated in its own try/catch so one failure
  // can't silently skip the rest (and never throws — the payment has already
  // settled by the time this runs).
  const sendDirectCartLightningOrderMessages = async (
    lnurl: string,
    data: any,
    preimage?: string
  ) => {
    const orderId = uuidv4();

    if (pendingOrderEmailRef.current) {
      pendingOrderEmailRef.current.forEach((entry) => {
        if (!entry.orderId) entry.orderId = orderId;
      });
    }

    const sellerPubkey = singleSellerPubkey || products[0]?.pubkey || "";
    const addressTag =
      data.shippingName && data.shippingAddress
        ? data.shippingUnitNo
          ? `${data.shippingName}, ${data.shippingAddress}, ${data.shippingUnitNo}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
          : `${data.shippingName}, ${data.shippingAddress}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
        : undefined;
    const productTitles = products
      .map((p: any) => p.title || p.productName)
      .join(", ");

    // Step 1: payment message per product (drives the orders dashboard).
    const paymentMessage =
      "You have received a payment from " +
      (userNPub || "a guest buyer") +
      " for your cart order (" +
      productTitles +
      ") on Self-sown! Check your Lightning address (" +
      lnurl +
      ") for your sats.";
    for (const product of products) {
      try {
        const satsAmount =
          totalCostsInSats[product.id] || totalCostsInSats[product.pubkey] || 0;
        // Reporting-only: fold the seller's discounted shipping into the
        // amount tag once (first product), matching the fiat cart flow.
        const reportShipSats =
          product === products[0]
            ? shippingCostsInSats[product.pubkey] || 0
            : 0;
        await sendPaymentAndContactMessage(
          sellerPubkey,
          paymentMessage,
          product,
          true,
          false,
          false,
          false,
          orderId,
          "lightning",
          lnurl,
          preimage,
          satsAmount + reportShipSats,
          quantities[product.id] || 1,
          undefined,
          addressTag,
          selectedPickupLocations[product.id] || undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          // Amounts are in sats — tag accordingly so the orders dashboard
          // doesn't render them as the cart's fiat currency.
          "sats"
        );
      } catch (error) {
        console.error(
          "Failed to send direct Lightning payment message:",
          error
        );
      }
    }

    // Step 2: additional customer info.
    if (data.additionalInfo) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 500));
        await sendPaymentAndContactMessage(
          sellerPubkey,
          "Additional customer information: " + data.additionalInfo,
          products[0]!,
          false,
          false,
          false,
          false,
          orderId
        );
      } catch (error) {
        console.error("Failed to send additional info message:", error);
      }
    }

    // Step 3: herdshare agreements to the buyer.
    if (userPubkey) {
      for (const product of products) {
        if (!product.herdshareAgreement) continue;
        try {
          await new Promise((resolve) => setTimeout(resolve, 500));
          await sendPaymentAndContactMessage(
            userPubkey,
            "To finalize your purchase, sign and send the following herdshare agreement for the dairy: " +
              product.herdshareAgreement,
            product,
            false,
            false,
            false,
            true,
            orderId
          );
        } catch (error) {
          console.error("Failed to send herdshare message:", error);
        }
      }
    }

    // Step 4: shipping details + buyer receipts.
    try {
      if (data.shippingName && data.shippingAddress) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const contactMessage = data.shippingUnitNo
          ? "Please ship the products to " +
            data.shippingName +
            " at " +
            data.shippingAddress +
            " " +
            data.shippingUnitNo +
            ", " +
            data.shippingCity +
            ", " +
            data.shippingPostalCode +
            ", " +
            data.shippingState +
            ", " +
            data.shippingCountry +
            "."
          : "Please ship the products to " +
            data.shippingName +
            " at " +
            data.shippingAddress +
            ", " +
            data.shippingCity +
            ", " +
            data.shippingPostalCode +
            ", " +
            data.shippingState +
            ", " +
            data.shippingCountry +
            ".";
        await sendPaymentAndContactMessage(
          sellerPubkey,
          contactMessage,
          products[0]!,
          false,
          false,
          false,
          false,
          orderId,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          addressTag
        );

        if (userPubkey) {
          const receiptMessage =
            "Your cart order (" +
            productTitles +
            ") was processed successfully via Lightning. You should be receiving delivery information from " +
            nip19.npubEncode(sellerPubkey) +
            " as soon as they review your order.";
          for (const product of products) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            await sendPaymentAndContactMessage(
              userPubkey,
              receiptMessage,
              product,
              false,
              true,
              false,
              false,
              orderId,
              "lightning",
              lnurl,
              preimage,
              totalCostsInSats[product.id] ||
                totalCostsInSats[product.pubkey] ||
                0,
              quantities[product.id] || 1,
              undefined,
              addressTag,
              selectedPickupLocations[product.id] || undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              "sats"
            );
          }
        }
      } else if (userPubkey) {
        for (const product of products) {
          const receiptMessage =
            "Thank you for your purchase of " +
            (product.title || "") +
            " from " +
            nip19.npubEncode(sellerPubkey) +
            ".";
          await new Promise((resolve) => setTimeout(resolve, 500));
          await sendPaymentAndContactMessage(
            userPubkey,
            receiptMessage,
            product,
            false,
            true,
            false,
            false,
            orderId,
            "lightning",
            lnurl,
            preimage,
            totalCostsInSats[product.id] ||
              totalCostsInSats[product.pubkey] ||
              0,
            quantities[product.id] || 1,
            undefined,
            undefined,
            selectedPickupLocations[product.id] || undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            "sats"
          );
        }
      }
    } catch (error) {
      console.error(
        "Failed to send shipping/receipt messages for direct Lightning payment:",
        error
      );
    }

    // Product inquiry DMs to the seller (matches the fiat/Stripe cart flows).
    for (const product of products) {
      try {
        await sendInquiryDM(product.pubkey, product.title);
      } catch (error) {
        console.error("Failed to send inquiry DM:", error);
      }
    }
  };

  const handleLightningPayment = async (convertedPrice: number, data: any) => {
    try {
      validatePaymentData(convertedPrice, data);

      // Direct seller-LNURL path (single-seller carts only): fetch the
      // invoice straight from the seller's lightning address for the FULL
      // cart amount (no mint quote, no donation/beef splits). Requires
      // LUD-21 verify support so we can confirm the payment client-side;
      // any failure before the invoice is shown falls through to the
      // existing mint flow.
      const directLud16 = getDirectCartLud16();
      if (isDirectLightningCandidate(directLud16)) {
        const direct = await requestDirectLightningInvoice(
          directLud16,
          convertedPrice
        );
        if (direct) {
          await handleDirectCartLightningPayment(direct, data);
          return;
        }
      }

      setShowInvoiceCard(true);
      const wallet = new CashuWallet(new CashuMint(mints[0]!));
      await wallet.loadMint();

      const { request: pr, quote: hash } =
        await wallet.createMintQuoteBolt11(convertedPrice);
      recordPendingMintQuote({
        quoteId: hash,
        mintUrl: mints[0]!,
        amount: convertedPrice,
        invoice: pr,
      });

      setInvoice(pr);

      QRCode.toDataURL(pr)
        .then((url: string) => {
          setQrCodeUrl(url);
        })
        .catch((err: unknown) => {
          console.error("ERROR", err);
        });

      if (typeof window.webln !== "undefined") {
        try {
          await window.webln.enable();
          const isEnabled = await window.webln.isEnabled();
          if (!isEnabled) {
            throw new Error("WebLN is not enabled");
          }
          try {
            const res = await window.webln.sendPayment(pr);
            if (!res) {
              throw new Error("Payment failed");
            }
          } catch (e) {
            console.error(e);
          }
        } catch (e) {
          console.error(e);
        }
      }
      await invoiceHasBeenPaid(wallet, convertedPrice, hash, data);
    } catch {
      if (setInvoiceGenerationFailed) {
        setInvoiceGenerationFailed(true);
      } else {
        setFailureText("Lightning payment failed. Please try again.");
        setShowFailureModal(true);
      }
      setShowInvoiceCard(false);
      setInvoice("");
      setQrCodeUrl(null);
    }
  };

  /** CHECKS WHETHER INVOICE HAS BEEN PAID */
  async function invoiceHasBeenPaid(
    wallet: CashuWallet,
    convertedPrice: number,
    hash: string,
    data: any
  ) {
    let retryCount = 0;
    // ~2.1s per round * 150 ≈ 5 minutes of mint polling. Lightning invoices
    // typically don't expire for an hour, so 5 minutes is comfortable headroom
    // for routing retries / sender wallet delays without giving up early.
    const maxRetries = 150;
    const pollIntervalMs = 2100;
    setPollDeadlineMs(Date.now() + maxRetries * pollIntervalMs);
    let handledTerminalOutcome = false;

    try {
      while (retryCount < maxRetries) {
        try {
          // First check if the quote has been paid
          const quoteState = await wallet.checkMintQuoteBolt11(hash);

          if (quoteState.state === "PAID") {
            markMintQuotePaid(hash);
            // Quote is paid, try to mint proofs
            try {
              const proofs = await wallet.mintProofsBolt11(
                convertedPrice,
                hash
              );
              if (!proofs || proofs.length === 0) {
                // Mint returned no proofs without throwing — treat as a
                // transient state and back off, otherwise we'd spin in this
                // branch and never advance the retry counter (the outer
                // else only catches UNPAID).
                retryCount++;
                await new Promise((resolve) => setTimeout(resolve, 2100));
                continue;
              }
              if (proofs && proofs.length > 0) {
                try {
                  // Lightning-mint path constructs `wallet` against mints[0]
                  // (the buyer's default receiving mint); pass that explicitly
                  // so recovery stashes proofs against the correct mint.
                  await sendTokens(wallet, proofs, data, mints[0]!);
                } catch (sendErr) {
                  console.warn(
                    "sendTokens failed after Lightning mint; stashing proofs locally:",
                    sendErr
                  );
                  // Prefer the live recoverable-proofs set computed inside
                  // sendTokens — the original `proofs` array is mostly SPENT
                  // on the mint by the time sendTokens fails partway through.
                  const recoverableProofs =
                    sendErr instanceof SendTokensRecoverableError
                      ? sendErr.recoverableProofs
                      : proofs;
                  const recoveryMintUrl =
                    sendErr instanceof SendTokensRecoverableError
                      ? sendErr.mintUrl
                      : mints[0]!;
                  const stashed = stashProofsLocally(
                    recoverableProofs,
                    recoveryMintUrl,
                    { note: "Recovered from failed cart Lightning payment" }
                  );
                  markMintQuoteClaimed(hash);
                  setWalletRecovery({
                    isOpen: true,
                    amountSats: stashed,
                    mintUrl: recoveryMintUrl,
                  });
                  setShowInvoiceCard(false);
                  setInvoice("");
                  setQrCodeUrl(null);
                  handledTerminalOutcome = true;
                  return;
                }
                markMintQuoteClaimed(hash);
                clearPurchasedFromCart();
                flushPendingOrderEmails();
                setPaymentConfirmed(true);
                if (discountCodes) {
                  Object.entries(discountCodes).forEach(([pubkey, code]) => {
                    if (code && shouldRedeemCodeForSeller(pubkey)) {
                      fetch("/api/db/discount-code-used", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ code, pubkey }),
                      }).catch(() => {});
                    }
                  });
                }
                if (setInvoiceIsPaid) {
                  setInvoiceIsPaid(true);
                }
                setQrCodeUrl(null);
                break;
              }
            } catch (mintError) {
              // If minting fails but quote is paid, it might be already issued
              if (
                mintError instanceof Error &&
                mintError.message.includes("issued")
              ) {
                // Quote was already processed elsewhere — proofs are not
                // recoverable client-side from this device.
                removePendingMintQuote(hash);
                clearPurchasedFromCart();
                flushPendingOrderEmails();
                setPaymentConfirmed(true);
                setQrCodeUrl(null);
                setFailureText(
                  "Payment was received but your connection dropped! Please check your wallet balance."
                );
                setShowFailureModal(true);
                handledTerminalOutcome = true;
                break;
              }
              throw mintError;
            }
          } else if (quoteState.state === "ISSUED") {
            // Quote was already processed successfully (likely on another tab/device).
            removePendingMintQuote(hash);
            clearPurchasedFromCart();
            flushPendingOrderEmails();
            setPaymentConfirmed(true);
            setQrCodeUrl(null);
            setFailureText(
              "Payment was received but your connection dropped! Please check your wallet balance."
            );
            setShowFailureModal(true);
            handledTerminalOutcome = true;
            break;
          } else {
            // Quote not paid yet (UNPAID), or PAID but mintProofsBolt11
            // returned an empty array without throwing — in either case we
            // need to advance the retry counter and back off, otherwise we
            // tight-loop or silently fall out of the while when the counter
            // is exhausted.
            retryCount++;
            await new Promise((resolve) => setTimeout(resolve, 2100));
            continue;
          }
        } catch (error) {
          retryCount++;

          if (error instanceof TypeError) {
            setShowInvoiceCard(false);
            setInvoice("");
            setQrCodeUrl(null);
            if (setInvoiceGenerationFailed) {
              setInvoiceGenerationFailed(true);
            } else {
              setFailureText(
                "Failed to validate invoice! Change your mint in settings and/or please try again."
              );
              setShowFailureModal(true);
            }
            handledTerminalOutcome = true;
            break;
          }

          // If we've exceeded max retries, surface the recovery modal — the
          // pending mint quote stays in localStorage so MintRecoveryBoot can
          // finish the claim on next sign-in if the LN payment did settle.
          if (retryCount >= maxRetries) {
            setShowInvoiceCard(false);
            setInvoice("");
            setQrCodeUrl(null);
            setWalletRecovery({
              isOpen: true,
              amountSats: convertedPrice,
              mintUrl: mints[0],
              pendingRecovery: true,
            });
            handledTerminalOutcome = true;
            break;
          }

          await new Promise((resolve) => setTimeout(resolve, 2100));
        }
      }

      // Safety net: if the while loop exited naturally (e.g. retryCount hit
      // maxRetries on the UNPAID branch with no exception ever thrown), the
      // QR card would otherwise stay on screen forever with no success or
      // failure surfaced. Mirror the in-catch maxRetries handler so the
      // buyer always sees an outcome and any settled LN payment can be
      // recovered on next sign-in via MintRecoveryBoot. Skip if an in-loop
      // terminal branch already opened a modal so we don't double-fire.
      if (!handledTerminalOutcome && retryCount >= maxRetries) {
        setShowInvoiceCard(false);
        setInvoice("");
        setQrCodeUrl(null);
        setWalletRecovery({
          isOpen: true,
          amountSats: convertedPrice,
          mintUrl: mints[0],
          pendingRecovery: true,
        });
      }
    } finally {
      // Polling done (success, failure, early return, or thrown) — always
      // clear the countdown so stale deadline state can't bleed into a later
      // session if the component is reused.
      setPollDeadlineMs(null);
    }

    // Safety net: if the while loop exited naturally (e.g. retryCount hit
    // maxRetries on the UNPAID branch with no exception ever thrown), the
    // QR card would otherwise stay on screen forever with no success or
    // failure surfaced. Mirror the in-catch maxRetries handler so the
    // buyer always sees an outcome and any settled LN payment can be
    // recovered on next sign-in via MintRecoveryBoot. Skip if an in-loop
    // terminal branch already opened a modal so we don't double-fire.
    if (!handledTerminalOutcome && retryCount >= maxRetries) {
      setShowInvoiceCard(false);
      setInvoice("");
      setQrCodeUrl(null);
      setWalletRecovery({
        isOpen: true,
        amountSats: convertedPrice,
        mintUrl: mints[0],
        pendingRecovery: true,
      });
    }
  }

  const sendTokens = async (
    wallet: CashuWallet,
    proofs: Proof[],
    data: any,
    spendMint: string
  ) => {
    let remainingProofs = proofs;
    // Track which proofs the buyer can still recover at any point. The
    // original `proofs` array is mutated through swaps/melts across each
    // product iteration; on failure we need to stash what's *currently*
    // unspent + untransmitted, not the original mint outputs (most of
    // which are already spent on the mint).
    const __recoverableTracker = new RecoverableProofTracker(proofs);
    try {
      // Construct address tag early so it can be passed to all messages
      // Handle both form field naming conventions
      const hasShippingInfo = data.shippingName || data.Name;
      const shippingAddressTag = hasShippingInfo
        ? data.shippingName
          ? data.shippingUnitNo
            ? `${data.shippingName}, ${data.shippingAddress}, ${data.shippingUnitNo}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
            : `${data.shippingName}, ${data.shippingAddress}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
          : data.Unit
            ? `${data.Name}, ${data.Address}, ${data.Unit}, ${data.City}, ${data["State/Province"]}, ${data["Postal Code"]}, ${data.Country}`
            : `${data.Name}, ${data.Address}, ${data.City}, ${data["State/Province"]}, ${data["Postal Code"]}, ${data.Country}`
        : undefined;

      const orderId = uuidv4();

      if (pendingOrderEmailRef.current) {
        pendingOrderEmailRef.current.forEach((entry) => {
          if (!entry.orderId) entry.orderId = orderId;
        });
      }

      // Escrow opt-in: honored only for single-seller carts when the buyer
      // chose it AND that seller accepts escrow AND the deployment flag is
      // on. Recomputed here (never trusting the toggle alone) so a stale UI
      // state can't lock funds the seller didn't agree to. A
      // requested-but-unavailable escrow fails loudly instead of silently
      // degrading to a direct payment.
      const escrowActive =
        escrowOptIn &&
        isSingleSeller &&
        !!singleSellerPubkey &&
        !!userPubkey &&
        !!signer &&
        isEscrowAvailableForSeller(
          shopContext.shopData.get(singleSellerPubkey)?.content?.storefront
        );
      if (escrowOptIn && !escrowActive) {
        throw new Error(
          "Escrow is not available for this cart. Escrow needs a single seller who accepts it — pay directly instead."
        );
      }

      // Track which sellers already had their (sats) shipping folded into a
      // reported order total, so multi-product sellers don't double-count
      // shipping across this per-product message loop. Reporting only — the
      // ecash proof amounts (sellerAmount) below are untouched.
      const cashuShipReported = new Set<string>();

      // Distribute the ACTUAL minted proofs across products by sat weight.
      // `availableTotal` is the real proof sum the buyer paid (pm-discounted
      // items + shipping), NOT the undiscounted display totals — so the
      // per-seller ecash swaps below can never exceed what was minted (the
      // root cause of discounted-Bitcoin checkouts failing "insufficient").
      // The pubkey-keyed `totalCostsInSats` also last-write-wins across a
      // seller's products, which over-charged multi-product sellers N×; this
      // per-product weighting replaces that as the fund basis. Shipping (when
      // charged) is folded into each seller's FIRST product's weight so the
      // shipping portion is distributed instead of dropped. The undiscounted
      // per-product DISPLAY amount still comes from `satPrices` (see
      // `reportedOrderAmount`). See utils/cashu/allocate-seller-amounts.ts.
      const availableTotal = proofs.reduce(
        (acc, p: Proof) => acc + p.amount.toNumber(),
        0
      );
      const cashuIncludesShipping =
        formType === "shipping" || formType === "combined";
      const shippingWeightCounted = new Set<string>();
      const rawWeightByProduct: { [productId: string]: number } = {};
      for (const product of products) {
        let weight = satPrices[product.id] ?? 0;
        if (
          cashuIncludesShipping &&
          !shippingWeightCounted.has(product.pubkey)
        ) {
          weight += shippingCostsInSats[product.pubkey] || 0;
          shippingWeightCounted.add(product.pubkey);
        }
        rawWeightByProduct[product.id] = weight;
      }
      const allocByProduct = allocateSellerAmounts(
        rawWeightByProduct,
        availableTotal
      );

      let __productLoopIndex = -1;
      for (const product of products) {
        __productLoopIndex++;
        const isTerminalProduct = __productLoopIndex === products.length - 1;
        const title = product.title;
        const pubkey = product.pubkey;
        const required = product.required;
        // Fund basis = this product's share of the actually-minted proofs.
        const tokenAmount = allocByProduct[product.id] ?? 0;
        const reportedShipSats = cashuShipReported.has(pubkey)
          ? 0
          : shippingCostsInSats[pubkey] || 0;
        cashuShipReported.add(pubkey);
        // Reported (display-only) order total the seller/buyer see in DMs +
        // dashboard: undiscounted items (satPrices) + discounted shipping.
        // Intentionally separate from the funds actually sent (sellerAmount),
        // which reflect the pm-discount. See memory: reported-vs-charged.
        const reportedOrderAmount =
          (satPrices[product.id] ?? 0) + reportedShipSats;
        let sellerToken;
        let donationToken;
        let beefDonationToken;
        const sellerProfile = profileContext.profileData.get(pubkey);
        const donationPercentage =
          sellerProfile?.content?.ss_donation ??
          sellerProfile?.content?.mm_donation ??
          0;
        const beefDonationPercentage =
          product.beefinit_donation_percentage || 0;

        const donationAmount = Math.ceil(
          (tokenAmount * donationPercentage) / 100
        );
        const beefDonationAmount =
          beefDonationPercentage > 0
            ? Math.ceil((tokenAmount * beefDonationPercentage) / 100)
            : 0;

        // `let` because the terminal product overwrites this with the actual
        // swept-proof sum below.
        let sellerAmount = tokenAmount - donationAmount - beefDonationAmount;
        let sellerProofs: Proof[] = [];
        let donationProofs: Proof[] = [];
        let beefDonationProofs: Proof[] = [];
        // Per-product escrow (single-seller carts): each product's locked
        // slice gets its own commitment, keyed off the shared order id so
        // multi-product carts never collide on buyer:orderId.
        const productEscrowOrderId =
          products.length > 1 ? `${orderId}:${product.id}` : orderId;
        let productEscrowId: string | null = null;
        let productEscrowExpiresAt = 0;

        let shippingData = data; // Assume data contains shipping info
        if (formType === "shipping") {
          shippingData = {
            Name: data.Name,
            Address: data.Address,
            Unit: data.Unit,
            City: data.City,
            "State/Province": data["State/Province"],
            "Postal Code": data["Postal Code"],
            Country: data.Country,
          };
        } else if (formType === "combined") {
          shippingData = {
            Name: data.Name,
            Address: data.Address,
            Unit: data.Unit,
            City: data.City,
            "State/Province": data["State/Province"],
            "Postal Code": data["Postal Code"],
            Country: data.Country,
          };
        }

        // Generate keys once per order to ensure consistent sender pubkey
        const orderKeys = await generateNewKeys();
        if (!orderKeys) {
          setFailureText("Failed to generate new keys for messages!");
          setShowFailureModal(true);
          // Throw so the outer try/catch wraps as SendTokensRecoverableError
          // and the caller stashes the (still-untouched) minted proofs. A
          // silent return here would mark the order as success and lose funds.
          throw new Error("Failed to generate new keys for messages");
        }
        // Derive the preference live (stored kind:0 values can be stale/legacy).
        const paymentPreference = derivePaymentPreference(
          sellerProfile?.content?.lud16,
          shopContext.shopData.get(pubkey)?.content?.storefront
            ?.acceptBitcoin !== false
        );
        const lnurl = sellerProfile?.content?.lud16 || "";

        // Construct address string for order-info type
        const addressString = shippingData.Name
          ? `${shippingData.Name}, ${shippingData.Address}${
              shippingData.Unit ? `, ${shippingData.Unit}` : ""
            }, ${shippingData.City}, ${shippingData["State/Province"]}, ${
              shippingData["Postal Code"]
            }, ${shippingData.Country}`
          : "";

        // Construct order-info message with address tag
        const orderInfoMessage = await constructMessageGiftWrap(
          pubkey as any,
          "", // Placeholder for seal
          orderKeys.receiverNsec as any, // Placeholder for keypair
          pubkey // Recipient pubkey
        );
        const orderInfoTags: string[][] = [
          ["type", "1"],
          ["subject", "order-info"],
          ["order", orderId],
          ["item", product.id],
          ["shipping", shippingTypes[product.id] || ""], // Assuming shippingId can be derived from shippingTypes
        ];
        if (addressString) {
          orderInfoTags.push(["address", addressString]);
        }
        if (reportedOrderAmount > 0) {
          orderInfoTags.push(["amount", reportedOrderAmount.toString()]);
        }
        if (donationAmount > 0) {
          orderInfoTags.push([
            "donation_amount",
            donationAmount.toString(),
            donationPercentage.toString(),
          ]);
        }
        orderInfoMessage.tags = orderInfoTags;

        // Construct payment message with cashu token tag
        let paymentMessageText;
        let paymentTags;

        // Carve the donation + beef-initiative cuts FIRST (exact amounts) so
        // the terminal product's seller can sweep ALL remaining proofs below
        // — cumulative swap fees + largest-remainder rounding land in the
        // seller's amount instead of being burned. Order matters: these must
        // run before the seller sweep.
        if (donationAmount > 0) {
          const __swapOutcomeA_1 = await safeSwap(
            wallet,
            donationAmount,
            remainingProofs,
            { sendConfig: { includeFees: true } }
          );
          if (__swapOutcomeA_1.status !== "swapped") {
            throw new Error(
              __swapOutcomeA_1.errorMessage ??
                `Swap did not complete (${__swapOutcomeA_1.status})`
            );
          }
          const { keep, send } = __swapOutcomeA_1;
          __recoverableTracker.replaceFromSwap(remainingProofs, keep, send);
          donationProofs = send;
          donationToken = getEncodedToken({
            mint: spendMint,
            proofs: send,
          });
          remainingProofs = keep;
        }

        if (beefDonationAmount > 0) {
          const __swapOutcomeA_2 = await safeSwap(
            wallet,
            beefDonationAmount,
            remainingProofs,
            { sendConfig: { includeFees: true } }
          );
          if (__swapOutcomeA_2.status !== "swapped") {
            throw new Error(
              __swapOutcomeA_2.errorMessage ??
                `Swap did not complete (${__swapOutcomeA_2.status})`
            );
          }
          const { keep, send } = __swapOutcomeA_2;
          __recoverableTracker.replaceFromSwap(remainingProofs, keep, send);
          beefDonationProofs = send;
          beefDonationToken = getEncodedToken({
            mint: spendMint,
            proofs: send,
          });
          remainingProofs = keep;
        }

        // Seller cut. The terminal (last) product sweeps ALL remaining proofs
        // directly — no swap — so accumulated fees/rounding stay with the
        // seller rather than being dropped. Non-terminal products swap their
        // exact allocated amount.
        if (isTerminalProduct && !escrowActive) {
          sellerProofs = remainingProofs;
          remainingProofs = [];
          sellerAmount = sellerProofs.reduce(
            (acc, cur: Proof) => acc + cur.amount.toNumber(),
            0
          );
        } else if (isTerminalProduct) {
          // Escrow needs P2PK-LOCKED outputs, so the terminal product can't
          // take raw remaining proofs: swap exactly (remaining − this swap's
          // input fee) into locked outputs instead. includeFees stays off so
          // the send sum is exactly sweepAmount and the keep change is zero.
          const remainingTotal = remainingProofs.reduce(
            (acc: number, cur: Proof) => acc + cur.amount.toNumber(),
            0
          );
          const inputFee = wallet.getFeesForProofs(remainingProofs).toNumber();
          const sweepAmount = remainingTotal - inputFee;
          if (sweepAmount > 0) {
            // Sign + register the commitment BEFORE locking proofs, so the
            // server always holds the terms before funds move.
            productEscrowExpiresAt = defaultEscrowExpiresAt();
            const commitmentEvent = await signer!.sign(
              buildEscrowCommitmentEventTemplate({
                buyerPubkey: userPubkey!,
                sellerPubkey: pubkey,
                orderId: productEscrowOrderId,
                amountSats: sweepAmount,
                mintUrl: spendMint,
                expiresAt: productEscrowExpiresAt,
              })
            );
            const registration =
              await registerEscrowCommitmentWithServer(commitmentEvent);
            productEscrowId = registration.escrowId;
            const __swapOutcomeEscrowTerminal = await safeSwap(
              wallet,
              sweepAmount,
              remainingProofs,
              {
                sendConfig: { includeFees: false },
                outputConfig: buildEscrowLockOutputConfig({
                  sellerPubkey: pubkey,
                  buyerPubkey: userPubkey!,
                  expiresAt: productEscrowExpiresAt,
                }),
              }
            );
            if (__swapOutcomeEscrowTerminal.status !== "swapped") {
              throw new Error(
                __swapOutcomeEscrowTerminal.errorMessage ??
                  `Swap did not complete (${__swapOutcomeEscrowTerminal.status})`
              );
            }
            const { keep: escrowKeep, send: escrowSend } =
              __swapOutcomeEscrowTerminal;
            __recoverableTracker.replaceFromSwap(
              remainingProofs,
              escrowKeep,
              escrowSend
            );
            sellerProofs = escrowSend;
            sellerAmount = escrowSend.reduce(
              (acc: number, cur: Proof) => acc + cur.amount.toNumber(),
              0
            );
            remainingProofs = escrowKeep;
            // CUSTODY: the locked proofs stay with the buyer and are never
            // sent to the seller (utils/cashu/escrow-checkout.ts) — this
            // record is the only local copy, so a failed write is fatal; the
            // recoverable tracker stash keeps the funds recoverable on throw.
            const escrowRecord = {
              escrowId: productEscrowId,
              orderId: productEscrowOrderId,
              sellerPubkey: pubkey,
              amountSats: sellerAmount,
              mintUrl: spendMint,
              expiresAt: productEscrowExpiresAt,
              createdAt: Math.floor(Date.now() / 1000),
              lockedToken: getEncodedToken({
                mint: spendMint,
                proofs: sellerProofs,
              }),
              // Lets recovery stashes strip these locked proofs without
              // decoding the token (v2-keyset mints can't decode sync).
              lockedSecrets: sellerProofs.map((p: Proof) => p.secret),
            };
            const recordedEscrow = recordBuyerEscrow(escrowRecord);
            if (!recordedEscrow) {
              throw new Error(
                "Payment locked in escrow, but the escrow record could not be saved on this device. Order id: " +
                  productEscrowOrderId
              );
            }
            // Custody now lives in the escrow record — keep the locked
            // proofs out of any later failure-stash into the spendable
            // wallet (a refresh would render them as spendable,
            // double-counted).
            __recoverableTracker.consume(sellerProofs);
            // Best-effort kind-7375 backup of the locked proofs (buyer
            // recovery path); the wallet page re-publishes if this fails.
            // Never silently: a backup that can never publish (e.g. a remote
            // signer without NIP-44) leaves a lost browser unrecoverable, so
            // the buyer is told.
            const backupResult = await publishEscrowBackup(
              nostr,
              signer,
              escrowRecord
            );
            if (!backupResult.published) {
              setEscrowBackupWarning(
                describeEscrowBackupWarning(
                  backupResult.failure ?? "publish_failed"
                )
              );
            }
          } else {
            // Dust remainder: nothing lockable — hand it over directly (as
            // the non-escrow sweep would) rather than burning it.
            sellerProofs = remainingProofs;
            remainingProofs = [];
            sellerAmount = sellerProofs.reduce(
              (acc, cur: Proof) => acc + cur.amount.toNumber(),
              0
            );
          }
        } else if (sellerAmount > 0) {
          if (escrowActive) {
            // Sign + register the commitment BEFORE locking proofs, so the
            // server always holds the terms before funds move.
            productEscrowExpiresAt = defaultEscrowExpiresAt();
            const commitmentEvent = await signer!.sign(
              buildEscrowCommitmentEventTemplate({
                buyerPubkey: userPubkey!,
                sellerPubkey: pubkey,
                orderId: productEscrowOrderId,
                amountSats: sellerAmount,
                mintUrl: spendMint,
                expiresAt: productEscrowExpiresAt,
              })
            );
            const registration =
              await registerEscrowCommitmentWithServer(commitmentEvent);
            productEscrowId = registration.escrowId;
          }
          const __swapOutcomeA_0 = await safeSwap(
            wallet,
            sellerAmount,
            remainingProofs,
            {
              sendConfig: { includeFees: true },
              ...(escrowActive
                ? {
                    outputConfig: buildEscrowLockOutputConfig({
                      sellerPubkey: pubkey,
                      buyerPubkey: userPubkey!,
                      expiresAt: productEscrowExpiresAt,
                    }),
                  }
                : {}),
            }
          );
          if (__swapOutcomeA_0.status !== "swapped") {
            throw new Error(
              __swapOutcomeA_0.errorMessage ??
                `Swap did not complete (${__swapOutcomeA_0.status})`
            );
          }
          const { keep, send } = __swapOutcomeA_0;
          __recoverableTracker.replaceFromSwap(remainingProofs, keep, send);
          sellerProofs = send;
          remainingProofs = keep;
          if (escrowActive && productEscrowId) {
            // CUSTODY: locked proofs stay with the buyer (see below); the
            // record is the only local copy, so a failed write is fatal.
            const escrowRecord = {
              escrowId: productEscrowId,
              orderId: productEscrowOrderId,
              sellerPubkey: pubkey,
              amountSats: sellerAmount,
              mintUrl: spendMint,
              expiresAt: productEscrowExpiresAt,
              createdAt: Math.floor(Date.now() / 1000),
              lockedToken: getEncodedToken({
                mint: spendMint,
                proofs: sellerProofs,
              }),
              // Lets recovery stashes strip these locked proofs without
              // decoding the token (v2-keyset mints can't decode sync).
              lockedSecrets: sellerProofs.map((p: Proof) => p.secret),
            };
            const recordedEscrow = recordBuyerEscrow(escrowRecord);
            if (!recordedEscrow) {
              throw new Error(
                "Payment locked in escrow, but the escrow record could not be saved on this device. Order id: " +
                  productEscrowOrderId
              );
            }
            // Custody now lives in the escrow record — keep the locked
            // proofs out of any later failure-stash into the spendable
            // wallet (a refresh would render them as spendable,
            // double-counted).
            __recoverableTracker.consume(sellerProofs);
            // Best-effort kind-7375 backup of the locked proofs (buyer
            // recovery path); the wallet page re-publishes if this fails.
            // Never silently: a backup that can never publish (e.g. a remote
            // signer without NIP-44) leaves a lost browser unrecoverable, so
            // the buyer is told.
            const backupResult = await publishEscrowBackup(
              nostr,
              signer,
              escrowRecord
            );
            if (!backupResult.published) {
              setEscrowBackupWarning(
                describeEscrowBackupWarning(
                  backupResult.failure ?? "publish_failed"
                )
              );
            }
          }
        } else {
          sellerAmount = 0;
        }

        // Emit the seller payment token whenever we actually hold proofs for
        // them — even if the computed allocation rounded to 0 — so terminal
        // leftovers are never burned.
        if (sellerProofs.length > 0) {
          sellerToken = getEncodedToken({
            mint: spendMint,
            proofs: sellerProofs,
          });

          // Construct payment message with cashu token tag
          paymentMessageText = await constructMessageGiftWrap(
            pubkey as any,
            "", // Placeholder for seal
            orderKeys.receiverNsec as any, // Placeholder for keypair
            pubkey // Recipient pubkey
          );
          paymentTags = [
            ["type", "2"],
            ["subject", "order-payment"],
            ["order", orderId],
            // Custody: escrow payments reference the escrow id instead of
            // carrying the locked token — the seller never receives the
            // proofs; payout runs through the signed release/refund flow.
            productEscrowId
              ? ["payment", "escrow", productEscrowId]
              : ["payment", "ecash", sellerToken],
          ];
          if (productEscrowId) {
            // Marks the token as P2PK-locked escrow so seller tooling can
            // recognize it (claim flow is separate future work).
            paymentTags.push([
              "escrow",
              productEscrowId,
              String(productEscrowExpiresAt),
            ]);
          }
          if (sellerAmount) {
            paymentTags.push(["amount", sellerAmount.toString()]);
          }
          if (donationAmount > 0) {
            paymentTags.push([
              "donation_amount",
              donationAmount.toString(),
              donationPercentage.toString(),
            ]);
          }
          paymentMessageText.tags = paymentTags;
        }

        // Step 1: Send payment message (if applicable)
        if (
          // Escrowed proofs are P2PK-locked to the seller — they can never be
          // melted to the seller's Lightning address, so escrow forces the
          // locked-token delivery path below.
          !escrowActive &&
          paymentPreference === "lightning" &&
          lnurl &&
          lnurl !== "" &&
          !lnurl.includes("@zeuspay.com") &&
          sellerProofs.length > 0
        ) {
          const newAmount = Math.floor(sellerAmount * 0.98 - 2);
          const ln = new LightningAddress(lnurl);
          await wallet.loadMint();
          await ln.fetch();
          const invoice = await ln.requestInvoice({ satoshi: newAmount });
          const invoicePaymentRequest = invoice.paymentRequest;
          const meltQuote = await wallet.createMeltQuoteBolt11(
            invoicePaymentRequest
          );
          if (meltQuote) {
            const meltQuoteTotal =
              meltQuote.amount.toNumber() + meltQuote.fee_reserve.toNumber();
            const __swapOutcomeA_3 = await safeSwap(
              wallet,
              meltQuoteTotal,
              sellerProofs,
              { sendConfig: { includeFees: true } }
            );
            if (__swapOutcomeA_3.status !== "swapped") {
              throw new Error(
                __swapOutcomeA_3.errorMessage ??
                  `Swap did not complete (${__swapOutcomeA_3.status})`
              );
            }
            const { keep, send } = __swapOutcomeA_3;
            __recoverableTracker.replaceFromSwap(sellerProofs, keep, send);
            const __meltOutcome_0 = await safeMeltProofs(
              wallet,
              meltQuote,
              send
            );
            if (__meltOutcome_0.status !== "paid") {
              throw new Error(
                __meltOutcome_0.errorMessage ??
                  `Melt outcome ${__meltOutcome_0.status}`
              );
            }
            __recoverableTracker.replaceFromMelt(
              send,
              __meltOutcome_0.changeProofs
            );
            const meltResponse = {
              change: __meltOutcome_0.changeProofs,
              quote: meltQuote,
            };
            if (meltResponse.quote) {
              const meltAmount = meltResponse.quote.amount.toNumber();
              const changeProofs = [...keep, ...meltResponse.change];
              const changeAmount =
                Array.isArray(changeProofs) && changeProofs.length > 0
                  ? changeProofs.reduce(
                      (acc, current: Proof) => acc + current.amount.toNumber(),
                      0
                    )
                  : 0;
              let productDetails = "";
              if (product.selectedSize) {
                productDetails += " in size " + product.selectedSize;
              }
              if (product.selectedVolume) {
                if (productDetails) {
                  productDetails += " and a " + product.selectedVolume;
                } else {
                  productDetails += " in a " + product.selectedVolume;
                }
              }
              if (product.selectedWeight) {
                if (productDetails) {
                  productDetails += " and weighing " + product.selectedWeight;
                } else {
                  productDetails += " weighing " + product.selectedWeight;
                }
              }
              if (product.selectedVariant) {
                productDetails +=
                  " (" +
                  (product.variantLabel || "Option") +
                  ": " +
                  product.selectedVariant +
                  ")";
              }
              if (product.selectedBulkOption) {
                if (productDetails) {
                  productDetails +=
                    " (bulk: " + product.selectedBulkOption + " units)";
                } else {
                  productDetails +=
                    " (bulk: " + product.selectedBulkOption + " units)";
                }
              }

              // Add pickup location if available for this specific product
              const pickupLocation =
                selectedPickupLocations[product.id] ||
                data[`pickupLocation_${product.id}`];
              if (pickupLocation) {
                if (productDetails) {
                  productDetails += " (pickup at: " + pickupLocation + ")";
                } else {
                  productDetails += " (pickup at: " + pickupLocation + ")";
                }
              }

              let paymentMessage = "";
              if (quantities[product.id] && quantities[product.id]! > 1) {
                paymentMessage =
                  "You have received a payment from " +
                  (userNPub || "a guest buyer") +
                  " for " +
                  quantities[product.id] +
                  " of your " +
                  title +
                  " listing" +
                  productDetails +
                  " on Self-sown! Check your Lightning address (" +
                  lnurl +
                  ") for your sats.";
              } else {
                paymentMessage =
                  "You have received a payment from " +
                  (userNPub || "a guest buyer") +
                  " for your " +
                  title +
                  " listing" +
                  productDetails +
                  " on Self-sown! Check your Lightning address (" +
                  lnurl +
                  ") for your sats.";
              }
              const pickupLocationForLightning =
                selectedPickupLocations[product.id] ||
                data[`pickupLocation_${product.id}`];
              await sendPaymentAndContactMessageWithKeys(
                pubkey,
                paymentMessage,
                product,
                true,
                false,
                false,
                false,
                orderId,
                "lightning",
                lnurl,
                undefined,
                meltAmount,
                quantities[product.id] && quantities[product.id]! > 1
                  ? quantities[product.id]
                  : 1,
                orderKeys,
                undefined,
                shippingAddressTag,
                pickupLocationForLightning || undefined,
                undefined,
                undefined,
                undefined,
                // meltAmount is always in sats — tag it as such so the
                // orders dashboard doesn't fall back to the product's
                // listed currency (which would render sats as USD).
                "sats"
              );

              if (
                changeAmount >= 1 &&
                changeProofs &&
                changeProofs.length > 0
              ) {
                // Add delay between messages to prevent browser throttling
                await new Promise((resolve) => setTimeout(resolve, 500));

                const encodedChange = getEncodedToken({
                  mint: spendMint,
                  proofs: changeProofs,
                });
                const changeMessage = "Overpaid fee change: " + encodedChange;
                try {
                  await sendPaymentAndContactMessageWithKeys(
                    pubkey,
                    changeMessage,
                    product,
                    true,
                    false,
                    false,
                    false,
                    orderId,
                    "ecash",
                    encodedChange,
                    undefined,
                    changeAmount,
                    undefined,
                    orderKeys,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    // changeAmount is in sats — tag it so the dashboard
                    // doesn't fall back to the product's listed currency.
                    "sats"
                  );
                  __recoverableTracker.consume(changeProofs);
                  await new Promise((resolve) => setTimeout(resolve, 500));
                } catch (error) {
                  console.error("Failed to send change message:", error);
                }
              }
            } else {
              const unusedProofs = [...keep, ...send, ...meltResponse.change];
              const unusedAmount =
                Array.isArray(unusedProofs) && unusedProofs.length > 0
                  ? unusedProofs.reduce(
                      (acc, current: Proof) => acc + current.amount.toNumber(),
                      0
                    )
                  : 0;
              const unusedToken = getEncodedToken({
                mint: spendMint,
                proofs: unusedProofs,
              });
              let productDetails = "";
              if (product.selectedSize) {
                productDetails += " in size " + product.selectedSize;
              }
              if (product.selectedVolume) {
                if (productDetails) {
                  productDetails += " and a " + product.selectedVolume;
                } else {
                  productDetails += " in a " + product.selectedVolume;
                }
              }
              if (product.selectedWeight) {
                if (productDetails) {
                  productDetails += " and weighing " + product.selectedWeight;
                } else {
                  productDetails += " weighing " + product.selectedWeight;
                }
              }
              if (product.selectedVariant) {
                productDetails +=
                  " (" +
                  (product.variantLabel || "Option") +
                  ": " +
                  product.selectedVariant +
                  ")";
              }
              if (product.selectedBulkOption) {
                if (productDetails) {
                  productDetails +=
                    " (bulk: " + product.selectedBulkOption + " units)";
                } else {
                  productDetails +=
                    " (bulk: " + product.selectedBulkOption + " units)";
                }
              }

              // Add pickup location if available for this specific product
              const pickupLocation =
                selectedPickupLocations[product.id] ||
                data[`pickupLocation_${product.id}`];
              if (pickupLocation) {
                if (productDetails) {
                  productDetails += " (pickup at: " + pickupLocation + ")";
                } else {
                  productDetails += " (pickup at: " + pickupLocation + ")";
                }
              }

              let paymentMessage = "";
              if (unusedToken && unusedProofs) {
                if (quantities[product.id] && quantities[product.id]! > 1) {
                  paymentMessage =
                    "This is a Cashu token payment from " +
                    (userNPub || "a guest buyer") +
                    " for " +
                    quantities[product.id] +
                    " of your " +
                    title +
                    " listing" +
                    productDetails +
                    " on Self-sown: " +
                    unusedToken;
                } else {
                  paymentMessage =
                    "This is a Cashu token payment from " +
                    (userNPub || "a guest buyer") +
                    " for your " +
                    title +
                    " listing" +
                    productDetails +
                    " on Self-sown: " +
                    unusedToken;
                }
                await sendPaymentAndContactMessageWithKeys(
                  pubkey,
                  paymentMessage,
                  product,
                  true,
                  false,
                  false,
                  false,
                  orderId,
                  "ecash",
                  unusedToken,
                  undefined,
                  unusedAmount,
                  quantities[product.id] && quantities[product.id]! > 1
                    ? quantities[product.id]
                    : 1,
                  orderKeys,
                  undefined,
                  shippingAddressTag,
                  pickupLocation || undefined,
                  undefined,
                  undefined,
                  undefined,
                  // unusedAmount is in sats — tag it so the dashboard
                  // doesn't fall back to the product's listed currency.
                  "sats"
                );
                __recoverableTracker.consume(unusedProofs);
              }
            }
          }
        } else {
          let productDetails = "";
          if (product.selectedSize) {
            productDetails += " in size " + product.selectedSize;
          }
          if (product.selectedVolume) {
            if (productDetails) {
              productDetails += " and a " + product.selectedVolume;
            } else {
              productDetails += " in a " + product.selectedVolume;
            }
          }
          if (product.selectedWeight) {
            if (productDetails) {
              productDetails += " and weighing " + product.selectedWeight;
            } else {
              productDetails += " weighing " + product.selectedWeight;
            }
          }
          if (product.selectedVariant) {
            productDetails +=
              " (" +
              (product.variantLabel || "Option") +
              ": " +
              product.selectedVariant +
              ")";
          }
          if (product.selectedBulkOption) {
            if (productDetails) {
              productDetails +=
                " (bulk: " + product.selectedBulkOption + " units)";
            } else {
              productDetails +=
                " (bulk: " + product.selectedBulkOption + " units)";
            }
          }

          // Add pickup location if available for this specific product
          const pickupLocation =
            selectedPickupLocations[product.id] ||
            data[`pickupLocation_${product.id}`];
          if (pickupLocation) {
            if (productDetails) {
              productDetails += " (pickup at: " + pickupLocation + ")";
            } else {
              productDetails += " (pickup at: " + pickupLocation + ")";
            }
          }

          let paymentMessage = "";
          if (sellerToken && sellerProofs) {
            const escrowSuffix = productEscrowId
              ? " The funds are locked in escrow " +
                productEscrowId +
                " until " +
                formatDate((productEscrowExpiresAt ?? 0) * 1000) +
                "; they are released to you when the order completes, otherwise the buyer can reclaim them after that date."
              : null;
            if (quantities[product.id] && quantities[product.id]! > 1) {
              paymentMessage = escrowSuffix
                ? "This is an escrowed Cashu payment from " +
                  (userNPub || "a guest buyer") +
                  " for " +
                  quantities[product.id] +
                  " of your " +
                  title +
                  " listing" +
                  productDetails +
                  " on Self-sown." +
                  escrowSuffix
                : "This is a Cashu token payment from " +
                  (userNPub || "a guest buyer") +
                  " for " +
                  quantities[product.id] +
                  " of your " +
                  title +
                  " listing" +
                  productDetails +
                  " on Self-sown: " +
                  sellerToken;
            } else {
              paymentMessage = escrowSuffix
                ? "This is an escrowed Cashu payment from " +
                  (userNPub || "a guest buyer") +
                  " for your " +
                  title +
                  " listing" +
                  productDetails +
                  " on Self-sown." +
                  escrowSuffix
                : "This is a Cashu token payment from " +
                  (userNPub || "a guest buyer") +
                  " for your " +
                  title +
                  " listing" +
                  productDetails +
                  " on Self-sown: " +
                  sellerToken;
            }
            await sendPaymentAndContactMessageWithKeys(
              pubkey,
              paymentMessage,
              product,
              true,
              false,
              false,
              false,
              orderId,
              productEscrowId ? "escrow" : "ecash",
              productEscrowId ? productEscrowId : sellerToken,
              undefined,
              sellerAmount,
              quantities[product.id] && quantities[product.id]! > 1
                ? quantities[product.id]
                : 1,
              orderKeys,
              undefined,
              shippingAddressTag,
              pickupLocation || undefined,
              undefined,
              undefined,
              undefined,
              // sellerAmount is in sats (Cashu proofs are denominated in
              // sats), so the currency tag must be "sats". Previously
              // this used cartCurrency, which tagged a sats value as USD
              // and rendered as ~1500x in the orders dashboard.
              "sats"
            );
            __recoverableTracker.consume(sellerProofs);
          }
        }

        // Step 2: Send donation message
        if (donationToken) {
          const donationMessage = "Sale donation: " + donationToken;
          const donationRecipient = process.env.NEXT_PUBLIC_SELF_SOWN_PK;
          if (donationRecipient) {
            try {
              const __donationOk = await sendPaymentAndContactMessage(
                donationRecipient,
                donationMessage,
                product,
                false,
                false,
                true
              );
              if (__donationOk) __recoverableTracker.consume(donationProofs);
              await new Promise((resolve) => setTimeout(resolve, 500));
            } catch (error) {
              console.error("Failed to send donation message:", error);
            }
          } else {
            console.warn(
              "NEXT_PUBLIC_SELF_SOWN_PK not set; skipping donation message."
            );
          }
        }

        // Step 2.5: Send beef donation if applicable
        if (beefDonationToken && beefDonationAmount > 0) {
          const beefInitNpub =
            process.env.NEXT_PUBLIC_BEEF_INITIATIVE_NPUB || "";
          let beefInitHex = "";
          try {
            beefInitHex = nip19.decode(beefInitNpub).data as string;
          } catch {
            console.error("Invalid NEXT_PUBLIC_BEEF_INITIATIVE_NPUB");
          }
          if (beefInitHex) {
            let beefPaidViaLightning = false;
            const beefProfile = profileContext.profileData.get(beefInitHex);
            const beefLnAddress = beefProfile?.content?.lud16 || "";

            if (
              beefLnAddress &&
              beefLnAddress !== "" &&
              beefDonationProofs.length > 0
            ) {
              try {
                const beefLnAmount = Math.floor(beefDonationAmount * 0.98 - 2);
                if (beefLnAmount > 0) {
                  const ln = new LightningAddress(beefLnAddress);
                  await wallet.loadMint();
                  await ln.fetch();
                  const invoice = await ln.requestInvoice({
                    satoshi: beefLnAmount,
                  });
                  const meltQuote = await wallet.createMeltQuoteBolt11(
                    invoice.paymentRequest
                  );
                  if (meltQuote) {
                    const meltQuoteTotal =
                      meltQuote.amount.toNumber() +
                      meltQuote.fee_reserve.toNumber();
                    const __swapOutcomeB_0 = await safeSwap(
                      wallet,
                      meltQuoteTotal,
                      beefDonationProofs,
                      { sendConfig: { includeFees: true } }
                    );
                    if (__swapOutcomeB_0.status !== "swapped") {
                      throw new Error(
                        __swapOutcomeB_0.errorMessage ??
                          `Swap did not complete (${__swapOutcomeB_0.status})`
                      );
                    }
                    const { keep, send } = __swapOutcomeB_0;
                    __recoverableTracker.replaceFromSwap(
                      beefDonationProofs,
                      keep,
                      send
                    );
                    const __meltOutcome_1 = await safeMeltProofs(
                      wallet,
                      meltQuote,
                      send
                    );
                    if (__meltOutcome_1.status !== "paid") {
                      throw new Error(
                        __meltOutcome_1.errorMessage ??
                          `Melt outcome ${__meltOutcome_1.status}`
                      );
                    }
                    __recoverableTracker.replaceFromMelt(
                      send,
                      __meltOutcome_1.changeProofs
                    );
                    beefPaidViaLightning = true;
                  }
                }
              } catch (error) {
                console.error(
                  "Failed to pay beef donation via Lightning, falling back to ecash:",
                  error
                );
              }
            }

            if (!beefPaidViaLightning) {
              const beefDonationMessage =
                "Beef Initiative donation (" +
                beefDonationPercentage +
                "%) from purchase of " +
                title +
                " by " +
                (userNPub || "a guest buyer") +
                " on Self-sown: " +
                beefDonationToken;
              try {
                const __beefOk = await sendPaymentAndContactMessage(
                  beefInitHex,
                  beefDonationMessage,
                  product,
                  false,
                  false,
                  true
                );
                if (__beefOk) __recoverableTracker.consume(beefDonationProofs);
                await new Promise((resolve) => setTimeout(resolve, 500));
              } catch (error) {
                console.error("Failed to send beef donation message:", error);
              }
            }
          }
        }

        // Step 3: Send additional info message
        if (required && required !== "" && data.additionalInfo) {
          // Add delay before additional info message
          await new Promise((resolve) => setTimeout(resolve, 500));

          const additionalMessage =
            "Additional customer information: " + data.additionalInfo;
          try {
            await sendPaymentAndContactMessageWithKeys(
              pubkey,
              additionalMessage,
              product,
              false,
              false,
              false,
              false,
              orderId,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              orderKeys,
              undefined,
              undefined,
              undefined,
              donationAmount,
              donationPercentage
            );
            await new Promise((resolve) => setTimeout(resolve, 500));
          } catch (error) {
            console.error("Failed to send additional info message:", error);
          }
        }

        // Send herdshare agreement if product has one
        if (product.herdshareAgreement) {
          // Add delay before herdshare message
          await new Promise((resolve) => setTimeout(resolve, 500));

          const herdshareMessage =
            "To finalize your purchase, sign and send the following herdshare agreement for the dairy: " +
            product.herdshareAgreement;
          await sendPaymentAndContactMessageWithKeys(
            userPubkey!,
            herdshareMessage,
            product,
            false,
            false,
            false,
            true,
            orderId,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            orderKeys
          );
        }

        // Step 4: Handle shipping and contact information
        const productShippingType = shippingTypes[product.id];
        const shouldUseShipping =
          formType === "shipping" ||
          (formType === "combined" &&
            (productShippingType !== "Free/Pickup" ||
              ((productShippingType === "Free/Pickup" ||
                productShippingType === "Added Cost/Pickup") &&
                shippingPickupPreference === "shipping")));

        const shouldUseContact =
          formType === "contact" ||
          (formType === "combined" &&
            (productShippingType === "N/A" ||
              productShippingType === "Pickup" ||
              ((productShippingType === "Free/Pickup" ||
                productShippingType === "Added Cost/Pickup") &&
                shippingPickupPreference === "contact")));

        if (
          shouldUseShipping &&
          data.shippingName &&
          data.shippingAddress &&
          data.shippingCity &&
          data.shippingPostalCode &&
          data.shippingState &&
          data.shippingCountry
        ) {
          // Shipping information provided
          if (
            productShippingType === "Added Cost" ||
            productShippingType === "Free" ||
            productShippingType === "Free/Pickup" ||
            productShippingType === "Added Cost/Pickup"
          ) {
            let productDetails = "";
            if (product.selectedSize) {
              productDetails += " in size " + product.selectedSize;
            }
            if (product.selectedVolume) {
              if (productDetails) {
                productDetails += " and a " + product.selectedVolume;
              } else {
                productDetails += " in a " + product.selectedVolume;
              }
            }
            if (product.selectedWeight) {
              if (productDetails) {
                productDetails += " and weighing " + product.selectedWeight;
              } else {
                productDetails += " weighing " + product.selectedWeight;
              }
            }
            if (product.selectedVariant) {
              productDetails +=
                " (" +
                (product.variantLabel || "Option") +
                ": " +
                product.selectedVariant +
                ")";
            }
            if (product.selectedBulkOption) {
              if (productDetails) {
                productDetails +=
                  " (bulk: " + product.selectedBulkOption + " units)";
              } else {
                productDetails +=
                  " (bulk: " + product.selectedBulkOption + " units)";
              }
            }

            // Add pickup location if available for this specific product
            const pickupLocation =
              selectedPickupLocations[product.id] ||
              data[`pickupLocation_${product.id}`];
            if (pickupLocation) {
              if (productDetails) {
                productDetails += " (pickup at: " + pickupLocation + ")";
              } else {
                productDetails += " (pickup at: " + pickupLocation + ")";
              }
            }

            let contactMessage = "";
            if (!data.shippingUnitNo) {
              contactMessage =
                "Please ship the product" +
                productDetails +
                " to " +
                data.shippingName +
                " at " +
                data.shippingAddress +
                ", " +
                data.shippingCity +
                ", " +
                data.shippingPostalCode +
                ", " +
                data.shippingState +
                ", " +
                data.shippingCountry +
                ".";
            } else {
              contactMessage =
                "Please ship the product" +
                productDetails +
                " to " +
                data.shippingName +
                " at " +
                data.shippingAddress +
                " " +
                data.shippingUnitNo +
                ", " +
                data.shippingCity +
                ", " +
                data.shippingPostalCode +
                ", " +
                data.shippingState +
                ", " +
                data.shippingCountry +
                ".";
            }
            const addressTagForShipping = data.shippingUnitNo
              ? `${data.shippingName}, ${data.shippingAddress}, ${data.shippingUnitNo}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`
              : `${data.shippingName}, ${data.shippingAddress}, ${data.shippingCity}, ${data.shippingState}, ${data.shippingPostalCode}, ${data.shippingCountry}`;
            await sendPaymentAndContactMessageWithKeys(
              pubkey,
              contactMessage,
              product,
              false,
              false,
              false,
              false,
              orderId,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              orderKeys,
              undefined,
              addressTagForShipping,
              pickupLocation || undefined,
              donationAmount,
              donationPercentage
            );

            if (userPubkey) {
              const receiptMessage =
                "Your order for " +
                title +
                productDetails +
                " was processed successfully! If applicable, you should be receiving delivery information from " +
                nip19.npubEncode(product.pubkey) +
                " as soon as they review your order.";

              // Add delay between messages
              await new Promise((resolve) => setTimeout(resolve, 500));

              await sendPaymentAndContactMessageWithKeys(
                userPubkey,
                receiptMessage,
                product,
                false,
                true,
                false,
                false,
                orderId,
                undefined,
                undefined,
                undefined,
                sellerAmount,
                quantities[product.id] || 1,
                orderKeys,
                undefined,
                shippingAddressTag,
                pickupLocation || undefined,
                donationAmount,
                donationPercentage,
                undefined,
                // sellerAmount is in sats — see matching comment on the cashu
                // payment message above. Tagging this as cartCurrency rendered
                // sats as USD (~1500x) in the orders dashboard.
                "sats"
              );
            }
          }
        } else if (
          shouldUseContact &&
          (productShippingType === "N/A" ||
            productShippingType === "Pickup" ||
            productShippingType === "Free/Pickup" ||
            productShippingType === "Added Cost/Pickup")
        ) {
          await sendInquiryDM(pubkey, title);

          let productDetails = "";
          if (product.selectedSize) {
            productDetails += " in size " + product.selectedSize;
          }
          if (product.selectedVolume) {
            if (productDetails) {
              productDetails += " and a " + product.selectedVolume;
            } else {
              productDetails += " in a " + product.selectedVolume;
            }
          }
          if (product.selectedWeight) {
            if (productDetails) {
              productDetails += " and weighing " + product.selectedWeight;
            } else {
              productDetails += " weighing " + product.selectedWeight;
            }
          }
          if (product.selectedVariant) {
            productDetails +=
              " (" +
              (product.variantLabel || "Option") +
              ": " +
              product.selectedVariant +
              ")";
          }
          if (product.selectedBulkOption) {
            if (productDetails) {
              productDetails +=
                " (bulk: " + product.selectedBulkOption + " units)";
            } else {
              productDetails +=
                " (bulk: " + product.selectedBulkOption + " units)";
            }
          }

          const pickupLocation =
            selectedPickupLocations[product.id] ||
            data[`pickupLocation_${product.id}`];
          if (pickupLocation) {
            if (productDetails) {
              productDetails += " (pickup at: " + pickupLocation + ")";
            } else {
              productDetails += " (pickup at: " + pickupLocation + ")";
            }
          }

          if (userPubkey) {
            const receiptMessage =
              "Your order for " +
              title +
              productDetails +
              " was processed successfully! If applicable, you should be receiving delivery information from " +
              nip19.npubEncode(product.pubkey) +
              " as soon as they review your order.";

            // Add delay between messages
            await new Promise((resolve) => setTimeout(resolve, 500));

            await sendPaymentAndContactMessageWithKeys(
              userPubkey,
              receiptMessage,
              product,
              false,
              true,
              false,
              false,
              orderId,
              undefined,
              undefined,
              undefined,
              sellerAmount,
              quantities[product.id] || 1,
              orderKeys,
              undefined,
              shippingAddressTag,
              pickupLocation || undefined,
              donationAmount,
              donationPercentage,
              undefined,
              // sellerAmount is in sats — see matching comment on the cashu
              // payment message above. Tagging this as cartCurrency rendered
              // sats as USD (~1500x) in the orders dashboard.
              "sats"
            );
          }
        } else {
          // Step 5: Always send final receipt message
          let productDetails = "";
          if (product.selectedSize) {
            productDetails += " in size " + product.selectedSize;
          }
          if (product.selectedVolume) {
            if (productDetails) {
              productDetails += " and a " + product.selectedVolume;
            } else {
              productDetails += " in a " + product.selectedVolume;
            }
          }
          if (product.selectedWeight) {
            if (productDetails) {
              productDetails += " and weighing " + product.selectedWeight;
            } else {
              productDetails += " weighing " + product.selectedWeight;
            }
          }
          if (product.selectedVariant) {
            productDetails +=
              " (" +
              (product.variantLabel || "Option") +
              ": " +
              product.selectedVariant +
              ")";
          }
          if (product.selectedBulkOption) {
            if (productDetails) {
              productDetails +=
                " (bulk: " + product.selectedBulkOption + " units)";
            } else {
              productDetails +=
                " (bulk: " + product.selectedBulkOption + " units)";
            }
          }

          // Add pickup location if available for this specific product
          const pickupLocation =
            selectedPickupLocations[product.id] ||
            data[`pickupLocation_${product.id}`];
          if (pickupLocation) {
            if (productDetails) {
              productDetails += " (pickup at: " + pickupLocation + ")";
            } else {
              productDetails += " (pickup at: " + pickupLocation + ")";
            }
          }

          const receiptMessage =
            "Thank you for your purchase of " +
            title +
            productDetails +
            " from " +
            nip19.npubEncode(product.pubkey) +
            ".";
          await sendPaymentAndContactMessageWithKeys(
            userPubkey!,
            receiptMessage,
            product,
            false,
            true,
            false,
            false,
            orderId,
            undefined,
            undefined,
            undefined,
            sellerAmount,
            quantities[product.id] || 1,
            orderKeys,
            undefined,
            shippingAddressTag,
            pickupLocation || undefined,
            donationAmount,
            donationPercentage,
            undefined,
            // sellerAmount is in sats — see matching comment on the cashu
            // payment message above. Tagging this as cartCurrency rendered
            // sats as USD (~1500x) in the orders dashboard.
            "sats"
          );
        }
      }
    } catch (err) {
      // Use the actual mint we swapped/melted against, not mints[0]. In
      // multi-mint wallets the spend mint may differ from the default, and
      // stashing recovered proofs under the wrong mint would mis-attribute
      // their keysets and they'd present as an unusable balance.
      throw new SendTokensRecoverableError(
        err instanceof Error ? err.message : "sendTokens failed",
        __recoverableTracker.getProofs(),
        spendMint || mints[0]!,
        err
      );
    }
  };

  const handleCopyInvoice = async () => {
    await copyToClipboard(invoice);
    setCopiedToClipboard(true);
    setTimeout(() => {
      setCopiedToClipboard(false);
    }, 2100);
  };

  const convertShippingToSats = async (
    product: ProductData
  ): Promise<number> => {
    const shippingCost = product.shippingCost || 0;
    if (shippingCost === 0) return 0;

    // Shipping is denominated in the shipping-tag currency, which may differ
    // from the product's price currency (e.g. USD product with sats shipping).
    // Falling back to product.currency only when the shipping-tag currency is
    // missing on legacy listings.
    const shippingCurrency = (
      product.shippingCurrency ||
      product.currency ||
      ""
    ).toLowerCase();

    if (shippingCurrency === "sats" || shippingCurrency === "sat") {
      return shippingCost;
    }

    if (shippingCurrency === "btc") {
      return shippingCost * 100000000;
    }

    try {
      const currencyData = {
        amount: shippingCost,
        currency: product.shippingCurrency || product.currency,
      };
      const { getSatoshiValue } = await import("@getalby/lightning-tools");
      const numSats = await getSatoshiValue(currencyData);
      return Math.round(numSats);
    } catch (err) {
      console.error("Error converting shipping cost to sats:", err);
      return 0;
    }
  };

  const singleSellerShopProfile =
    isSingleSeller && singleSellerPubkey
      ? shopContext.shopData.get(singleSellerPubkey)
      : undefined;
  const pmDiscounts =
    singleSellerShopProfile?.content?.paymentMethodDiscounts || {};

  const getMethodDiscountedCosts = (methodKey: string) => {
    const pct = pmDiscounts[methodKey] || 0;
    if (pct <= 0)
      return {
        nativeTotal: nativeTotalCost,
        satsTotal: totalCost,
      };
    let nativeMethodSubtotal = 0;
    if (!isSatsCart && nativeCostsPerProduct) {
      products.forEach((product) => {
        const productNative = nativeCostsPerProduct[product.id] || 0;
        nativeMethodSubtotal += productNative * (1 - pct / 100);
      });
    } else {
      products.forEach((product) => {
        const satsPrice = totalCostsInSats[product.id] || 0;
        nativeMethodSubtotal += satsPrice * (1 - pct / 100);
      });
    }
    let nativeShipping = 0;
    if (
      formType === "shipping" ||
      (formType === "combined" && shippingPickupPreference === "shipping")
    ) {
      if (!isSatsCart) {
        // Use the FX-converted total computed in the nativeTotalCost effect so
        // shipping in a different currency (e.g. sats shipping on a USD cart)
        // doesn't get added as if it were already in cart-currency units.
        nativeShipping = nativeShippingTotal;
      } else {
        const sellersSeen = new Set<string>();
        products.forEach((product) => {
          if (sellersSeen.has(product.pubkey)) return;
          sellersSeen.add(product.pubkey);
          if (sellerFreeShippingStatus[product.pubkey]?.qualifies) return;
          const sellerProducts = products.filter(
            (p) => p.pubkey === product.pubkey
          );
          let sellerShipping: number;
          if (sellerProducts.length > 1) {
            const { highestShippingCost } = getConsolidatedShippingForSeller(
              product.pubkey
            );
            sellerShipping = highestShippingCost;
          } else {
            sellerShipping = getEffectiveSingleProductShipping(product).cost;
          }
          nativeShipping += applyShippingDiscount(
            sellerShipping,
            product.pubkey
          );
        });
      }
    }
    const nativeMethodTotal =
      Math.round((nativeMethodSubtotal + nativeShipping) * 100) / 100;
    const ratio =
      nativeTotalCost && nativeTotalCost > 0
        ? nativeMethodTotal / nativeTotalCost
        : nativeMethodSubtotal / (subtotalCost > 0 ? subtotalCost : 1);
    const satsMethodTotal = Math.round(totalCost * ratio);
    return {
      nativeTotal: !isSatsCart && cartCurrency ? nativeMethodTotal : null,
      satsTotal: isSatsCart
        ? Math.round(nativeMethodSubtotal + nativeShipping)
        : satsMethodTotal,
    };
  };

  const bitcoinCosts = getMethodDiscountedCosts("bitcoin");
  const stripeCosts = getMethodDiscountedCosts("stripe");
  const getFiatMethodCosts = (fiatKey: string) =>
    getMethodDiscountedCosts(fiatKey);

  // Square card eligibility (single-seller only). The cart's charge currency
  // must match the seller's Square location currency; sats/BTC carts are only
  // eligible when that location settles in USD (the server converts). Square
  // does not support Subscribe & Save in v1, so subscription carts are excluded.
  const squareCardEligible = useMemo(() => {
    if (!isSingleSeller || !isSquareMerchant || !squareSellerStatus)
      return false;
    if (hasActiveSubscription) return false;
    const loc = squareSellerStatus.currency;
    if (!loc) return false;
    if (isSatsCart) return loc === "USD";
    if (!cartCurrency) return false;
    return cartCurrency.toUpperCase() === loc;
  }, [
    isSingleSeller,
    isSquareMerchant,
    squareSellerStatus,
    hasActiveSubscription,
    isSatsCart,
    cartCurrency,
  ]);

  // Multi-seller card eligibility. A multi-seller cart can complete card
  // checkout when EVERY seller has a usable card processor (Stripe or Square)
  // and at least one is Square — otherwise the existing all-Stripe multi-merchant
  // flow handles it. Each Square seller is charged separately on their own
  // account, so each Square seller's location currency must match the cart's
  // charge currency (or settle in USD for sats carts). Subscriptions aren't
  // supported across the sequential per-seller flow in v1.
  const multiSellerCardEligible = useMemo(() => {
    return computeMultiSellerCardEligible({
      isSingleSeller,
      hasActiveSubscription,
      uniqueSellerPubkeys,
      sellerCardProcessors,
      isSatsCart,
      cartCurrency,
    });
  }, [
    isSingleSeller,
    hasActiveSubscription,
    uniqueSellerPubkeys,
    sellerCardProcessors,
    isSatsCart,
    cartCurrency,
  ]);

  // Per-seller card charge = items + that seller's discounted shipping.
  // Delegates to the pure `computeSellerCardCharge` helper (covered by its own
  // unit tests) so the exact per-seller amount stays verifiable in isolation.
  const getSellerCardCharge = (
    pubkey: string
  ): { amount: number; currency: string } =>
    computeSellerCardCharge({
      pubkey,
      products,
      isSatsCart,
      cartCurrency,
      nativeCostsPerProduct,
      nativeShippingPerSeller,
      totalCostsInSats,
      shippingCostsInSats,
    });

  // Watch shipping address fields and request a Stripe Tax calculation
  // once a country + postal code are present. Debounced to avoid hammering
  // the API on every keystroke. Resets to zero when shipping form isn't
  // active or when the cart isn't Stripe-eligible.
  useEffect(() => {
    // Sales tax is single-seller only in v1 — multi-merchant carts can't honor
    // each seller's separate tax registrations, so only request a calculation
    // for a single Stripe seller.
    const stripeAvailable = isSingleSeller && isStripeMerchant;
    const isShippingForm = formType === "shipping" || formType === "combined";

    if (!stripeAvailable || !isShippingForm) {
      if (salesTaxSmallest !== 0 || salesTaxNative !== 0) {
        setSalesTaxSmallest(0);
        setSalesTaxNative(0);
        setSalesTaxCurrency("");
        setTaxCalculationId(null);
      }
      return;
    }

    const country = (watchedValues?.Country || "").toString().trim();
    const postal = (watchedValues?.["Postal Code"] || "").toString().trim();
    const city = (watchedValues?.City || "").toString().trim();
    const state = (watchedValues?.["State/Province"] || "").toString().trim();
    const line1 = (watchedValues?.Address || "").toString().trim();
    const line2 = (watchedValues?.Unit || "").toString().trim();

    if (!country || !postal) {
      if (salesTaxSmallest !== 0) {
        setSalesTaxSmallest(0);
        setSalesTaxNative(0);
        setSalesTaxCurrency("");
        setTaxCalculationId(null);
      }
      return;
    }

    const stripeAmt =
      stripeCosts.nativeTotal !== null && cartCurrency
        ? stripeCosts.nativeTotal
        : stripeCosts.satsTotal;
    const stripeCur =
      stripeCosts.nativeTotal !== null && cartCurrency ? cartCurrency : "sats";
    const isMM = !isSingleSeller && allSellersHaveStripe;

    if (!stripeAmt || stripeAmt <= 0) return;

    let cancelled = false;
    setIsCalculatingTax(true);
    const calculateTax = async () => {
      try {
        const res = await fetch("/api/stripe/calculate-tax", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: stripeAmt,
            currency: stripeCur,
            shippingAddress: {
              line1: line1 || undefined,
              line2: line2 || undefined,
              city: city || undefined,
              state: state || undefined,
              postal_code: postal,
              country,
            },
            sellerPubkey: singleSellerPubkey || undefined,
            isMultiMerchant: isMM,
          }),
        });
        if (cancelled) return;
        const data = await res.json();
        if (
          res.ok &&
          data?.success &&
          typeof data.taxAmountSmallest === "number" &&
          data.taxAmountSmallest > 0
        ) {
          const denom = data.isZeroDecimal ? 1 : 100;
          setSalesTaxSmallest(data.taxAmountSmallest);
          setSalesTaxNative(data.taxAmountSmallest / denom);
          setSalesTaxCurrency(data.currency || stripeCur);
          setTaxCalculationId(data.calculationId || null);
        } else {
          setSalesTaxSmallest(0);
          setSalesTaxNative(0);
          setSalesTaxCurrency("");
          setTaxCalculationId(null);
        }
      } catch {
        if (!cancelled) {
          setSalesTaxSmallest(0);
          setSalesTaxNative(0);
          setSalesTaxCurrency("");
          setTaxCalculationId(null);
        }
      } finally {
        if (!cancelled) setIsCalculatingTax(false);
      }
    };
    const t = setTimeout(() => void calculateTax(), 600);
    return () => {
      cancelled = true;
      clearTimeout(t);
      setIsCalculatingTax(false);
    };
  }, [
    watchedValues?.Country,
    watchedValues?.["Postal Code"],
    watchedValues?.["State/Province"],
    watchedValues?.City,
    watchedValues?.Address,
    watchedValues?.Unit,
    formType,
    isSingleSeller,
    isStripeMerchant,
    allSellersHaveStripe,
    stripeCosts.nativeTotal,
    stripeCosts.satsTotal,
    cartCurrency,
    singleSellerPubkey,
  ]);

  // Address verification (Shippo) — debounced, US only, non-blocking.
  useEffect(() => {
    const isShippingForm = formType === "shipping" || formType === "combined";
    if (!isShippingForm) {
      if (addressVerification.status !== "idle") {
        setAddressVerification({ status: "idle", messages: [] });
      }
      return;
    }
    const country = (watchedValues?.Country || "").toString().trim();
    const postal = (watchedValues?.["Postal Code"] || "").toString().trim();
    const city = (watchedValues?.City || "").toString().trim();
    const state = (watchedValues?.["State/Province"] || "").toString().trim();
    const line1 = (watchedValues?.Address || "").toString().trim();
    const line2 = (watchedValues?.Unit || "").toString().trim();

    if (country.toUpperCase() !== "US" && country.toUpperCase() !== "USA") {
      if (addressVerification.status !== "idle") {
        setAddressVerification({ status: "idle", messages: [] });
      }
      return;
    }
    if (!postal || !line1 || !city || !state) return;

    let cancelled = false;
    setAddressVerification((prev) =>
      prev.status === "checking" ? prev : { ...prev, status: "checking" }
    );
    const verifyAddress = async () => {
      try {
        const res = await fetch("/api/shipping/verify-address", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            street1: line1,
            street2: line2 || undefined,
            city,
            state,
            zip: postal,
            country: "US",
            sellerPubkey: products[0]?.pubkey,
          }),
        });
        if (cancelled) return;
        const data = await res.json();
        if (!data || data.success === false) {
          setAddressVerification({
            status: "issues",
            messages: (data?.messages || []).map(
              (m: { text?: string }) => m.text || "Unknown issue"
            ),
          });
          return;
        }
        if (data.valid) {
          // Compare suggested vs entered; show "use suggested" if different
          const changed =
            (data.street1 || "").toUpperCase() !== line1.toUpperCase() ||
            (data.city || "").toUpperCase() !== city.toUpperCase() ||
            (data.state || "").toUpperCase() !== state.toUpperCase() ||
            (data.zip || "").split("-")[0] !== postal.split("-")[0];
          if (changed) {
            setAddressVerification({
              status: "issues",
              messages: ["USPS suggests a corrected address."],
              suggestion: {
                street1: data.street1,
                street2: data.street2,
                city: data.city,
                state: data.state,
                zip: data.zip,
                country: data.country || "US",
              },
            });
          } else {
            setAddressVerification({ status: "verified", messages: [] });
          }
        } else {
          setAddressVerification({
            status: "issues",
            messages:
              (data.messages || []).map(
                (m: { text?: string }) => m.text || "Unknown issue"
              ) || [],
          });
        }
      } catch {
        if (!cancelled)
          setAddressVerification({ status: "idle", messages: [] });
      }
    };
    const t = setTimeout(() => void verifyAddress(), 700);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [
    watchedValues?.Country,
    watchedValues?.["Postal Code"],
    watchedValues?.["State/Province"],
    watchedValues?.City,
    watchedValues?.Address,
    watchedValues?.Unit,
    formType,
  ]);

  // Live USPS shipping rates (Shippo) — debounced, per seller.
  // For each seller whose products all carry ship_from_zip + parcel.weightOz
  // we ask Shippo for the cheapest USPS rate to the buyer's address.
  useEffect(() => {
    const isShippingForm = formType === "shipping" || formType === "combined";
    if (!isShippingForm) {
      if (liveShippingBySeller.size > 0) setLiveShippingBySeller(new Map());
      return;
    }
    const country = (watchedValues?.Country || "").toString().trim();
    const postal = (watchedValues?.["Postal Code"] || "").toString().trim();
    const city = (watchedValues?.City || "").toString().trim();
    const state = (watchedValues?.["State/Province"] || "").toString().trim();
    const line1 = (watchedValues?.Address || "").toString().trim();

    if (country.toUpperCase() !== "US" && country.toUpperCase() !== "USA") {
      if (liveShippingBySeller.size > 0) setLiveShippingBySeller(new Map());
      return;
    }
    if (!postal || !line1 || !city || !state) {
      if (liveShippingBySeller.size > 0) setLiveShippingBySeller(new Map());
      return;
    }

    // Bucket products by seller and identify which sellers are eligible.
    const productsBySeller = new Map<string, ProductData[]>();
    for (const p of products) {
      if (!productsBySeller.has(p.pubkey)) productsBySeller.set(p.pubkey, []);
      productsBySeller.get(p.pubkey)!.push(p);
    }

    const eligibleSellers: Array<{
      pubkey: string;
      fromZip: string;
      fromCountry: string;
      totalWeightOz: number;
      maxLengthIn?: number;
      maxWidthIn?: number;
      maxHeightIn?: number;
    }> = [];

    for (const [pubkey, sellerProducts] of productsBySeller) {
      // Free-shipping threshold or non-shipping form types: skip live rates.
      if (sellerFreeShippingStatus[pubkey]?.qualifies) continue;
      // Require every product to carry origin zip + parcel weight.
      const allHaveData = sellerProducts.every(
        (p) =>
          p.shipFromZip &&
          (p.shipFromCountry || "US").toUpperCase() === "US" &&
          p.packageWeightOz &&
          p.packageWeightOz > 0
      );
      if (!allHaveData) continue;
      // All sellerProducts must share the same origin zip (different origins
      // would mean separate shipments; we treat as ineligible for v1).
      const fromZip = sellerProducts[0]!.shipFromZip!;
      if (!sellerProducts.every((p) => p.shipFromZip === fromZip)) continue;
      let totalWeight = 0;
      let maxL: number | undefined;
      let maxW: number | undefined;
      let maxH: number | undefined;
      for (const p of sellerProducts) {
        const qty = quantities[p.id] || 1;
        totalWeight += (p.packageWeightOz || 0) * qty;
        if (p.packageLengthIn && (!maxL || p.packageLengthIn > maxL))
          maxL = p.packageLengthIn;
        if (p.packageWidthIn && (!maxW || p.packageWidthIn > maxW))
          maxW = p.packageWidthIn;
        if (p.packageHeightIn && (!maxH || p.packageHeightIn > maxH))
          maxH = p.packageHeightIn;
      }
      // USPS max ~1120 oz (70 lb). Cap to avoid 4xx; users with bigger
      // shipments stay on static cost.
      if (totalWeight > 1120) continue;
      eligibleSellers.push({
        pubkey,
        fromZip,
        fromCountry: "US",
        totalWeightOz: totalWeight,
        maxLengthIn: maxL,
        maxWidthIn: maxW,
        maxHeightIn: maxH,
      });
    }

    if (eligibleSellers.length === 0) {
      if (liveShippingBySeller.size > 0) setLiveShippingBySeller(new Map());
      return;
    }

    let cancelled = false;
    setIsFetchingLiveRates(true);
    const fetchLiveRates = async () => {
      try {
        const next = new Map<string, LiveShippingEntry>();
        await Promise.all(
          eligibleSellers.map(async (seller) => {
            try {
              const res = await fetch("/api/shipping/rates", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  from: {
                    street1: "Unknown",
                    city: "Unknown",
                    state: "",
                    zip: seller.fromZip,
                    country: seller.fromCountry,
                  },
                  to: {
                    street1: line1,
                    city,
                    state,
                    zip: postal,
                    country: "US",
                  },
                  parcel: {
                    weightOz: seller.totalWeightOz,
                    lengthIn: seller.maxLengthIn,
                    widthIn: seller.maxWidthIn,
                    heightIn: seller.maxHeightIn,
                  },
                  carriers: ["USPS"],
                  sellerPubkey: seller.pubkey,
                }),
              });
              const data = await res.json();
              if (
                data?.success &&
                data.cheapest &&
                typeof data.cheapest.rate === "number"
              ) {
                next.set(seller.pubkey, {
                  amountUsd: data.cheapest.rate,
                  shipmentId: data.shipmentId,
                  rateId: data.cheapest.id,
                  service: data.cheapest.service,
                  carrier: data.cheapest.carrier,
                });
              }
            } catch {
              // Per-seller failure — fall back to static for that seller.
            }
          })
        );
        if (cancelled) return;
        setLiveShippingBySeller(next);
      } finally {
        if (!cancelled) setIsFetchingLiveRates(false);
      }
    };
    const t = setTimeout(() => void fetchLiveRates(), 700);
    return () => {
      cancelled = true;
      clearTimeout(t);
      setIsFetchingLiveRates(false);
    };
  }, [
    watchedValues?.Country,
    watchedValues?.["Postal Code"],
    watchedValues?.["State/Province"],
    watchedValues?.City,
    watchedValues?.Address,
    formType,
    products,
    quantities,
    sellerFreeShippingStatus,
  ]);

  const bitcoinDiscountPct = pmDiscounts["bitcoin"] || 0;
  const stripeDiscountPct = pmDiscounts["stripe"] || 0;

  const getDiscountLabel = (pct: number) => {
    if (pct <= 0) return "";
    return ` (${pct}% off)`;
  };

  const formatCartMethodCost = (
    native: number | null,
    sats: number,
    mode: "lightning" | "card",
    options: { stripeFloor?: boolean } = {}
  ) => {
    if (mode === "lightning") {
      return native !== null && cartCurrency
        ? `${formatWithCommas(native, cartCurrency)} (≈ ${formatWithCommas(
            sats,
            "sats"
          )})`
        : formatWithCommas(sats, "sats");
    }
    // Card / Stripe path — surface Stripe's $0.50 minimum-charge floor.
    const stripeFloor = options.stripeFloor === true;
    if (native !== null && cartCurrency) {
      if (stripeFloor) {
        const display = applyStripeFloor(native, cartCurrency);
        const note = isAtStripeFloor(native, cartCurrency)
          ? " · Stripe minimum"
          : "";
        return `${formatWithCommas(display, cartCurrency)}${note}`;
      }
      return formatWithCommas(native, cartCurrency);
    }
    if (usdEstimate != null && totalCost > 0) {
      const ratio = sats / totalCost;
      const rawMethodUsd = Math.ceil(usdEstimate * ratio * 100) / 100;
      const methodUsd = stripeFloor
        ? Math.max(STRIPE_MINIMUM_CHARGE_USD, rawMethodUsd)
        : rawMethodUsd;
      const note =
        stripeFloor && rawMethodUsd < STRIPE_MINIMUM_CHARGE_USD
          ? " · Stripe minimum"
          : "";
      return `${formatWithCommas(sats, "sats")} (≈ ${formatWithCommas(
        methodUsd,
        "USD"
      )}${note})`;
    }
    return formatWithCommas(sats, "sats");
  };

  const formattedLightningCost = formatCartMethodCost(
    bitcoinCosts.nativeTotal,
    bitcoinCosts.satsTotal,
    "lightning"
  );

  // Sales tax is only charged on the Stripe (card) payment, so it's added to
  // the card button amount — never to Lightning/Cashu/manual-fiat buttons.
  const formattedCardCost = formatCartMethodCost(
    stripeCosts.nativeTotal !== null
      ? stripeCosts.nativeTotal + salesTaxNative
      : stripeCosts.nativeTotal,
    stripeCosts.satsTotal,
    "card",
    { stripeFloor: true }
  );

  const getFormattedFiatCost = (fiatKey: string) => {
    const costs = getFiatMethodCosts(fiatKey);
    return formatCartMethodCost(costs.nativeTotal, costs.satsTotal, "card", {
      stripeFloor: true,
    });
  };

  const handleSelectShippingPreference = async () => {
    // The selector stays visible as a persistent toggle so the
    // buyer can flip the preference back and forth; the form
    // below reacts to the change.
    setShippingPickupPreference("shipping");
    let shippingTotal = 0;
    const processedSellers = new Set<string>();

    for (const product of products) {
      const sellerPubkey = product.pubkey;
      const productShippingType = shippingTypes[product.id];
      if (sellerFreeShippingStatus[sellerPubkey]?.qualifies) continue;
      if (
        productShippingType === "Added Cost" ||
        productShippingType === "Free" ||
        productShippingType === "Free/Pickup"
      ) {
        if (!processedSellers.has(sellerPubkey)) {
          processedSellers.add(sellerPubkey);
          const sellerProducts = products.filter(
            (p) =>
              p.pubkey === sellerPubkey &&
              (shippingTypes[p.id] === "Added Cost" ||
                shippingTypes[p.id] === "Free" ||
                shippingTypes[p.id] === "Free/Pickup")
          );
          if (sellerProducts.length > 1) {
            const { highestShippingProduct } =
              getConsolidatedShippingForSeller(sellerPubkey);
            if (highestShippingProduct) {
              const shippingCostInSats = await convertShippingToSats(
                highestShippingProduct
              );
              shippingTotal += Math.ceil(
                applyShippingDiscount(shippingCostInSats, sellerPubkey)
              );
            }
          } else {
            const eff = getEffectiveSingleProductShipping(product);
            const shippingCostInSats = await convertShippingToSats(
              eff.syntheticProduct
            );
            shippingTotal += Math.ceil(
              applyShippingDiscount(shippingCostInSats, sellerPubkey)
            );
          }
        }
      }
    }

    setTotalCost(subtotalCost + shippingTotal);
  };

  const handleConfirmFiatPayment = async () => {
    const confirmed = isSingleSeller
      ? fiatPaymentConfirmed
      : allMultiFiatConfirmed;
    if (confirmed) {
      setShowFiatPaymentInstructions(false);
      const fiatCosts = isSingleSeller
        ? getFiatMethodCosts(selectedFiatOption)
        : { nativeTotal: nativeTotalCost, satsTotal: totalCost };
      await handleFiatPayment(fiatCosts.satsTotal, pendingPaymentData || {});
      setPendingPaymentData(null);
    }
  };

  const handleCashuPayment = async (price: number, data: any) => {
    // Track recoverable proofs from the moment the mint swaps the buyer's
    // inputs. If `sendTokens` (or anything after the swap) throws, we stash
    // these so the buyer's wallet doesn't lose the new outputs while still
    // showing the now-SPENT inputs as a phantom balance.
    let postSwapRecovery: {
      mintUrl: string;
      proofs: Proof[];
    } | null = null;
    // Drive the "Processing payment: 0:23 elapsed" overlay so the buyer
    // gets feedback while the mint is doing swap+melt. Cleared in finally
    // regardless of outcome so a slow mint can never leave the spinner up.
    setCashuStartedAtMs(Date.now());
    try {
      if (!mints || mints.length === 0) {
        throw new Error("No Cashu mint available");
      }

      if (!walletContext) {
        throw new Error("Wallet context not available");
      }

      validatePaymentData(price, data);

      // Fail closed before minting: if any product's item price failed to
      // convert to sats (null / missing), the proof allocator would weight it
      // 0 and mis-split the buyer's funds. Abort rather than mis-charge.
      const unpricedProduct = products.find(
        (p) => satPrices[p.id] === null || satPrices[p.id] === undefined
      );
      if (unpricedProduct) {
        throw new Error(
          "Could not determine the sat price for one or more items. Please refresh and try again."
        );
      }

      // Pick the mint that actually holds enough proofs to cover `price`
      // instead of blindly using mints[0]. Without this, a stale or wrongly-
      // ordered default mint surfaces a misleading "not enough funds" error
      // even though the buyer's wallet has the sats under another mint.
      const payMint =
        (await pickMintForPayment(price, mints, tokens)) ?? mints[0]!;
      const mint = new CashuMint(payMint);
      const wallet = new CashuWallet(mint);
      await wallet.loadMint();
      const mintKeySetIds = await wallet.keyChain.getKeysets();
      const filteredProofs = tokens.filter((p: Proof) =>
        mintKeySetIds?.some((keysetId: MintKeyset) => keysetId.id === p.id)
      ) as Proof[];
      const __swapOutcomeA_4 = await safeSwap(wallet, price, filteredProofs, {
        sendConfig: { includeFees: true },
      });
      if (__swapOutcomeA_4.status !== "swapped") {
        throw new Error(
          __swapOutcomeA_4.errorMessage ??
            `Swap did not complete (${__swapOutcomeA_4.status})`
        );
      }
      const { keep, send } = __swapOutcomeA_4;
      postSwapRecovery = { mintUrl: payMint, proofs: [...keep, ...send] };
      const deletedEventIds = [
        ...new Set([
          ...walletContext.proofEvents
            .filter((event) =>
              event.proofs.some((proof: Proof) =>
                filteredProofs.some(
                  (filteredProof) => filteredProof.secret === proof.secret
                )
              )
            )
            .map((event) => event.id),
          ...walletContext.proofEvents
            .filter((event) =>
              event.proofs.some((proof: Proof) =>
                keep.some((keepProof) => keepProof.secret === proof.secret)
              )
            )
            .map((event) => event.id),
          ...walletContext.proofEvents
            .filter((event) =>
              event.proofs.some((proof: Proof) =>
                send.some((sendProof) => sendProof.secret === proof.secret)
              )
            )
            .map((event) => event.id),
        ]),
      ];
      await sendTokens(wallet, send, data, payMint);
      // sendTokens returned without throwing — `send` is now in flight to
      // the seller / donation recipient(s). Narrow recovery to just `keep`
      // (still in the buyer's wallet), which the localStorage write below
      // commits.
      postSwapRecovery = { mintUrl: payMint, proofs: keep };
      const changeProofs = keep;
      const remainingProofs = tokens.filter(
        (p: Proof) =>
          !mintKeySetIds?.some((keysetId: MintKeyset) => keysetId.id === p.id)
      ) as Proof[];
      let proofArray;
      if (changeProofs.length >= 1 && changeProofs) {
        proofArray = [...remainingProofs, ...changeProofs];
      } else {
        proofArray = [...remainingProofs];
      }
      localStorage.setItem("tokens", JSON.stringify(proofArray));
      // Change is committed; nothing left to recover from this flow.
      postSwapRecovery = null;
      localStorage.setItem(
        "history",
        JSON.stringify([
          { type: 5, amount: price, date: Math.floor(Date.now() / 1000) },
          ...history,
        ])
      );
      // Tag the proof event with the mint we actually spent from, otherwise
      // the syncMintsFromTokens reverse-lookup will mis-attribute future
      // change proofs to mints[0] and corrupt the mint-order/default logic.
      await publishProofEvent(
        nostr!,
        signer!,
        payMint,
        changeProofs && changeProofs.length >= 1 ? changeProofs : [],
        "out",
        price.toString(),
        deletedEventIds
      );
      clearPurchasedFromCart();
      flushPendingOrderEmails();
      setOrderConfirmed(true);
      setPaymentConfirmed(true);
      recordAffiliateReferrals(uuidv4(), "cashu").catch(() => {});
      if (setCashuPaymentSent) {
        setCashuPaymentSent(true);
      }
    } catch (err) {
      console.error("Cart cashu payment failed:", err);
      // Prefer the live recoverable-proofs set the tracker inside sendTokens
      // computed; the original swap outputs are mostly SPENT by the time
      // sendTokens fails partway through. Fall back to keep+send when the
      // throw happened outside sendTokens (pre-melt, swap stage, etc.).
      const recoveryProofs =
        err instanceof SendTokensRecoverableError
          ? err.recoverableProofs
          : (postSwapRecovery?.proofs ?? []);
      const recoveryMint =
        err instanceof SendTokensRecoverableError
          ? err.mintUrl
          : (postSwapRecovery?.mintUrl ?? mints?.[0]);
      if (recoveryProofs.length > 0 && recoveryMint) {
        try {
          const stashed = stashProofsLocally(recoveryProofs, recoveryMint, {
            note: "Recovered from failed cart cashu payment",
          });
          setWalletRecovery({
            isOpen: true,
            amountSats: stashed,
            mintUrl: recoveryMint,
          });
        } catch (stashErr) {
          console.error(
            "Failed to stash post-swap proofs after cart cashu failure:",
            stashErr
          );
        }
      }
      if (setCashuPaymentFailed) {
        setCashuPaymentFailed(true);
      } else {
        setFailureText("Cashu payment failed. Please try again.");
        setShowFailureModal(true);
      }
    } finally {
      setCashuStartedAtMs(null);
    }
  };

  const renderContactForm = () => {
    if (!formType) return null;

    if (formType === "contact") {
      return null;
    }

    return (
      <div className="space-y-4">
        {(formType === "shipping" || formType === "combined") && (
          <>
            {savedAddresses.length > 0 && (
              <AddressPicker
                compact
                autoSelect={false}
                allowInlineAdd={false}
                onSelect={applySavedAddress}
              />
            )}

            <Controller
              name="Name"
              control={formControl}
              rules={{
                required: "A name is required.",
                maxLength: {
                  value: 50,
                  message: "This input exceed maxLength of 50.",
                },
              }}
              render={({
                field: { onChange, onBlur, value },
                fieldState: { error },
              }) => (
                <Input
                  classNames={{
                    inputWrapper:
                      "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                    input: "!text-black placeholder:text-gray-400",
                    label: "text-gray-600",
                    innerWrapper: "!bg-white",
                  }}
                  fullWidth={true}
                  label={<span>Name</span>}
                  labelPlacement="inside"
                  autoComplete="name"
                  isInvalid={!!error}
                  errorMessage={error?.message}
                  onChange={onChange}
                  isRequired={true}
                  onBlur={onBlur}
                  value={value || ""}
                />
              )}
            />

            <Controller
              name="Address"
              control={formControl}
              rules={{
                required: "An address is required.",
                maxLength: {
                  value: 50,
                  message: "This input exceed maxLength of 50.",
                },
              }}
              render={({
                field: { onChange, onBlur, value },
                fieldState: { error },
              }) => (
                <Input
                  classNames={{
                    inputWrapper:
                      "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                    input: "!text-black placeholder:text-gray-400",
                    label: "text-gray-600",
                    innerWrapper: "!bg-white",
                  }}
                  fullWidth={true}
                  label={<span>Address</span>}
                  labelPlacement="inside"
                  autoComplete="address-line1"
                  isInvalid={!!error}
                  errorMessage={error?.message}
                  onChange={onChange}
                  isRequired={true}
                  onBlur={onBlur}
                  value={value || ""}
                />
              )}
            />

            <Controller
              name="Unit"
              control={formControl}
              rules={{
                maxLength: {
                  value: 50,
                  message: "This input exceed maxLength of 50.",
                },
              }}
              render={({
                field: { onChange, onBlur, value },
                fieldState: { error },
              }) => (
                <Input
                  classNames={{
                    inputWrapper:
                      "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                    input: "!text-black placeholder:text-gray-400",
                    label: "text-gray-600",
                    innerWrapper: "!bg-white",
                  }}
                  fullWidth={true}
                  label="Apt, suite, unit, etc."
                  labelPlacement="inside"
                  autoComplete="address-line2"
                  isInvalid={!!error}
                  errorMessage={error?.message}
                  onChange={onChange}
                  onBlur={onBlur}
                  value={value || ""}
                />
              )}
            />

            {/* Two-column layout for City and State/Province */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Controller
                name="City"
                control={formControl}
                rules={{
                  required: "A city is required.",
                  maxLength: {
                    value: 50,
                    message: "This input exceed maxLength of 50.",
                  },
                }}
                render={({
                  field: { onChange, onBlur, value },
                  fieldState: { error },
                }) => (
                  <Input
                    classNames={{
                      inputWrapper:
                        "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                      input: "!text-black placeholder:text-gray-400",
                      label: "text-gray-600",
                      innerWrapper: "!bg-white",
                    }}
                    fullWidth={true}
                    label={<span>City</span>}
                    labelPlacement="inside"
                    autoComplete="address-level2"
                    isInvalid={!!error}
                    errorMessage={error?.message}
                    onChange={onChange}
                    isRequired={true}
                    onBlur={onBlur}
                    value={value || ""}
                  />
                )}
              />

              <Controller
                name="State/Province"
                control={formControl}
                rules={{ required: "A state/province is required." }}
                render={({
                  field: { onChange, onBlur, value },
                  fieldState: { error },
                }) => (
                  <Input
                    classNames={{
                      inputWrapper:
                        "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                      input: "!text-black placeholder:text-gray-400",
                      label: "text-gray-600",
                      innerWrapper: "!bg-white",
                    }}
                    fullWidth={true}
                    label={<span>State/Province</span>}
                    labelPlacement="inside"
                    autoComplete="address-level1"
                    isInvalid={!!error}
                    errorMessage={error?.message}
                    onChange={onChange}
                    isRequired={true}
                    onBlur={onBlur}
                    value={value || ""}
                  />
                )}
              />
            </div>

            {/* Two-column layout for Postal Code and Country */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Controller
                name="Postal Code"
                control={formControl}
                rules={{
                  required: "A postal code is required.",
                  maxLength: {
                    value: 50,
                    message: "This input exceed maxLength of 50.",
                  },
                }}
                render={({
                  field: { onChange, onBlur, value },
                  fieldState: { error },
                }) => (
                  <Input
                    classNames={{
                      inputWrapper:
                        "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                      input: "!text-black placeholder:text-gray-400",
                      label: "text-gray-600",
                      innerWrapper: "!bg-white",
                    }}
                    fullWidth={true}
                    label={<span>Postal code</span>}
                    labelPlacement="inside"
                    autoComplete="postal-code"
                    isInvalid={!!error}
                    errorMessage={error?.message}
                    onChange={onChange}
                    isRequired={true}
                    onBlur={onBlur}
                    value={value || ""}
                  />
                )}
              />

              <Controller
                name="Country"
                control={formControl}
                rules={{ required: "A country is required." }}
                render={({
                  field: { onChange, onBlur, value },
                  fieldState: { error },
                }) => (
                  <CountryDropdown
                    classNames={{
                      trigger:
                        "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white data-[hover=true]:!bg-white data-[focus=true]:!bg-white",
                      value: "!text-black",
                      label: "text-gray-600 font-normal",
                      innerWrapper: "!bg-white",
                    }}
                    aria-label="Select Country"
                    label={<span>Country</span>}
                    labelPlacement="inside"
                    isInvalid={!!error}
                    errorMessage={error?.message}
                    onChange={onChange}
                    isRequired={true}
                    onBlur={onBlur}
                    value={value || ""}
                  />
                )}
              />
            </div>

            {/* Address verification banner (US only, Shippo) */}
            {(addressVerification.status === "checking" ||
              addressVerification.status === "verified" ||
              addressVerification.status === "issues") && (
              <div
                className={joinClassNames(
                  "mt-3 rounded-md border-2 p-3 text-sm",
                  addressVerification.status === "verified"
                    ? "border-green-700 bg-green-50 text-green-900"
                    : addressVerification.status === "issues"
                      ? "border-yellow-700 bg-yellow-50 text-yellow-900"
                      : "border-black bg-white text-black"
                )}
              >
                {addressVerification.status === "checking" && (
                  <span>Verifying address…</span>
                )}
                {addressVerification.status === "verified" && (
                  <span>Address verified by USPS.</span>
                )}
                {addressVerification.status === "issues" && (
                  <div>
                    <p className="font-semibold">
                      We couldn&apos;t fully verify your address.
                    </p>
                    {addressVerification.messages.length > 0 && (
                      <ul className="mt-1 ml-4 list-disc">
                        {addressVerification.messages.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    )}
                    {addressVerification.suggestion && (
                      <button
                        type="button"
                        className="mt-2 rounded-md border-2 border-black bg-white px-3 py-1 text-xs font-semibold hover:bg-yellow-50"
                        onClick={() => {
                          const s = addressVerification.suggestion!;
                          formSetValue("Address", s.street1, {
                            shouldValidate: true,
                          });
                          if (s.street2)
                            formSetValue("Unit", s.street2, {
                              shouldValidate: true,
                            });
                          formSetValue("City", s.city, {
                            shouldValidate: true,
                          });
                          formSetValue("State/Province", s.state, {
                            shouldValidate: true,
                          });
                          formSetValue("Postal Code", s.zip, {
                            shouldValidate: true,
                          });
                          setAddressVerification({
                            status: "verified",
                            messages: [],
                          });
                        }}
                      >
                        Use Suggested Address
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Live USPS rate status indicator */}
            {(isFetchingLiveRates || liveShippingBySeller.size > 0) && (
              <div className="mt-2 rounded-md border-2 border-black bg-yellow-50 p-2 text-xs text-black">
                {isFetchingLiveRates ? (
                  <span>Calculating live USPS shipping rates…</span>
                ) : (
                  <span>
                    Live USPS shipping rates applied
                    {liveShippingBySeller.size > 1
                      ? ` for ${liveShippingBySeller.size} sellers`
                      : ""}
                    .
                  </span>
                )}
              </div>
            )}
            <div className="space-y-3">
              <Checkbox
                isSelected={saveDetails}
                onValueChange={setSaveDetails}
                classNames={{
                  label: "text-black",
                  wrapper:
                    "before:border-2 before:border-black after:bg-primary-yellow",
                }}
              >
                Save this address for future orders
              </Checkbox>

              {saveDetails && (
                <Input
                  classNames={{
                    inputWrapper:
                      "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                    input: "!text-black placeholder:text-gray-400",
                    label: "text-gray-600",
                    innerWrapper: "!bg-white",
                  }}
                  fullWidth={true}
                  label={<span>Address Label</span>}
                  placeholder="e.g. Home, Office"
                  labelPlacement="inside"
                  isRequired={true}
                  value={saveAddressLabel}
                  onValueChange={setSaveAddressLabel}
                />
              )}
            </div>
          </>
        )}

        {/* Pickup location selectors for products with pickup locations */}
        {productsWithPickupLocations.length > 0 &&
          formType === "combined" &&
          shippingPickupPreference === "contact" && (
            <div className="space-y-4">
              <h4 className="font-medium text-gray-700">
                Select Pickup Locations
              </h4>
              {productsWithPickupLocations.map((product) => (
                <Controller
                  key={product.id}
                  name={`pickupLocation_${product.id}`}
                  control={formControl}
                  rules={{ required: "A pickup location is required." }}
                  render={({
                    field: { onChange, onBlur, value },
                    fieldState: { error },
                  }) => (
                    <Select
                      className="shadow-neo rounded-md border-2 border-black bg-white"
                      classNames={{
                        trigger:
                          "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white data-[hover=true]:!bg-white data-[focus=true]:!bg-white",
                        value: "!text-black",
                        label: "text-gray-600",
                        popoverContent:
                          "border-2 border-black rounded-md bg-white",
                        listbox: "!text-black",
                      }}
                      label={<span>{product.title} - Pickup Location</span>}
                      placeholder="Select pickup location"
                      isInvalid={!!error}
                      errorMessage={error?.message}
                      onChange={(e) => {
                        onChange(e);
                        setSelectedPickupLocations((prev) => ({
                          ...prev,
                          [product.id]: e.target.value,
                        }));
                      }}
                      isRequired={true}
                      onBlur={onBlur}
                      value={value || ""}
                    >
                      {(product.pickupLocations || []).map((location) => (
                        <SelectItem key={location}>{location}</SelectItem>
                      ))}
                    </Select>
                  )}
                />
              ))}
            </div>
          )}

        {requiredInfo && requiredInfo !== "" && (
          <Controller
            name="Required"
            control={formControl}
            rules={{ required: "Additional information is required." }}
            render={({
              field: { onChange, onBlur, value },
              fieldState: { error },
            }) => (
              <Input
                classNames={{
                  inputWrapper:
                    "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white focus-within:!bg-white data-[hover=true]:!bg-white group-data-[focus=true]:!bg-white",
                  input: "!text-black placeholder:text-gray-400",
                  label: "text-gray-600",
                  innerWrapper: "!bg-white",
                }}
                fullWidth={true}
                label={<span>Enter {requiredInfo}</span>}
                labelPlacement="inside"
                autoComplete={
                  /e-?mail/i.test(String(requiredInfo)) ? "email" : undefined
                }
                isInvalid={!!error}
                errorMessage={error?.message}
                onChange={onChange}
                isRequired={true}
                onBlur={onBlur}
                value={value || ""}
              />
            )}
          />
        )}
      </div>
    );
  };

  if (showInvoiceCard) {
    return (
      <div className="flex min-h-screen w-full overflow-x-hidden bg-white text-black">
        <div className="mx-auto flex w-full min-w-0 flex-col lg:flex-row">
          {/* Order Summary - Full width on mobile, half on desktop */}
          <div className="w-full min-w-0 bg-white p-6 lg:w-1/2">
            <div className="sticky top-6">
              <h2 className="mb-6 text-2xl font-bold">Order Summary</h2>

              <div className="mb-6 space-y-4">
                {products.map((product) => (
                  <div key={product.id} className="flex items-center space-x-4">
                    <Image
                      src={product.images[0]}
                      alt={product.title}
                      className="h-16 w-16 rounded-lg object-cover"
                    />
                    <div className="flex-1">
                      <h3 className="font-medium">{product.title}</h3>
                      {product.selectedSize && (
                        <p className="text-sm text-gray-600">
                          Size: {product.selectedSize}
                        </p>
                      )}
                      {product.selectedVolume && (
                        <p className="text-sm text-gray-600">
                          Volume: {product.selectedVolume}
                        </p>
                      )}
                      {product.selectedWeight && (
                        <p className="text-sm text-gray-600">
                          Weight: {product.selectedWeight}
                        </p>
                      )}
                      {product.selectedVariant && (
                        <p className="text-sm text-gray-600">
                          {product.variantLabel || "Option"}:{" "}
                          {product.selectedVariant}
                        </p>
                      )}
                      {product.selectedBulkOption && (
                        <p className="text-sm text-gray-600">
                          Bundle: {product.selectedBulkOption} units
                        </p>
                      )}
                      <p className="text-sm text-gray-600">
                        Quantity: {quantities[product.id] || 1}
                      </p>
                      {subscriptionSelections[product.id]?.enabled && (
                        <div className="mt-1 flex items-center gap-1">
                          <span className="text-xs">
                            <ArrowPathIcon
                              aria-hidden="true"
                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                            />
                          </span>
                          <span className="text-xs font-semibold text-purple-600">
                            Subscription
                            {subscriptionSelections[product.id]?.frequency ===
                            "weekly"
                              ? " (Weekly)"
                              : subscriptionSelections[product.id]
                                    ?.frequency === "every_2_weeks"
                                ? " (Every 2 Weeks)"
                                : subscriptionSelections[product.id]
                                      ?.frequency === "monthly"
                                  ? " (Monthly)"
                                  : subscriptionSelections[product.id]
                                        ?.frequency === "every_2_months"
                                    ? " (Every 2 Months)"
                                    : subscriptionSelections[product.id]
                                          ?.frequency === "quarterly"
                                      ? " (Quarterly)"
                                      : ""}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="border-t pt-4">
                <div className="space-y-3">
                  <h4 className="font-semibold text-gray-700">
                    Cost Breakdown
                  </h4>
                  <div className="space-y-3">
                    {products.map((product) => {
                      const discount = appliedDiscounts[product.pubkey] || 0;
                      const basePrice =
                        (product.bulkPrice !== undefined
                          ? product.bulkPrice
                          : product.weightPrice !== undefined
                            ? product.weightPrice
                            : product.volumePrice !== undefined
                              ? product.volumePrice
                              : product.price) * (quantities[product.id] || 1);
                      const discountedPrice =
                        discount > 0
                          ? basePrice * (1 - discount / 100)
                          : basePrice;

                      // Calculate beef donation for this product
                      const beefDonationPercentage =
                        product.beefinit_donation_percentage || 0;
                      let beefDonationAmount = 0;
                      if (beefDonationPercentage > 0) {
                        beefDonationAmount = Math.ceil(
                          (basePrice * beefDonationPercentage) / 100
                        );
                      }

                      // Calculate Self-sown donation for this product
                      const platformDonationPercentage =
                        profileContext.profileData.get(product.pubkey)?.content
                          ?.ss_donation ??
                        profileContext.profileData.get(product.pubkey)?.content
                          ?.mm_donation ??
                        0;
                      const platformDonationAmount = Math.ceil(
                        (basePrice * platformDonationPercentage) / 100
                      );

                      return (
                        <div key={product.id} className="space-y-2 pl-3">
                          <div className="text-sm font-medium">
                            {product.title}{" "}
                            {quantities[product.id] &&
                              quantities[product.id]! > 1 &&
                              `(x${quantities[product.id]})`}
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="ml-2">Product cost:</span>
                            <span
                              className={
                                discount > 0 ? "text-gray-500 line-through" : ""
                              }
                            >
                              {formatWithCommas(basePrice, product.currency)}
                            </span>
                          </div>
                          {discount > 0 && (
                            <>
                              <div className="flex justify-between text-sm text-green-600">
                                <span className="ml-2">
                                  {(discountCodes &&
                                    discountCodes[product.pubkey]) ||
                                    "Discount"}{" "}
                                  ({discount}%):
                                </span>
                                <span>
                                  -
                                  {formatWithCommas(
                                    Math.ceil(
                                      ((basePrice * discount) / 100) * 100
                                    ) / 100,
                                    product.currency
                                  )}
                                </span>
                              </div>
                              <div className="flex justify-between text-sm font-medium">
                                <span className="ml-2">Discounted price:</span>
                                <span>
                                  {formatWithCommas(
                                    discountedPrice,
                                    product.currency
                                  )}
                                </span>
                              </div>
                            </>
                          )}
                          {beefDonationAmount > 0 && (
                            <div className="flex justify-between text-sm text-red-600">
                              <span className="ml-2">
                                Beef Donation ({beefDonationPercentage}%):
                              </span>
                              <span>
                                -
                                {formatWithCommas(
                                  beefDonationAmount,
                                  product.currency
                                )}
                              </span>
                            </div>
                          )}
                          {platformDonationAmount > 0 && (
                            <div className="flex justify-between text-sm text-orange-600">
                              <span className="ml-2">
                                Self-sown Donation ({platformDonationPercentage}
                                %):
                              </span>
                              <span>
                                -
                                {formatWithCommas(
                                  platformDonationAmount,
                                  product.currency
                                )}
                              </span>
                            </div>
                          )}
                          {subscriptionSelections[product.id]?.enabled &&
                            product.subscriptionDiscount &&
                            product.subscriptionDiscount > 0 && (
                              <div className="flex justify-between text-sm text-purple-600">
                                <span className="ml-2">
                                  Subscription ({product.subscriptionDiscount}
                                  %):
                                </span>
                                <span>
                                  -
                                  {formatWithCommas(
                                    Math.ceil(
                                      (((discount > 0
                                        ? discountedPrice
                                        : basePrice) *
                                        product.subscriptionDiscount) /
                                        100) *
                                        100
                                    ) / 100,
                                    product.currency
                                  )}
                                </span>
                              </div>
                            )}
                        </div>
                      );
                    })}
                  </div>
                  {hasActiveSubscription && (
                    <div className="mt-3 rounded-md border-2 border-purple-300 bg-purple-50 p-3">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">
                          <ArrowPathIcon
                            aria-hidden="true"
                            className="inline h-[1em] w-[1em] align-[-0.125em]"
                          />
                        </span>
                        <span className="font-semibold text-purple-700">
                          Subscription Order
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-purple-600">
                        Subscription items will be charged recurrently. One-time
                        items are charged only on this initial order. Card
                        payment only.
                      </p>
                    </div>
                  )}
                  {((formType === "combined" &&
                    shippingPickupPreference === "shipping") ||
                    formType === "shipping") &&
                    (() => {
                      const sellersSeen = new Set<string>();
                      const shippingLines = buildShippingLines(sellersSeen);
                      if (shippingLines.length === 0) return null;
                      return (
                        <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
                          <h4 className="text-sm font-semibold text-gray-700">
                            Shipping
                          </h4>
                          {shippingLines.map((line) => (
                            <div
                              key={line.pubkey}
                              className="flex justify-between text-sm"
                            >
                              <span className="ml-2">
                                Shipping ({line.name}):
                              </span>
                              {line.discountBadge ? (
                                <span className="flex items-center gap-2">
                                  <span className="text-gray-400 line-through">
                                    {formatWithCommas(
                                      line.originalCost,
                                      line.currency
                                    )}
                                  </span>
                                  {line.discountBadge !== "Free" &&
                                    line.cost > 0 && (
                                      <span className="font-medium">
                                        {formatWithCommas(
                                          line.cost,
                                          line.currency
                                        )}
                                      </span>
                                    )}
                                  <span className="text-sm font-medium text-green-800">
                                    {line.discountBadge}
                                  </span>
                                </span>
                              ) : (
                                <span>
                                  {formatWithCommas(line.cost, line.currency)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  {(salesTaxNative > 0 || isCalculatingTax) && (
                    <div className="mt-2 flex justify-between border-t pt-2 text-sm">
                      <span className="ml-2">Sales tax (card payments):</span>
                      <span>
                        {isCalculatingTax && salesTaxNative === 0
                          ? "Calculating..."
                          : formatWithCommas(
                              salesTaxNative,
                              salesTaxCurrency || cartCurrency || "USD"
                            )}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={() => onBackToCart?.()}
                className="mt-4 text-black underline hover:text-gray-700"
              >
                <ArrowLeftIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />{" "}
                Back to cart
              </button>
            </div>
          </div>

          {/* Divider */}
          <div className="h-px w-full bg-gray-300 lg:h-full lg:w-px"></div>

          {/* Right Side - Payment */}
          <div className="w-full p-6 lg:w-1/2">
            <div className="w-full">
              <div className="mb-6">
                <h2 className="text-2xl font-bold">
                  {stripeClientSecret || squareCheckout
                    ? "Card Payment"
                    : "Lightning Invoice"}
                </h2>
              </div>
              <div className="mb-5 flex min-h-10 justify-between gap-3 border-t pt-2 font-semibold tabular-nums">
                <span>Total:</span>
                <span>
                  {nativeTotalCost !== null && cartCurrency ? (
                    <>
                      {formatWithCommas(
                        nativeTotalCost + salesTaxNative,
                        cartCurrency
                      )}
                      <span className="ml-2 text-sm font-normal text-gray-500">
                        ≈ {formatWithCommas(totalCost, "sats")}
                      </span>
                    </>
                  ) : (
                    formatWithCommas(totalCost, "sats")
                  )}
                </span>
              </div>
              <div className="flex flex-col items-center">
                {escrowBackupWarning ? (
                  <div className="mb-4 w-full rounded-md border-2 border-black bg-yellow-100 p-3 text-center text-sm font-bold text-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
                    {escrowBackupWarning}
                  </div>
                ) : null}
                {!paymentConfirmed && !stripePaymentConfirmed ? (
                  <div className="flex w-full flex-col items-center justify-center">
                    {qrCodeUrl && (
                      <>
                        <PaymentCountdown deadlineMs={pollDeadlineMs} />
                        <h3 className="mt-3 text-center text-lg leading-6 font-medium text-black">
                          Don&apos;t refresh or close the page until the payment
                          has been confirmed!
                        </h3>
                        <Image
                          alt="Lightning invoice"
                          className="object-cover"
                          src={qrCodeUrl}
                        />
                        <div className="flex items-center justify-center">
                          <p className="text-center">
                            {invoice.length > 30
                              ? `${invoice.substring(
                                  0,
                                  10
                                )}...${invoice.substring(
                                  invoice.length - 10,
                                  invoice.length
                                )}`
                              : invoice}
                          </p>
                          <button
                            type="button"
                            aria-label="Copy invoice"
                            onClick={() => void handleCopyInvoice()}
                            className={joinClassNames(
                              "ml-2 cursor-pointer text-sm leading-none",
                              copiedToClipboard ? "hidden" : ""
                            )}
                          >
                            <ClipboardIcon
                              aria-hidden="true"
                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                            />
                          </button>
                          <span
                            aria-hidden="true"
                            className={joinClassNames(
                              "ml-2 cursor-pointer text-sm leading-none",
                              copiedToClipboard ? "" : "hidden"
                            )}
                          >
                            <CheckIcon
                              aria-hidden="true"
                              className="inline h-[1em] w-[1em] align-[-0.125em]"
                            />
                          </span>
                        </div>
                      </>
                    )}
                    {stripeClientSecret && (
                      <div className="w-full">
                        {multiCardQueue && multiCardQueue.length > 1 && (
                          <p className="mb-1 text-center text-sm font-medium text-black">
                            Seller {multiCardIndex + 1} of{" "}
                            {multiCardQueue.length} — each seller is charged
                            separately on their own account.
                          </p>
                        )}
                        <h3 className="mt-3 mb-4 text-center text-lg leading-6 font-medium text-black">
                          Enter your card details below to complete your
                          payment.
                        </h3>
                        <StripeCardForm
                          key={`st-${multiCardIndex}`}
                          clientSecret={stripeClientSecret}
                          connectedAccountId={stripeConnectedAccountForForm}
                          onPaymentSuccess={(pid) =>
                            void (multiCardQueue
                              ? onMultiCardStepSuccess(pid)
                              : handleCardPaymentSuccess({
                                  processor: "stripe",
                                  paymentId: pid,
                                }))
                          }
                          onPaymentError={(error) => {
                            console.error("Stripe payment error:", error);
                          }}
                          onCancel={() => {
                            setShowInvoiceCard(false);
                            setStripeClientSecret(null);
                            setStripePaymentIntentId(null);
                            setHasTimedOut(false);
                            setMultiCardQueue(null);
                          }}
                        />
                      </div>
                    )}
                    {squareCheckout && (
                      <div className="w-full">
                        {multiCardQueue && multiCardQueue.length > 1 && (
                          <p className="mb-1 text-center text-sm font-medium text-black">
                            Seller {multiCardIndex + 1} of{" "}
                            {multiCardQueue.length} — each seller is charged
                            separately on their own account.
                          </p>
                        )}
                        <h3 className="mt-3 mb-4 text-center text-lg leading-6 font-medium text-black">
                          Enter your card details below to complete your
                          payment.
                        </h3>
                        <SquareCardForm
                          key={`sq-${multiCardIndex}-${squareCheckout.locationId}`}
                          applicationId={squareCheckout.applicationId}
                          locationId={squareCheckout.locationId}
                          environment={squareCheckout.environment}
                          countryCode={squareCheckout.countryCode}
                          sellerPubkey={squareCheckout.sellerPubkey}
                          amount={squareCheckout.amount}
                          currency={squareCheckout.currency}
                          customerEmail={buyerEmail || undefined}
                          productTitle={squareCheckout.productTitle}
                          metadata={squareCheckout.metadata}
                          shippingContext={squareCheckout.shippingContext}
                          onPaymentSuccess={(pid) =>
                            void (multiCardQueue
                              ? onMultiCardStepSuccess(pid)
                              : handleCardPaymentSuccess({
                                  processor: "square",
                                  paymentId: pid,
                                }))
                          }
                          onPaymentError={(error) => {
                            console.error("Square payment error:", error);
                          }}
                          onCancel={() => {
                            setShowInvoiceCard(false);
                            setSquareCheckout(null);
                            setHasTimedOut(false);
                            setMultiCardQueue(null);
                          }}
                        />
                      </div>
                    )}
                    {!qrCodeUrl && !stripeClientSecret && !squareCheckout && (
                      <div>
                        <p>Waiting for payment invoice...</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center">
                    <h3 className="mt-3 text-center text-lg leading-6 font-medium text-black">
                      Payment confirmed!
                    </h3>
                    <Image
                      alt="Payment Confirmed"
                      className="object-cover"
                      src="../payment-confirmed.gif"
                      width={350}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const orderTotal = (
    <div className="flex min-h-10 justify-between gap-3 border-t pt-2 font-semibold tabular-nums">
      <span>Total:</span>
      <span>
        {nativeTotalCost !== null && cartCurrency ? (
          <>
            {formatWithCommas(nativeTotalCost + salesTaxNative, cartCurrency)}
            <span className="ml-2 text-sm font-normal text-gray-500">
              ≈ {formatWithCommas(totalCost, "sats")}
            </span>
          </>
        ) : (
          formatWithCommas(totalCost, "sats")
        )}
      </span>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-white text-black">
      <div className="mx-auto flex w-full min-w-0 flex-col lg:flex-row">
        {/* Order Summary - Full width on mobile, half on desktop */}
        <div className="w-full min-w-0 bg-white p-6 lg:w-1/2">
          <div className="sticky top-6">
            <h2 className="mb-6 text-2xl font-bold">Order Summary</h2>

            <div className="mb-6 space-y-4">
              {products.map((product) => (
                <div key={product.id} className="flex items-center space-x-4">
                  <Image
                    src={product.images[0]}
                    alt={product.title}
                    className="h-16 w-16 rounded-lg object-cover"
                  />
                  <div className="flex-1">
                    <h3 className="font-medium">{product.title}</h3>
                    {product.selectedSize && (
                      <p className="text-sm text-gray-600">
                        Size: {product.selectedSize}
                      </p>
                    )}
                    {product.selectedVolume && (
                      <p className="text-sm text-gray-600">
                        Volume: {product.selectedVolume}
                      </p>
                    )}
                    {product.selectedWeight && (
                      <p className="text-sm text-gray-600">
                        Weight: {product.selectedWeight}
                      </p>
                    )}
                    {product.selectedVariant && (
                      <p className="text-sm text-gray-600">
                        {product.variantLabel || "Option"}:{" "}
                        {product.selectedVariant}
                      </p>
                    )}
                    {product.selectedBulkOption && (
                      <p className="text-sm text-gray-600">
                        Bundle: {product.selectedBulkOption} units
                      </p>
                    )}
                    <p className="text-sm text-gray-600">
                      Quantity: {quantities[product.id] || 1}
                    </p>
                    {subscriptionSelections[product.id]?.enabled && (
                      <div className="mt-1 flex items-center gap-1">
                        <span className="text-xs">
                          <ArrowPathIcon
                            aria-hidden="true"
                            className="inline h-[1em] w-[1em] align-[-0.125em]"
                          />
                        </span>
                        <span className="text-xs font-semibold text-purple-600">
                          Subscription
                          {subscriptionSelections[product.id]?.frequency ===
                          "weekly"
                            ? " (Weekly)"
                            : subscriptionSelections[product.id]?.frequency ===
                                "every_2_weeks"
                              ? " (Every 2 Weeks)"
                              : subscriptionSelections[product.id]
                                    ?.frequency === "monthly"
                                ? " (Monthly)"
                                : subscriptionSelections[product.id]
                                      ?.frequency === "every_2_months"
                                  ? " (Every 2 Months)"
                                  : subscriptionSelections[product.id]
                                        ?.frequency === "quarterly"
                                    ? " (Quarterly)"
                                    : ""}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t pt-4">
              <div className="space-y-3">
                <h4 className="font-semibold text-gray-700">Cost Breakdown</h4>
                <div className="space-y-3">
                  {products.map((product) => {
                    const discount = appliedDiscounts[product.pubkey] || 0;
                    const originalPrice =
                      product.bulkPrice !== undefined
                        ? product.bulkPrice
                        : product.weightPrice != undefined
                          ? product.weightPrice
                          : product.volumePrice !== undefined
                            ? product.volumePrice
                            : product.price;
                    const basePrice =
                      originalPrice * (quantities[product.id] || 1);
                    const discountedPrice =
                      discount > 0
                        ? basePrice * (1 - discount / 100)
                        : basePrice;

                    // Calculate beef donation for this product
                    const beefDonationPercentage =
                      product.beefinit_donation_percentage || 0;
                    let beefDonationAmount = 0;
                    if (beefDonationPercentage > 0) {
                      beefDonationAmount = Math.ceil(
                        (basePrice * beefDonationPercentage) / 100
                      );
                    }

                    // Calculate Self-sown donation for this product
                    const platformDonationPercentage =
                      profileContext.profileData.get(product.pubkey)?.content
                        ?.ss_donation ??
                      profileContext.profileData.get(product.pubkey)?.content
                        ?.mm_donation ??
                      0;
                    const platformDonationAmount = Math.ceil(
                      (basePrice * platformDonationPercentage) / 100
                    );

                    return (
                      <div key={product.id} className="space-y-2 pl-3">
                        <div className="text-sm font-medium">
                          {product.title}{" "}
                          {quantities[product.id] &&
                            quantities[product.id]! > 1 &&
                            `(x${quantities[product.id]})`}
                        </div>
                        <div className="flex justify-between text-sm text-gray-500">
                          <span className="ml-2">Price:</span>
                          <span>
                            {formatWithCommas(originalPrice, product.currency)}
                          </span>
                        </div>
                        {quantities[product.id] &&
                          quantities[product.id]! > 1 && (
                            <div className="flex justify-between text-sm">
                              <span className="ml-2">
                                Base cost ({quantities[product.id]}x):
                              </span>
                              <span
                                className={
                                  discount > 0
                                    ? "text-gray-500 line-through"
                                    : ""
                                }
                              >
                                {formatWithCommas(basePrice, product.currency)}
                              </span>
                            </div>
                          )}
                        {discount > 0 && (
                          <>
                            <div className="flex justify-between text-sm text-green-600">
                              <span className="ml-2">
                                {(discountCodes &&
                                  discountCodes[product.pubkey]) ||
                                  "Discount"}{" "}
                                ({discount}%):
                              </span>
                              <span>
                                -
                                {formatWithCommas(
                                  Math.ceil(
                                    ((basePrice * discount) / 100) * 100
                                  ) / 100,
                                  product.currency
                                )}
                              </span>
                            </div>
                            <div className="flex justify-between text-sm font-medium">
                              <span className="ml-2">Discounted price:</span>
                              <span>
                                {formatWithCommas(
                                  discountedPrice,
                                  product.currency
                                )}
                              </span>
                            </div>
                          </>
                        )}
                        {beefDonationAmount > 0 && (
                          <div className="flex justify-between text-sm text-red-600">
                            <span className="ml-2">
                              Beef Donation ({beefDonationPercentage}%):
                            </span>
                            <span>
                              -
                              {formatWithCommas(
                                beefDonationAmount,
                                product.currency
                              )}
                            </span>
                          </div>
                        )}
                        {platformDonationAmount > 0 && (
                          <div className="flex justify-between text-sm text-orange-600">
                            <span className="ml-2">
                              Self-sown Donation ({platformDonationPercentage}
                              %):
                            </span>
                            <span>
                              -
                              {formatWithCommas(
                                platformDonationAmount,
                                product.currency
                              )}
                            </span>
                          </div>
                        )}
                        {subscriptionSelections[product.id]?.enabled &&
                          product.subscriptionDiscount &&
                          product.subscriptionDiscount > 0 && (
                            <div className="flex justify-between text-sm text-purple-600">
                              <span className="ml-2">
                                Subscription ({product.subscriptionDiscount}%):
                              </span>
                              <span>
                                -
                                {formatWithCommas(
                                  Math.ceil(
                                    (((discount > 0
                                      ? discountedPrice
                                      : basePrice) *
                                      product.subscriptionDiscount) /
                                      100) *
                                      100
                                  ) / 100,
                                  product.currency
                                )}
                              </span>
                            </div>
                          )}
                      </div>
                    );
                  })}
                </div>
                {hasActiveSubscription && (
                  <div className="mt-3 rounded-md border-2 border-purple-300 bg-purple-50 p-3">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">
                        <ArrowPathIcon
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      </span>
                      <span className="font-semibold text-purple-700">
                        Subscription Order
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-purple-600">
                      Subscription items will be charged recurrently. One-time
                      items are charged only on this initial order. Card payment
                      only.
                    </p>
                  </div>
                )}
                {((formType === "combined" &&
                  shippingPickupPreference === "shipping") ||
                  formType === "shipping") &&
                  (() => {
                    const sellersSeen2 = new Set<string>();
                    const shippingLines2 = buildShippingLines(sellersSeen2);
                    if (shippingLines2.length === 0) return null;
                    return (
                      <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
                        <h4 className="text-sm font-semibold text-gray-700">
                          Shipping
                        </h4>
                        {shippingLines2.map((line) => (
                          <div
                            key={line.pubkey}
                            className="flex justify-between text-sm"
                          >
                            <span className="ml-2">
                              Shipping ({line.name}):
                            </span>
                            {line.discountBadge ? (
                              <span className="flex items-center gap-2">
                                <span className="text-gray-400 line-through">
                                  {formatWithCommas(
                                    line.originalCost,
                                    line.currency
                                  )}
                                </span>
                                {line.discountBadge !== "Free" &&
                                  line.cost > 0 && (
                                    <span className="font-medium">
                                      {formatWithCommas(
                                        line.cost,
                                        line.currency
                                      )}
                                    </span>
                                  )}
                                <span className="text-sm font-medium text-green-800">
                                  {line.discountBadge}
                                </span>
                              </span>
                            ) : (
                              <span>
                                {formatWithCommas(line.cost, line.currency)}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                {(salesTaxNative > 0 || isCalculatingTax) && (
                  <div className="mt-2 flex justify-between border-t pt-2 text-sm">
                    <span className="ml-2">Sales tax (card payments):</span>
                    <span>
                      {isCalculatingTax && salesTaxNative === 0
                        ? "Calculating..."
                        : formatWithCommas(
                            salesTaxNative,
                            salesTaxCurrency || cartCurrency || "USD"
                          )}
                    </span>
                  </div>
                )}
                {!formType && orderTotal}
              </div>
            </div>

            <button
              onClick={() => onBackToCart?.()}
              className="mt-4 text-black underline hover:text-gray-700"
            >
              <ArrowLeftIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />{" "}
              Back to cart
            </button>
          </div>
        </div>

        {/* Divider */}
        <div className="h-px w-full bg-gray-300 lg:h-full lg:w-px"></div>

        {/* Right Side - Order Type Selection, Forms, and Payment */}
        <div className="w-full max-w-full min-w-0 overflow-x-hidden p-4 sm:p-6 lg:w-1/2">
          {/* Order Type Selection */}
          {showOrderTypeSelection && (
            <>
              <h2 className="mb-6 text-2xl font-bold">Select Order Type</h2>
              <div className="space-y-4">
                {/* Check if we have mixed shipping types or all products are Free/Pickup */}
                {uniqueShippingTypes.length > 1 ? (
                  <>
                    {/* Mixed shipping types - only show combined */}
                    <button
                      onClick={() => void handleOrderTypeSelection("combined")}
                      className="shadow-neo w-full transform rounded-md border-2 border-black bg-white p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                    >
                      <div className="font-medium">Mixed delivery</div>
                      <div className="text-sm text-gray-500">
                        {hasShippingPickupProducts
                          ? "Products require different delivery methods (includes flexible shipping/pickup options)"
                          : "Products require different delivery methods"}
                      </div>
                    </button>
                  </>
                ) : uniqueShippingTypes.length === 1 &&
                  (uniqueShippingTypes[0] === "Free/Pickup" ||
                    uniqueShippingTypes[0] === "Added Cost/Pickup") ? (
                  <>
                    {/* All products have Free/Pickup - show shipping and contact options */}
                    <button
                      onClick={() => void handleOrderTypeSelection("shipping")}
                      className="shadow-neo w-full transform rounded-md border-2 border-black bg-white p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                    >
                      <div className="font-medium">Free or added shipping</div>
                      <div className="text-sm text-gray-500">
                        Get products shipped to your address
                      </div>
                    </button>
                    <button
                      onClick={() => void handleOrderTypeSelection("contact")}
                      className="shadow-neo w-full transform rounded-md border-2 border-black bg-white p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                    >
                      <div className="font-medium">Pickup</div>
                      <div className="text-sm text-gray-500">
                        Arrange pickup with seller
                      </div>
                    </button>
                  </>
                ) : uniqueShippingTypes.includes("Free") ||
                  uniqueShippingTypes.includes("Added Cost") ? (
                  <button
                    onClick={() => void handleOrderTypeSelection("shipping")}
                    className="shadow-neo w-full transform rounded-md border-2 border-black bg-white p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                  >
                    <div className="font-medium">
                      Online order with shipping
                    </div>
                    <div className="text-sm text-gray-500">
                      Get products shipped to your address
                    </div>
                  </button>
                ) : (
                  <button
                    onClick={() => void handleOrderTypeSelection("contact")}
                    className="shadow-neo w-full transform rounded-md border-2 border-black bg-white p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                  >
                    <div className="font-medium">Online order</div>
                    <div className="text-sm text-gray-500">
                      Digital or pickup delivery
                    </div>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Free/Pickup Preference Selection */}
          {showFreePickupSelection && (
            <>
              <h2 className="mb-6 text-2xl font-bold">
                Shipping/Pickup Products Preference
              </h2>
              <p className="mb-4 text-gray-600">
                Some products offer both shipping and pickup options. How would
                you like to handle these products?
              </p>
              <div className="mb-6 space-y-4">
                <button
                  onClick={() => void handleSelectShippingPreference()}
                  className={joinClassNames(
                    "shadow-neo w-full transform rounded-md border-2 border-black p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                    shippingPickupPreference === "shipping"
                      ? "bg-primary-yellow"
                      : "bg-white"
                  )}
                >
                  <div className="font-medium">Free or added shipping</div>
                  <div className="text-sm text-gray-500">
                    Arrange shipping for products that offer it
                  </div>
                </button>
                <button
                  onClick={() => {
                    // Pickup ("contact") preference means NO shipping is charged
                    // for the combined cart. The sats `recompute` effect and the
                    // fiat `nativeTotalCost` effect both gate all shipping on the
                    // "shipping" preference, so the canonical totalCost here is
                    // simply the item subtotal. The reactive recompute effect
                    // settles to the same value; setting it here keeps the sats
                    // total correct immediately and avoids a handler-vs-effect
                    // race that could briefly re-add the dropped shipping.
                    setShippingPickupPreference("contact");
                    setTotalCost(subtotalCost);
                  }}
                  className={joinClassNames(
                    "shadow-neo w-full transform rounded-md border-2 border-black p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                    shippingPickupPreference === "contact"
                      ? "bg-primary-yellow"
                      : "bg-white"
                  )}
                >
                  <div className="font-medium">Pickup</div>
                  <div className="text-sm text-gray-500">
                    Arrange pickup for products that offer it
                  </div>
                </button>
              </div>
            </>
          )}

          {/* Contact/Shipping Form */}
          {formType && (
            <>
              {/* Escrow backup failures must surface HERE too: the direct
                  Cashu path never opens the invoice view (showInvoiceCard
                  stays false), so a banner rendered only there is invisible
                  exactly when an escrow backup fails. */}
              {escrowBackupWarning ? (
                <div className="mb-4 w-full rounded-md border-2 border-black bg-yellow-100 p-3 text-center text-sm font-bold text-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
                  {escrowBackupWarning}
                </div>
              ) : null}
              {formType === "shipping" && (
                <h2 className="mb-6 text-2xl font-bold">
                  Shipping Information
                </h2>
              )}
              {formType === "contact" && (
                <h2 className="mb-6 text-2xl font-bold">Payment Method</h2>
              )}
              {formType === "combined" && (
                <h2 className="mb-6 text-2xl font-bold">
                  Shipping Information
                </h2>
              )}

              <form
                onSubmit={(event) =>
                  void handleFormSubmit((data) => onFormSubmit(data))(event)
                }
                className="w-full max-w-full min-w-0 space-y-6"
              >
                {renderContactForm()}

                {!isLoggedIn && (
                  <div className="mt-4 space-y-2">
                    <Input
                      variant="bordered"
                      fullWidth={true}
                      label={
                        <span className="text-black">
                          Email for Order Updates
                        </span>
                      }
                      labelPlacement="inside"
                      type="email"
                      isRequired={true}
                      classNames={{
                        inputWrapper: joinClassNames(
                          "border-2 rounded-md shadow-neo",
                          emailError ? "border-red-500" : "border-black"
                        ),
                      }}
                      value={buyerEmail}
                      onChange={(e) => {
                        setBuyerEmail(e.target.value);
                        if (emailError) setEmailError("");
                      }}
                    />
                    {emailError && (
                      <p className="text-xs font-medium text-red-500">
                        {emailError}
                      </p>
                    )}
                    <p className="text-xs text-gray-400">
                      Already have an account?{" "}
                      <button
                        type="button"
                        className="text-primary-green underline"
                        onClick={onOpen}
                      >
                        Sign In
                      </button>
                    </p>
                  </div>
                )}

                {isLoggedIn && (
                  <div className="mt-4 space-y-2">
                    <Input
                      variant="bordered"
                      fullWidth={true}
                      label={
                        <span className="text-black">
                          Email for Order Updates (optional)
                        </span>
                      }
                      labelPlacement="inside"
                      type="email"
                      classNames={{
                        inputWrapper: joinClassNames(
                          "border-2 rounded-md shadow-neo",
                          emailError ? "border-red-500" : "border-black"
                        ),
                      }}
                      value={buyerEmail}
                      onChange={(e) => {
                        setBuyerEmail(e.target.value);
                        if (emailError) setEmailError("");
                      }}
                    />
                    {emailError && (
                      <p className="text-xs font-medium text-red-500">
                        {emailError}
                      </p>
                    )}
                  </div>
                )}

                <SmsOptIn value={smsOptIn} onChange={setSmsOptIn} />

                <div
                  className={joinClassNames(
                    "space-y-4",
                    formType !== "contact" ? "border-t pt-6" : ""
                  )}
                >
                  {formType !== "contact" && (
                    <h3 className="mb-4 text-lg font-semibold">
                      Payment Method
                    </h3>
                  )}

                  {orderTotal}
                  {(() => {
                    const sellerStorefront =
                      singleSellerShopProfile?.content?.storefront;
                    // Escrow is opt-in on BOTH sides: the deployment flag and
                    // the seller's storefront setting, and the buyer must be
                    // signed in (the commitment binds their pubkey).
                    const escrowAvailable =
                      isSingleSeller &&
                      isEscrowAvailableForSeller(sellerStorefront) &&
                      isLoggedIn &&
                      !!signer;
                    const cardAvailable = isSingleSeller
                      ? isStripeMerchant || squareCardEligible
                      : allSellersHaveStripe || multiSellerCardEligible;
                    const fiatAvailable = isSingleSeller
                      ? Object.keys(fiatPaymentOptions).length > 0
                      : isMultiFiatAvailable;
                    // Bitcoin-off is a per-seller setting, so only honor it for
                    // single-seller carts — and only when a card/fiat option
                    // remains (fail-safe: never leave a buyer unable to pay).
                    const showBitcoinGroup =
                      !isSingleSeller ||
                      sellerStorefront?.acceptBitcoin !== false ||
                      !(cardAvailable || fiatAvailable);
                    // Button order is also per-seller; multi-seller carts fall
                    // back to the default order.
                    const order = orderedPaymentMethodGroups(
                      isSingleSeller
                        ? sellerStorefront?.paymentMethodOrder
                        : undefined
                    );

                    const groupNodes: Record<
                      StorefrontPaymentMethodGroup,
                      ReactNode
                    > = {
                      bitcoin:
                        !hasActiveSubscription &&
                        !hasSubscriptionStripeConflict &&
                        showBitcoinGroup ? (
                          <Fragment key="bitcoin">
                            <Button
                              className={joinClassNames(
                                BLUEBUTTONCLASSNAMES,
                                "h-auto min-h-12 w-full py-3 text-center break-words whitespace-normal",
                                !isFormValid || (!isLoggedIn && !buyerEmail)
                                  ? "cursor-not-allowed opacity-50"
                                  : ""
                              )}
                              disabled={
                                !isFormValid || (!isLoggedIn && !buyerEmail)
                              }
                              onClick={() => {
                                handleFormSubmit((data) =>
                                  onFormSubmit(data, "lightning")
                                )();
                              }}
                              startContent={
                                <span
                                  aria-hidden="true"
                                  className="text-2xl leading-none"
                                >
                                  <BoltIcon
                                    aria-hidden="true"
                                    className="inline h-[1em] w-[1em] align-[-0.125em]"
                                  />
                                </span>
                              }
                            >
                              Pay with Lightning: {formattedLightningCost}
                              {getDiscountLabel(bitcoinDiscountPct)}
                            </Button>

                            {hasTokensAvailable && (
                              <Button
                                className={joinClassNames(
                                  BLUEBUTTONCLASSNAMES,
                                  "h-auto min-h-12 w-full py-3 text-center break-words whitespace-normal",
                                  !isFormValid || (!isLoggedIn && !buyerEmail)
                                    ? "cursor-not-allowed opacity-50"
                                    : ""
                                )}
                                disabled={
                                  !isFormValid || (!isLoggedIn && !buyerEmail)
                                }
                                onClick={() => {
                                  handleFormSubmit((data) =>
                                    onFormSubmit(data, "cashu")
                                  )();
                                }}
                                startContent={
                                  <span
                                    aria-hidden="true"
                                    className="text-2xl leading-none"
                                  >
                                    <BanknotesIcon
                                      aria-hidden="true"
                                      className="inline h-[1em] w-[1em] align-[-0.125em]"
                                    />
                                  </span>
                                }
                              >
                                Pay with Cashu: {formattedLightningCost}
                                {getDiscountLabel(bitcoinDiscountPct)}
                              </Button>
                            )}

                            {hasTokensAvailable && escrowAvailable && (
                              <label className="flex cursor-pointer items-start gap-3 rounded-md border-2 border-black bg-white px-4 py-3 text-left">
                                <input
                                  type="checkbox"
                                  checked={escrowOptIn}
                                  onChange={(e) =>
                                    setEscrowOptIn(e.target.checked)
                                  }
                                  className="mt-1 h-4 w-4 rounded border-gray-300"
                                />
                                <span>
                                  <span className="block text-sm font-bold text-black">
                                    Pay via escrow
                                  </span>
                                  <span className="block text-xs font-medium text-gray-600">
                                    Your Cashu stays locked to the seller until
                                    the order completes. If it never does, you
                                    can reclaim it after{" "}
                                    {Math.round(
                                      ESCROW_DEFAULT_LOCK_SECONDS / 86400
                                    )}{" "}
                                    days from your orders page.
                                  </span>
                                </span>
                              </label>
                            )}

                            {nwcInfo && (
                              <Button
                                className={joinClassNames(
                                  BLUEBUTTONCLASSNAMES,
                                  "h-auto min-h-12 w-full py-3 text-center break-words whitespace-normal",
                                  !isFormValid || (!isLoggedIn && !buyerEmail)
                                    ? "cursor-not-allowed opacity-50"
                                    : ""
                                )}
                                disabled={
                                  !isFormValid ||
                                  (!isLoggedIn && !buyerEmail) ||
                                  isNwcLoading
                                }
                                isLoading={isNwcLoading}
                                onClick={() => {
                                  handleFormSubmit((data) =>
                                    onFormSubmit(data, "nwc")
                                  )();
                                }}
                                startContent={
                                  <span
                                    aria-hidden="true"
                                    className="text-2xl leading-none"
                                  >
                                    <WalletIcon
                                      aria-hidden="true"
                                      className="inline h-[1em] w-[1em] align-[-0.125em]"
                                    />
                                  </span>
                                }
                              >
                                Pay with {nwcInfo.alias || "NWC"}:{" "}
                                {formattedLightningCost}
                                {getDiscountLabel(bitcoinDiscountPct)}
                              </Button>
                            )}
                          </Fragment>
                        ) : null,
                      card:
                        (isSingleSeller &&
                          (isStripeMerchant || squareCardEligible)) ||
                        (!isSingleSeller &&
                          (allSellersHaveStripe || multiSellerCardEligible)) ? (
                          <Button
                            key="card"
                            className={joinClassNames(
                              "shadow-neo h-auto min-h-12 w-full rounded-md border-2 border-black bg-black px-4 py-3 text-center font-bold break-words whitespace-normal text-white transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                              !isFormValid || (!isLoggedIn && !buyerEmail)
                                ? "cursor-not-allowed opacity-50"
                                : ""
                            )}
                            disabled={
                              !isFormValid || (!isLoggedIn && !buyerEmail)
                            }
                            onClick={() => {
                              const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                              if (!buyerEmail || !emailRegex.test(buyerEmail)) {
                                setEmailError(
                                  "Please enter a valid email address to pay with card"
                                );
                                return;
                              }
                              setEmailError("");
                              handleFormSubmit((data) =>
                                onFormSubmit(
                                  data,
                                  isSingleSeller
                                    ? squareCardEligible && !isStripeMerchant
                                      ? "square"
                                      : "stripe"
                                    : allSellersHaveStripe
                                      ? "stripe"
                                      : "multicard"
                                )
                              )();
                            }}
                            startContent={
                              <span
                                aria-hidden="true"
                                className="text-2xl leading-none"
                              >
                                <CreditCardIcon
                                  aria-hidden="true"
                                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                                />
                              </span>
                            }
                          >
                            Pay with Card: {formattedCardCost}
                            {getDiscountLabel(stripeDiscountPct)}
                          </Button>
                        ) : null,
                      fiat:
                        !hasActiveSubscription &&
                        (isSingleSeller
                          ? Object.keys(fiatPaymentOptions).length > 0
                          : isMultiFiatAvailable) ? (
                          <Button
                            key="fiat"
                            className={joinClassNames(
                              "shadow-neo h-auto min-h-12 w-full rounded-md border-2 border-black bg-black px-4 py-3 text-center font-bold break-words whitespace-normal text-white transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                              !isFormValid || (!isLoggedIn && !buyerEmail)
                                ? "cursor-not-allowed opacity-50"
                                : ""
                            )}
                            disabled={
                              !isFormValid || (!isLoggedIn && !buyerEmail)
                            }
                            onClick={() => {
                              handleFormSubmit((data) =>
                                onFormSubmit(data, "fiat")
                              )();
                            }}
                            startContent={
                              <span
                                aria-hidden="true"
                                className="text-2xl leading-none"
                              >
                                <BanknotesIcon
                                  aria-hidden="true"
                                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                                />
                              </span>
                            }
                          >
                            Pay with Cash or Payment App:{" "}
                            {(() => {
                              if (isSingleSeller) {
                                const fiatKeys =
                                  Object.keys(fiatPaymentOptions);
                                const fiatDiscountVals = fiatKeys.map(
                                  (k) => pmDiscounts[k] || 0
                                );
                                const allSame =
                                  fiatDiscountVals.length > 0 &&
                                  fiatDiscountVals.every(
                                    (d) => d === fiatDiscountVals[0]
                                  );
                                if (allSame && fiatDiscountVals[0]! > 0) {
                                  return `${getFormattedFiatCost(
                                    fiatKeys[0]!
                                  )}${getDiscountLabel(fiatDiscountVals[0]!)}`;
                                }
                              }
                              return formatCartMethodCost(
                                nativeTotalCost,
                                totalCost,
                                "card",
                                { stripeFloor: true }
                              );
                            })()}
                          </Button>
                        ) : null,
                    };

                    return order.map((group) => groupNodes[group]);
                  })()}

                  {!isSingleSeller &&
                    !allSellersHaveStripe &&
                    !multiSellerCardEligible && (
                      <p className="mt-2 text-center text-sm text-gray-500">
                        Card payment for a multi-seller cart requires every
                        merchant to accept cards (Stripe or Square). Bitcoin
                        payments are available for all carts.
                      </p>
                    )}
                </div>
              </form>
            </>
          )}
          {orderConfirmed && (
            <div className="flex flex-col items-center justify-center">
              <h3 className="mt-3 text-center text-lg leading-6 font-medium text-gray-900">
                Order confirmed!
              </h3>
              <Image
                alt="Payment Confirmed"
                className="object-cover"
                src="../payment-confirmed.gif"
                width={350}
              />
            </div>
          )}
        </div>
      </div>

      {showFiatPaymentInstructions && (
        <Modal
          backdrop="blur"
          isOpen={showFiatPaymentInstructions}
          onClose={() => {
            setShowFiatPaymentInstructions(false);
            setFiatPaymentConfirmed(false);
            setSelectedFiatOption("");
            setMultiFiatConfirmed({});
            setPendingPaymentData(null);
          }}
          classNames={{
            wrapper: "shadow-neo",
            base: "border-2 border-black rounded-md",
            backdrop: "bg-black/20 backdrop-blur-xs",
            header: "border-b-2 border-black bg-white rounded-t-md text-black",
            body: "py-6 bg-white",
            footer: "border-t-2 border-black bg-white rounded-b-md",
            closeButton:
              "hover:bg-gray-200 active:bg-gray-300 rounded-md text-black",
          }}
          isDismissable={true}
          scrollBehavior={"normal"}
          placement={"center"}
          size="md"
        >
          <ModalContent>
            <ModalHeader className="flex items-center justify-center text-black">
              {isSingleSeller
                ? selectedFiatOption === "cash"
                  ? "Cash Payment"
                  : "Send Payment"
                : "Send Payments"}
            </ModalHeader>
            <ModalBody className="flex flex-col overflow-hidden text-black">
              {isSingleSeller ? (
                selectedFiatOption === "cash" ? (
                  <>
                    <p className="mb-4 text-center text-gray-600">
                      You will need{" "}
                      <span className="font-semibold text-black">
                        {nativeTotalCost !== null && cartCurrency
                          ? `${formatWithCommas(
                              nativeTotalCost,
                              cartCurrency
                            )} (≈ ${formatWithCommas(totalCost, "sats")})`
                          : formatWithCommas(totalCost, "sats")}
                      </span>{" "}
                      in cash for this order.
                    </p>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="paymentConfirmedCart"
                        checked={fiatPaymentConfirmed}
                        onChange={(e) =>
                          setFiatPaymentConfirmed(e.target.checked)
                        }
                        className="h-4 w-4 rounded border-2 border-black accent-black"
                      />
                      <label
                        htmlFor="paymentConfirmedCart"
                        className="text-left text-sm text-gray-700"
                      >
                        I will have the sufficient cash to complete the order
                        upon pickup or delivery
                      </label>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mb-4 text-center text-gray-600">
                      Please send{" "}
                      <span className="font-semibold text-black">
                        {nativeTotalCost !== null && cartCurrency
                          ? `${formatWithCommas(
                              nativeTotalCost,
                              cartCurrency
                            )} (≈ ${formatWithCommas(totalCost, "sats")})`
                          : formatWithCommas(totalCost, "sats")}
                      </span>{" "}
                      to:
                    </p>
                    <div className="shadow-neo mb-4 rounded-md border-2 border-black bg-gray-50 p-4">
                      <p className="text-center font-semibold text-black">
                        <PaymentOptionLabel
                          label={selectedFiatOption}
                          markWidth={28}
                        />
                        :{" "}
                        {singleSellerPubkey &&
                          (profileContext.profileData.get(singleSellerPubkey)
                            ?.content?.fiat_options?.[selectedFiatOption] ||
                            "N/A")}
                      </p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="paymentConfirmedCart"
                        checked={fiatPaymentConfirmed}
                        onChange={(e) =>
                          setFiatPaymentConfirmed(e.target.checked)
                        }
                        className="h-4 w-4 rounded border-2 border-black accent-black"
                      />
                      <label
                        htmlFor="paymentConfirmedCart"
                        className="text-sm text-gray-700"
                      >
                        I have sent the payment
                      </label>
                    </div>
                  </>
                )
              ) : (
                <div className="space-y-6">
                  {sellersWithFiat.map((sellerPubkey) => {
                    const sellerName = getSellerDisplayName(sellerPubkey);
                    const breakdown = getSellerCostBreakdown(sellerPubkey);
                    const sellerFiatOption =
                      multiFiatSelections[sellerPubkey] || "";
                    const sellerFiatHandle =
                      multiFiatOptions[sellerPubkey]?.[sellerFiatOption] || "";
                    const amountDisplay =
                      !isSatsCart &&
                      breakdown.nativeTotal !== null &&
                      cartCurrency
                        ? `${formatWithCommas(
                            breakdown.nativeTotal,
                            cartCurrency
                          )} (≈ ${formatWithCommas(
                            breakdown.satsTotal,
                            "sats"
                          )})`
                        : formatWithCommas(breakdown.satsTotal, "sats");

                    return (
                      <div
                        key={sellerPubkey}
                        className="shadow-neo rounded-md border-2 border-black bg-gray-50 p-4"
                      >
                        <p className="mb-2 font-bold text-black">
                          {sellerName}
                        </p>
                        {sellerFiatOption === "cash" ? (
                          <>
                            <p className="mb-2 text-sm text-gray-600">
                              You will need{" "}
                              <span className="font-semibold text-black">
                                {amountDisplay}
                              </span>{" "}
                              in cash for this merchant.
                            </p>
                            <div className="flex items-center space-x-2">
                              <input
                                type="checkbox"
                                id={`paymentConfirmed-${sellerPubkey}`}
                                checked={
                                  multiFiatConfirmed[sellerPubkey] || false
                                }
                                onChange={(e) =>
                                  setMultiFiatConfirmed((prev) => ({
                                    ...prev,
                                    [sellerPubkey]: e.target.checked,
                                  }))
                                }
                                className="h-4 w-4 rounded border-2 border-black accent-black"
                              />
                              <label
                                htmlFor={`paymentConfirmed-${sellerPubkey}`}
                                className="text-left text-sm text-gray-700"
                              >
                                I will have the sufficient cash for this
                                merchant
                              </label>
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="mb-2 text-sm text-gray-600">
                              Please send{" "}
                              <span className="font-semibold text-black">
                                {amountDisplay}
                              </span>{" "}
                              to:
                            </p>
                            <p className="mb-3 text-center font-semibold text-black">
                              <PaymentOptionLabel
                                label={sellerFiatOption}
                                markWidth={28}
                              />
                              : {sellerFiatHandle || "N/A"}
                            </p>
                            <div className="flex items-center space-x-2">
                              <input
                                type="checkbox"
                                id={`paymentConfirmed-${sellerPubkey}`}
                                checked={
                                  multiFiatConfirmed[sellerPubkey] || false
                                }
                                onChange={(e) =>
                                  setMultiFiatConfirmed((prev) => ({
                                    ...prev,
                                    [sellerPubkey]: e.target.checked,
                                  }))
                                }
                                className="h-4 w-4 rounded border-2 border-black accent-black"
                              />
                              <label
                                htmlFor={`paymentConfirmed-${sellerPubkey}`}
                                className="text-sm text-gray-700"
                              >
                                I have sent the payment to this merchant
                              </label>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <FailureModal
                inline
                bodyText={failureText}
                isOpen={showFailureModal}
                onClose={() => {
                  setShowFailureModal(false);
                  setFailureText("");
                }}
              />
            </ModalBody>
            <ModalFooter className="flex justify-center gap-2">
              <Button
                onClick={() => {
                  setShowFiatPaymentInstructions(false);
                  setFiatPaymentConfirmed(false);
                  setSelectedFiatOption("");
                  setMultiFiatConfirmed({});
                  setPendingPaymentData(null);
                }}
                className="shadow-neo rounded-md border-2 border-black bg-white px-6 py-2 font-bold text-black transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
              >
                Cancel
              </Button>
              <Button
                onClick={() => void handleConfirmFiatPayment()}
                disabled={
                  isSingleSeller
                    ? !fiatPaymentConfirmed
                    : !allMultiFiatConfirmed
                }
                className={joinClassNames(
                  "shadow-neo rounded-md border-2 border-black bg-black px-6 py-2 font-bold text-white transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                  (
                    isSingleSeller
                      ? !fiatPaymentConfirmed
                      : !allMultiFiatConfirmed
                  )
                    ? "cursor-not-allowed opacity-50"
                    : ""
                )}
              >
                {isSingleSeller
                  ? selectedFiatOption === "cash"
                    ? "Confirm Order"
                    : "Confirm Payment Sent"
                  : "Confirm All Payments"}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      )}

      <Modal
        backdrop="blur"
        disableAnimation
        isOpen={showFiatTypeOption && !showFiatPaymentInstructions}
        onClose={() => {
          setShowFiatTypeOption(false);
          setMultiFiatSelections({});
        }}
        classNames={{
          wrapper: "shadow-neo",
          base: "border-2 border-black rounded-md",
          backdrop: "bg-black/20 backdrop-blur-xs",
          header: "border-b-2 border-black bg-white rounded-t-md text-black",
          body: "py-6 bg-white",
          footer: "border-t-2 border-black bg-white rounded-b-md",
          closeButton:
            "hover:bg-gray-200 active:bg-gray-300 rounded-md text-black",
        }}
        isDismissable={true}
        scrollBehavior={"normal"}
        placement={"center"}
        size="md"
      >
        <ModalContent>
          <ModalHeader className="flex items-center justify-center text-black">
            Select your payment method{!isSingleSeller ? "s" : ""}
          </ModalHeader>
          <ModalBody className="flex flex-col overflow-hidden text-black">
            {isSingleSeller ? (
              <div className="flex items-center justify-center">
                <Select
                  label="Payment Options"
                  className="max-w-xs"
                  classNames={{
                    trigger:
                      "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white data-[hover=true]:!bg-white data-[focus=true]:!bg-white",
                    value: "!text-black",
                    label: "text-gray-600",
                    popoverContent: "border-2 border-black rounded-md bg-white",
                    listbox: "!text-black",
                  }}
                  onChange={(e) => {
                    setSelectedFiatOption(e.target.value);
                    setShowFiatTypeOption(false);
                    setShowFiatPaymentInstructions(true);
                  }}
                >
                  {fiatPaymentOptions &&
                    Object.keys(fiatPaymentOptions).map((option) => (
                      <SelectItem
                        key={option}
                        textValue={option}
                        className="text-black"
                      >
                        <PaymentOptionLabel label={option} markWidth={28} />
                      </SelectItem>
                    ))}
                </Select>
              </div>
            ) : (
              <div className="space-y-4">
                {sellersWithFiat.map((sellerPubkey) => {
                  const sellerName = getSellerDisplayName(sellerPubkey);
                  const opts = multiFiatOptions[sellerPubkey] || {};
                  return (
                    <div key={sellerPubkey}>
                      <p className="mb-1 font-bold text-black">{sellerName}</p>
                      <Select
                        label="Payment Option"
                        className="max-w-xs"
                        classNames={{
                          trigger:
                            "border-2 border-black rounded-md shadow-neo !bg-white hover:!bg-white data-[hover=true]:!bg-white data-[focus=true]:!bg-white",
                          value: "!text-black",
                          label: "text-gray-600",
                          popoverContent:
                            "border-2 border-black rounded-md bg-white",
                          listbox: "!text-black",
                        }}
                        selectedKeys={
                          multiFiatSelections[sellerPubkey]
                            ? new Set([multiFiatSelections[sellerPubkey]!])
                            : new Set<string>()
                        }
                        onChange={(e) => {
                          setMultiFiatSelections((prev) => ({
                            ...prev,
                            [sellerPubkey]: e.target.value,
                          }));
                        }}
                      >
                        {Object.keys(opts).map((option) => (
                          <SelectItem
                            key={option}
                            textValue={option}
                            className="text-black"
                          >
                            <PaymentOptionLabel label={option} markWidth={28} />
                          </SelectItem>
                        ))}
                      </Select>
                    </div>
                  );
                })}
              </div>
            )}
            <FailureModal
              inline
              bodyText={failureText}
              isOpen={showFailureModal}
              onClose={() => {
                setShowFailureModal(false);
                setFailureText("");
              }}
            />
          </ModalBody>
          {!isSingleSeller && (
            <ModalFooter className="flex justify-center">
              <Button
                onClick={() => {
                  setShowFiatTypeOption(false);
                  setShowFiatPaymentInstructions(true);
                }}
                disabled={!allMultiFiatSelected}
                className={joinClassNames(
                  "shadow-neo rounded-md border-2 border-black bg-black px-6 py-2 font-bold text-white transition-transform hover:-translate-y-0.5 active:translate-y-0.5",
                  !allMultiFiatSelected ? "cursor-not-allowed opacity-50" : ""
                )}
              >
                Continue
              </Button>
            </ModalFooter>
          )}
        </ModalContent>
      </Modal>

      <SignInModal isOpen={isOpen} onClose={onClose} />

      <FailureModal
        bodyText={failureText}
        isOpen={
          showFailureModal &&
          !showFiatPaymentInstructions &&
          !showFiatTypeOption &&
          !walletRecovery.isOpen &&
          !hasTimedOut &&
          !isOpen &&
          cashuStartedAtMs === null
        }
        onClose={() => {
          setShowFailureModal(false);
          setFailureText("");
        }}
      />

      <FailureModal
        bodyText="The payment window has timed out. Please try again if you'd like to complete your purchase."
        isOpen={
          hasTimedOut &&
          !showFiatPaymentInstructions &&
          !showFiatTypeOption &&
          !isOpen &&
          !walletRecovery.isOpen &&
          cashuStartedAtMs === null
        }
        onClose={() => {
          setHasTimedOut(false);
          setStripeTimeoutSeconds(STRIPE_TIMEOUT_SECONDS);
        }}
      />

      <WalletRecoveryModal
        isOpen={walletRecovery.isOpen}
        onClose={() => setWalletRecovery({ isOpen: false, amountSats: 0 })}
        amountSats={walletRecovery.amountSats}
        mintUrl={walletRecovery.mintUrl}
        isLoggedIn={isLoggedIn}
        pendingRecovery={walletRecovery.pendingRecovery}
      />

      {/* Direct Cashu processing overlay. Non-dismissable so the buyer
          can't accidentally close it mid-swap; cleared by the finally in
          handleCashuPayment regardless of outcome. */}
      <Modal
        backdrop="blur"
        isOpen={cashuStartedAtMs !== null}
        hideCloseButton
        isDismissable={false}
        isKeyboardDismissDisabled
        classNames={{
          body: "py-6 bg-white",
          backdrop: "bg-black/50 backdrop-opacity-60",
          header: "border-b-4 border-black bg-white rounded-t-md",
          wrapper: "items-center justify-center",
          base: "border-4 border-black shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] rounded-md",
        }}
        placement="center"
        size="sm"
      >
        <ModalContent>
          <ModalHeader className="flex items-center justify-center font-bold text-black">
            Processing Cashu payment
          </ModalHeader>
          <ModalBody className="flex flex-col items-center gap-3 text-black">
            <Spinner size="lg" />
            <PaymentElapsed startedAtMs={cashuStartedAtMs} />
            <p className="text-center text-sm">
              Please don&apos;t close this tab while your mint completes the
              payment.
            </p>
          </ModalBody>
        </ModalContent>
      </Modal>
    </div>
  );
}
