// Shared, sourced fee figures for the farm fee calculator page and the
// public MCP tools. Self-sown plan prices come from utils/pro/constants.
// Competitor figures come from utils/seo/farm-costs.ts (checked 2027-01-01)
// and the published ranges in utils/seo/model.ts (checked 2027-01-01).
// Do not add a platform here without a dated source already in the repo.

import {
  FREE_FEATURES,
  PRO_FEATURES,
  WRANGLER_EXTRA_FEATURES,
} from "@/components/pro/plan-features";
import {
  PRO_ANNUAL_PRICE_CENTS,
  PRO_MONTHLY_PRICE_CENTS,
  WRANGLER_LIFETIME_PRICE_CENTS,
} from "@/utils/pro/constants";
import { formatPageDate } from "@/utils/seo/dates";
import { getSiteUrl } from "@/utils/site-url";

export const CALCULATOR_PATH = "/tools/farm-fee-calculator";

export function calculatorQuery(inputs: {
  monthlySales?: number | string;
  orderCount?: number | string;
  averageOrderValue?: number | string;
  currentPlatform?: string | null;
}): string {
  const params = new URLSearchParams();
  if (inputs.monthlySales !== undefined && inputs.monthlySales !== "")
    params.set("monthlySales", String(inputs.monthlySales));
  if (inputs.orderCount !== undefined && inputs.orderCount !== "")
    params.set("orderCount", String(inputs.orderCount));
  if (inputs.averageOrderValue !== undefined && inputs.averageOrderValue !== "")
    params.set("averageOrderValue", String(inputs.averageOrderValue));
  if (inputs.currentPlatform)
    params.set("currentPlatform", String(inputs.currentPlatform));
  const qs = params.toString();
  return qs ? `${CALCULATOR_PATH}?${qs}` : CALCULATOR_PATH;
}

export function calculatorUrl(
  inputs: Parameters<typeof calculatorQuery>[0] = {}
): string {
  return `${getSiteUrl()}${calculatorQuery(inputs)}`;
}
// Single source of truth for every "prices checked" date on the calculator
// and in get_pricing / estimate_fees. The 2027 SEO refresh re-verified these
// figures on January 1, 2027; keep this ISO date in sync with that check.
export const PRICES_CHECKED = "2027-01-01";
export const SELF_SOWN_CHECKED = PRICES_CHECKED;
export const COMPETITOR_CHECKED = PRICES_CHECKED;
export const RANGE_CHECKED = PRICES_CHECKED;
export const STRIPE_SOURCE = {
  href: "https://stripe.com/pricing",
  label: "Stripe: US domestic card fees",
  checked: COMPETITOR_CHECKED,
};

export type MoneyRange = { minCents: number; maxCents: number };

export type SourceRef = {
  href: string;
  label: string;
  checked: string;
};

export type ProcessorRate = {
  percentBps: number;
  fixedCents: number;
  label: string;
  source: SourceRef;
};

export type CompetitorId =
  | "barn2door"
  | "local-line"
  | "grazecart"
  | "shopify"
  | "homegrown"
  | "grownby"
  | "locally-grown"
  | "square"
  | "hotplate"
  | "big-cartel"
  | "etsy";

export type SelfSownPlanId =
  | "free"
  | "herd-monthly"
  | "herd-annual"
  | "wrangler";

type CompetitorPlan = {
  id: CompetitorId;
  name: string;
  modeledPlan: string;
  monthlyCents: number;
  monthlyRange?: MoneyRange;
  setupCents: number | null;
  setupRange?: MoneyRange;
  processor: ProcessorRate | null;
  sellerFee:
    | { kind: "none" }
    | { kind: "percent"; bps: number; label: string }
    | { kind: "etsy"; listingCents: number; transactionBps: number }
    | {
        kind: "barn2door";
        connectMonthlyCents: number;
        serviceBps: number;
      };
  buyerFee:
    | { kind: "none" }
    | { kind: "percent"; bps: number }
    | { kind: "percent-plus"; bps: number; fixedCents: number };
  notes: string[];
  sources: SourceRef[];
  incomplete: boolean;
};

const stripeStandard: ProcessorRate = {
  percentBps: 290,
  fixedCents: 30,
  label: "Stripe standard US online cards, 2.9% + $0.30",
  source: STRIPE_SOURCE,
};

const source = (
  href: string,
  label: string,
  checked = COMPETITOR_CHECKED
): SourceRef => ({ href, label, checked });

export const COMPETITOR_PLANS: CompetitorPlan[] = [
  {
    id: "barn2door",
    name: "Barn2Door",
    modeledPlan: "Entrepreneur, annual billing",
    monthlyCents: 9900,
    monthlyRange: { minCents: 9900, maxCents: 29900 },
    setupCents: 39900,
    setupRange: { minCents: 39900, maxCents: 59900 },
    processor: stripeStandard,
    sellerFee: {
      kind: "barn2door",
      connectMonthlyCents: 500,
      serviceBps: 300,
    },
    buyerFee: { kind: "none" },
    notes: [
      "Modeled on Entrepreneur at $99/mo billed yearly plus $399 setup.",
      `Published plans run $99–$299/mo plus $399–$599 setup (checked ${formatPageDate(PRICES_CHECKED)}).`,
      "3% service charge applies to the subscription and setup, plus $5/month for Connect.",
      "Gross-transfer fee is modeled at 3% below $100,000 annual sales, 2% from $100,000, and 1% from $250,000.",
    ],
    sources: [
      source("https://www.barn2door.com/pricing", "Barn2Door pricing"),
      source(
        "https://www.barn2door.com/terms",
        "Barn2Door terms: service and merchant fees"
      ),
    ],
    incomplete: false,
  },
  {
    id: "local-line",
    name: "Local Line",
    modeledPlan: "Core, annual billing",
    monthlyCents: 8700,
    setupCents: 0,
    processor: stripeStandard,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "none" },
    notes: [
      "Core is $87/mo billed annually ($1,044/year). The December 2026 promotion is excluded.",
    ],
    sources: [
      source(
        "https://www.localline.co/suppliers/pricing",
        "Local Line pricing"
      ),
    ],
    incomplete: false,
  },
  {
    id: "grazecart",
    name: "GrazeCart",
    modeledPlan: "Starter, annual billing",
    monthlyCents: 8900,
    setupCents: null,
    processor: null,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "none" },
    notes: [
      "Starter is $89/mo billed annually. Higher tiers are unpublished.",
      "Setup, processing and other variable fees are unverified, so the seller total is a known subtotal.",
    ],
    sources: [source("https://www.grazecart.com/pricing", "GrazeCart pricing")],
    incomplete: true,
  },
  {
    id: "shopify",
    name: "Shopify",
    modeledPlan: "Basic, annual billing, Shopify Payments",
    monthlyCents: 2900,
    monthlyRange: { minCents: 2900, maxCents: 3900 },
    setupCents: 0,
    processor: stripeStandard,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "none" },
    notes: [
      "Basic is $29/mo billed annually or $39/mo month-to-month.",
      "Card rate assumes Shopify Payments at the starting 2.9% + $0.30. A 2% extra sale fee applies if Shopify Payments is not used.",
    ],
    sources: [source("https://www.shopify.com/pricing", "Shopify pricing")],
    incomplete: false,
  },
  {
    id: "homegrown",
    name: "Homegrown",
    modeledPlan: "Annual billing",
    monthlyCents: 1000,
    monthlyRange: { minCents: 1000, maxCents: 1250 },
    setupCents: 0,
    processor: stripeStandard,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "none" },
    notes: ["Annual billing is $10/mo; month-to-month is $12.50."],
    sources: [
      source(
        "https://support.findhomegrown.com/en/articles/10684249-how-much-does-homegrown-cost",
        "Homegrown pricing"
      ),
    ],
    incomplete: false,
  },
  {
    id: "grownby",
    name: "GrownBy",
    modeledPlan: "Free",
    monthlyCents: 0,
    setupCents: 0,
    processor: stripeStandard,
    sellerFee: { kind: "percent", bps: 200, label: "2% co-op fee" },
    buyerFee: { kind: "none" },
    notes: ["Farm covers a 2% co-op fee plus Stripe processing."],
    sources: [source("https://coop.grownby.com/fees", "GrownBy fees")],
    incomplete: false,
  },
  {
    id: "locally-grown",
    name: "Locally Grown",
    modeledPlan: "Marketplace listing",
    monthlyCents: 0,
    setupCents: 0,
    processor: null,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "percent", bps: 300 },
    notes: [
      "Buyer covers 3%. Separate card terms are unverified, so seller totals are incomplete.",
    ],
    sources: [
      source(
        "https://www.locallygrown.app/farm-marketing",
        "Locally Grown farm marketing"
      ),
    ],
    incomplete: true,
  },
  {
    id: "square",
    name: "Square Online",
    modeledPlan: "Free",
    monthlyCents: 0,
    setupCents: 0,
    processor: {
      percentBps: 330,
      fixedCents: 30,
      label: "Square US online cards, 3.3% + $0.30",
      source: source("https://squareup.com/us/en/pricing", "Square pricing"),
    },
    sellerFee: { kind: "none" },
    buyerFee: { kind: "none" },
    notes: ["Free plan is $0/mo plus US online processing at 3.3% + $0.30."],
    sources: [source("https://squareup.com/us/en/pricing", "Square pricing")],
    incomplete: false,
  },
  {
    id: "hotplate",
    name: "Hotplate",
    modeledPlan: "Standard",
    monthlyCents: 0,
    setupCents: 0,
    processor: stripeStandard,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "percent-plus", bps: 500, fixedCents: 55 },
    notes: [
      "Buyer adds 5% + $0.55. Card fee applies to the full checkout including that buyer fee.",
    ],
    sources: [source("https://www.hotplate.com/pricing", "Hotplate pricing")],
    incomplete: false,
  },
  {
    id: "big-cartel",
    name: "Big Cartel",
    modeledPlan: "Platinum, month-to-month",
    monthlyCents: 1500,
    setupCents: 0,
    processor: stripeStandard,
    sellerFee: { kind: "none" },
    buyerFee: { kind: "none" },
    notes: ["Platinum is $15/mo month-to-month with Stripe."],
    sources: [
      source("https://www.bigcartel.com/pricing", "Big Cartel pricing"),
    ],
    incomplete: false,
  },
  {
    id: "etsy",
    name: "Etsy",
    modeledPlan: "Standard, eligible handmade item",
    monthlyCents: 0,
    setupCents: null,
    processor: {
      percentBps: 300,
      fixedCents: 25,
      label: "Etsy Payments US, 3% + $0.25",
      source: source(
        "https://www.etsy.com/legal/etsy-payments/",
        "Etsy Payments: US rates"
      ),
    },
    sellerFee: { kind: "etsy", listingCents: 20, transactionBps: 650 },
    buyerFee: { kind: "none" },
    notes: [
      "One $0.20 listing per order, 6.5% transaction fee and 3% + $0.25 processing.",
      "Possible setup fee is unknown. Offsite Ads are excluded.",
    ],
    sources: [
      source("https://www.etsy.com/legal/fees/", "Etsy fees"),
      source(
        "https://www.etsy.com/legal/etsy-payments/",
        "Etsy Payments: US rates"
      ),
    ],
    incomplete: true,
  },
];

export const COMPETITOR_IDS = COMPETITOR_PLANS.map((plan) => plan.id) as [
  CompetitorId,
  ...CompetitorId[],
];

export function isCalculatorCompetitorId(value: string): value is CompetitorId {
  return COMPETITOR_IDS.includes(value as CompetitorId);
}

export const OMITTED_PLATFORMS = [
  {
    name: "Castiron",
    reason:
      "Current seller enrollment and checkout terms are unverified in the repo.",
  },
  {
    name: "BeefMaps",
    reason: "Directory listing, not a store; no sourced checkout fees.",
  },
  {
    name: "Facebook Marketplace",
    reason:
      "Repo only records a shipped-order selling fee, not a complete farm-store fee model.",
  },
] as const;

export type FeeInputs = {
  monthlySales: number;
  orderCount: number;
  averageOrderValue: number;
};

export type CostSlice = {
  platformCents: number | null;
  processorCents: number | null;
  otherSellerCents: number | null;
  buyerCents: number;
  setupCents: number | null;
  sellerTotalCents: number | null;
  incomplete: boolean;
};

export type PlanEstimate = {
  id: string;
  name: string;
  modeledPlan: string;
  monthly: CostSlice;
  annual: CostSlice;
  firstYear: CostSlice;
  monthlyPlatformRange?: MoneyRange;
  setupRange?: MoneyRange;
  notes: string[];
  sources: SourceRef[];
  checked: string;
};

export type EstimateResult = {
  inputs: FeeInputs & { annualSales: number; annualOrders: number };
  assumptions: string[];
  selfSown: PlanEstimate[];
  competitors: PlanEstimate[];
  currentPlatform: PlanEstimate | null;
  checked: { selfSown: string; competitors: string; ranges: string };
  calculatorUrl: string;
};

const MAX_SALES = 10_000_000;
const MAX_ORDERS = 1_000_000;
const MAX_AOV = 100_000;

export function parseFeeInputs(raw: {
  monthlySales?: unknown;
  orderCount?: unknown;
  averageOrderValue?: unknown;
}): FeeInputs {
  const monthlySales = asPositiveNumber(raw.monthlySales, "monthlySales");
  const orderCount = asPositiveNumber(raw.orderCount, "orderCount");
  const averageOrderValue = asPositiveNumber(
    raw.averageOrderValue,
    "averageOrderValue"
  );
  if (monthlySales > MAX_SALES) throw new Error("monthlySales is too large");
  if (orderCount > MAX_ORDERS) throw new Error("orderCount is too large");
  if (averageOrderValue > MAX_AOV)
    throw new Error("averageOrderValue is too large");
  const implied = orderCount * averageOrderValue;
  if (Math.abs(implied - monthlySales) > Math.max(0.01, orderCount * 0.01)) {
    throw new Error(
      "Monthly sales should equal orders times average order value."
    );
  }
  return { monthlySales, orderCount, averageOrderValue };
}

function asPositiveNumber(value: unknown, name: string): number {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return n;
}

function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

function cardFeeCents(
  chargeCents: number,
  rate: ProcessorRate,
  orders: number
): number {
  const perOrder =
    Math.round((chargeCents * rate.percentBps) / 10_000) + rate.fixedCents;
  return Math.round(perOrder * orders);
}

function barnTransferBps(annualSalesCents: number): number {
  if (annualSalesCents >= 25_000_000) return 100;
  if (annualSalesCents >= 10_000_000) return 200;
  return 300;
}

function emptySlice(incomplete: boolean): CostSlice {
  return {
    platformCents: 0,
    processorCents: 0,
    otherSellerCents: 0,
    buyerCents: 0,
    setupCents: 0,
    sellerTotalCents: 0,
    incomplete,
  };
}

function sumSeller(slice: CostSlice): number | null {
  if (slice.platformCents === null || slice.otherSellerCents === null) {
    return null;
  }
  return (
    slice.platformCents + (slice.processorCents ?? 0) + slice.otherSellerCents
  );
}

function divCents(value: number | null): number | null {
  return value === null ? null : Math.round(value / 12);
}

function monthlyFromAnnual(
  annual: CostSlice,
  platformMonthly: number
): CostSlice {
  const monthly: CostSlice = {
    platformCents: platformMonthly,
    processorCents: divCents(annual.processorCents),
    otherSellerCents: divCents(annual.otherSellerCents),
    buyerCents: Math.round(annual.buyerCents / 12),
    setupCents: 0,
    sellerTotalCents: null,
    incomplete: annual.incomplete,
  };
  monthly.sellerTotalCents = sumSeller(monthly);
  return monthly;
}

function withFirstYear(annual: CostSlice, setup: number | null) {
  const firstYear: CostSlice = {
    ...annual,
    setupCents: setup,
    sellerTotalCents:
      annual.sellerTotalCents === null
        ? null
        : annual.sellerTotalCents + (setup ?? 0),
    incomplete: annual.incomplete || setup === null,
  };
  return firstYear;
}

function selfSownEstimate(id: SelfSownPlanId, inputs: FeeInputs): PlanEstimate {
  const aovCents = dollarsToCents(inputs.averageOrderValue);
  const annualOrders = inputs.orderCount * 12;
  const processor = cardFeeCents(aovCents, stripeStandard, annualOrders);
  let platformMonthly = 0;
  let platformAnnual = 0;
  let setup = 0;
  let name = "Self-sown Free";
  let modeledPlan = "Free";
  if (id === "herd-monthly") {
    platformMonthly = PRO_MONTHLY_PRICE_CENTS;
    platformAnnual = PRO_MONTHLY_PRICE_CENTS * 12;
    name = "Self-sown Herd, monthly";
    modeledPlan = "Herd monthly";
  } else if (id === "herd-annual") {
    platformMonthly = Math.round(PRO_ANNUAL_PRICE_CENTS / 12);
    platformAnnual = PRO_ANNUAL_PRICE_CENTS;
    name = "Self-sown Herd, annual";
    modeledPlan = "Herd annual";
  } else if (id === "wrangler") {
    setup = WRANGLER_LIFETIME_PRICE_CENTS;
    name = "Self-sown Wrangler";
    modeledPlan = "Wrangler lifetime";
  }
  const annual = emptySlice(false);
  annual.platformCents = platformAnnual;
  annual.processorCents = processor;
  annual.sellerTotalCents = sumSeller(annual);
  const monthly = monthlyFromAnnual(annual, platformMonthly);
  const firstYear = withFirstYear(annual, setup);
  return {
    id,
    name,
    modeledPlan,
    monthly,
    annual,
    firstYear,
    notes: [
      "Self-sown charges no platform commission.",
      "Card processing is separate and uses Stripe standard US rates in this model. Cash and Bitcoin have no card fee.",
      id === "wrangler"
        ? "Wrangler is a one-time lifetime payment. Hosting and payment accounts stay separate."
        : "Donations are optional and modeled at 0%.",
    ],
    sources: [
      {
        href: "https://self-sown.com/pricing",
        label: "Self-sown pricing",
        checked: SELF_SOWN_CHECKED,
      },
      STRIPE_SOURCE,
    ],
    checked: SELF_SOWN_CHECKED,
  };
}

function competitorAnnual(plan: CompetitorPlan, inputs: FeeInputs): CostSlice {
  const annualSalesCents = Math.round(inputs.monthlySales * 12 * 100);
  const aovCents = dollarsToCents(inputs.averageOrderValue);
  const orders = inputs.orderCount * 12;
  const slice = emptySlice(plan.incomplete);
  slice.platformCents = plan.monthlyCents * 12;
  slice.setupCents = 0;

  let buyerPerOrder = 0;
  if (plan.buyerFee.kind === "percent") {
    buyerPerOrder = Math.round((aovCents * plan.buyerFee.bps) / 10_000);
  } else if (plan.buyerFee.kind === "percent-plus") {
    buyerPerOrder =
      Math.round((aovCents * plan.buyerFee.bps) / 10_000) +
      plan.buyerFee.fixedCents;
  }
  slice.buyerCents = Math.round(buyerPerOrder * orders);

  if (plan.processor) {
    slice.processorCents = cardFeeCents(
      aovCents + buyerPerOrder,
      plan.processor,
      orders
    );
  } else {
    slice.processorCents = null;
  }

  if (plan.sellerFee.kind === "percent") {
    slice.otherSellerCents = Math.round(
      (annualSalesCents * plan.sellerFee.bps) / 10_000
    );
  } else if (plan.sellerFee.kind === "etsy") {
    slice.otherSellerCents = Math.round(
      orders *
        (plan.sellerFee.listingCents +
          Math.round((aovCents * plan.sellerFee.transactionBps) / 10_000))
    );
  } else if (plan.sellerFee.kind === "barn2door") {
    const transfer = Math.round(
      (annualSalesCents * barnTransferBps(annualSalesCents)) / 10_000
    );
    const service = Math.round(
      (plan.monthlyCents * 12 * plan.sellerFee.serviceBps) / 10_000
    );
    slice.otherSellerCents =
      plan.sellerFee.connectMonthlyCents * 12 + service + transfer;
  } else {
    slice.otherSellerCents = 0;
  }

  slice.sellerTotalCents = sumSeller(slice);
  slice.incomplete =
    plan.incomplete ||
    slice.processorCents === null ||
    slice.otherSellerCents === null;
  return slice;
}

function competitorEstimate(
  plan: CompetitorPlan,
  inputs: FeeInputs
): PlanEstimate {
  const annual = competitorAnnual(plan, inputs);
  const monthly = monthlyFromAnnual(annual, plan.monthlyCents);
  let setup = plan.setupCents;
  if (plan.sellerFee.kind === "barn2door" && setup !== null) {
    setup += Math.round((setup * plan.sellerFee.serviceBps) / 10_000);
  }
  const firstYear = withFirstYear(annual, setup);
  return {
    id: plan.id,
    name: plan.name,
    modeledPlan: plan.modeledPlan,
    monthly,
    annual,
    firstYear,
    monthlyPlatformRange: plan.monthlyRange,
    setupRange: plan.setupRange,
    notes: plan.notes,
    sources: plan.sources,
    checked: COMPETITOR_CHECKED,
  };
}

export function estimateFees(
  raw: FeeInputs & { currentPlatform?: string | null }
): EstimateResult {
  const inputs = parseFeeInputs(raw);
  const currentId = raw.currentPlatform?.trim() || null;
  if (
    currentId &&
    currentId !== "self-sown" &&
    !COMPETITOR_IDS.includes(currentId as CompetitorId)
  ) {
    throw new Error("currentPlatform is not a sourced platform id");
  }
  const competitors = COMPETITOR_PLANS.map((plan) =>
    competitorEstimate(plan, inputs)
  );
  return {
    inputs: {
      ...inputs,
      annualSales: inputs.monthlySales * 12,
      annualOrders: inputs.orderCount * 12,
    },
    assumptions: [
      "US dollars. 100% domestic online cards. Processor fees are rounded per order.",
      "Platform fees and payment-processor fees are listed separately.",
      "Buyer fees are not deducted from the seller total.",
      "Tax, delivery, tips, refunds, ads, domains, labor and custom rates are excluded.",
      "Figures use public prices already recorded in this repository. Confirm current vendor terms before switching.",
    ],
    selfSown: (
      ["free", "herd-monthly", "herd-annual", "wrangler"] as SelfSownPlanId[]
    ).map((id) => selfSownEstimate(id, inputs)),
    competitors,
    currentPlatform:
      currentId && currentId !== "self-sown"
        ? (competitors.find((row) => row.id === currentId) ?? null)
        : currentId === "self-sown"
          ? selfSownEstimate("free", inputs)
          : null,
    checked: {
      selfSown: SELF_SOWN_CHECKED,
      competitors: COMPETITOR_CHECKED,
      ranges: RANGE_CHECKED,
    },
    calculatorUrl: calculatorUrl({
      monthlySales: inputs.monthlySales,
      orderCount: inputs.orderCount,
      averageOrderValue: inputs.averageOrderValue,
      currentPlatform: currentId,
    }),
  };
}

export function getPricing() {
  return {
    lastUpdated: SELF_SOWN_CHECKED,
    currency: "usd",
    platformFee: {
      percent: 0,
      note: "Self-sown takes no platform commission on sales.",
    },
    plans: [
      {
        id: "free",
        name: "Free",
        priceCents: 0,
        billing: "none",
        included: FREE_FEATURES,
      },
      {
        id: "herd-monthly",
        name: "Herd",
        priceCents: PRO_MONTHLY_PRICE_CENTS,
        billing: "monthly",
        included: PRO_FEATURES,
      },
      {
        id: "herd-annual",
        name: "Herd",
        priceCents: PRO_ANNUAL_PRICE_CENTS,
        billing: "annual",
        included: PRO_FEATURES,
      },
      {
        id: "wrangler",
        name: "Wrangler",
        priceCents: WRANGLER_LIFETIME_PRICE_CENTS,
        billing: "once",
        included: [...PRO_FEATURES, ...WRANGLER_EXTRA_FEATURES],
      },
    ],
    processorNote:
      "Card payments use the seller's own Stripe or Square account. Those processor fees are separate from Self-sown plan prices.",
    sources: [
      {
        href: "https://self-sown.com/pricing",
        label: "Self-sown pricing",
        checked: SELF_SOWN_CHECKED,
      },
    ],
    calculatorUrl: calculatorUrl(),
  };
}

export function formatUsd(cents: number | null, incomplete = false): string {
  if (cents === null) return "Unknown";
  const value = cents / 100;
  const formatted = value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return incomplete ? `${formatted}+` : formatted;
}

export type StallComparison = {
  store: PlanEstimate;
  free: PlanEstimate;
  annualDeltaCents: number | null;
  incomplete: boolean;
};

function centsDelta(
  storeCents: number | null,
  freeCents: number | null
): number | null {
  if (storeCents === null || freeCents === null) return null;
  return storeCents - freeCents;
}

/** Difference of already-modeled annual totals. Does not recompute fees. */
export function compareStoreToFreeStall(
  result: EstimateResult,
  storeId: string
): StallComparison | null {
  const store = result.competitors.find((row) => row.id === storeId);
  const free = result.selfSown.find((row) => row.id === "free");
  if (!store || !free) return null;
  return {
    store,
    free,
    annualDeltaCents: centsDelta(
      store.annual.sellerTotalCents,
      free.annual.sellerTotalCents
    ),
    incomplete: store.annual.incomplete,
  };
}

export function formatWholeUsd(cents: number, roundDown = false): string {
  const dollars = roundDown ? Math.floor(cents / 100) : Math.round(cents / 100);
  return dollars.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

export const PRICES_CHECKED_LABEL = formatPageDate(PRICES_CHECKED);

// Search copy for the calculator. Keep title, description, H1 and the
// canonical URL static; result headlines are H2s below the H1.
export const FARM_FEE_CALCULATOR_COPY = {
  title: "Farm Fee Calculator: Barn2Door & Local Line | Self-sown",
  description:
    "Compare farm ecommerce costs for Barn2Door, Local Line and GrazeCart. Enter your monthly sales and orders to see a year of fees, with sources.",
  h1: "Farm Fee Calculator: What Do Farm Stores Cost Each Year?",
  intro:
    "Enter your monthly sales, number of orders and average order value, then choose the store you use now. The calculator compares a year of store fees with a free Self-sown stall and shows card processing separately. Prices checked {date}.",
  pickerLabel: "What do you use now? (optional)",
  pickerEmpty: "Choose a store, or compare all",
  pickerSelfSown: "Self-sown",
  nothingYet: "Nothing yet",
  other: "Other",
  example: "Example based on {sales} in monthly sales and {orders} orders.",
  headlineDefault:
    "See what farm stores cost in a year at {sales} in monthly sales",
  supportDefault:
    "A free Self-sown stall has no platform fee. With estimated card processing, it costs about {freeAnnual} a year. Choose your current store to compare.",
  headlineMore:
    "{store} costs you about {amount} more a year than a free Self-sown stall",
  headlineLess:
    "{store} costs you about {amount} less a year than a free Self-sown stall for these sales.",
  headlineSame:
    "{store} and a free Self-sown stall cost about the same for these sales.",
  headlineAtLeast:
    "{store} costs you at least {amount} more a year than a free Self-sown stall",
  headlineIncompleteSameOrMore:
    "{store} costs you about the same or more than a free Self-sown stall; some {store} fees are unverified.",
  headlineInsufficient:
    "We don't have enough data to compare {store} with a free Self-sown stall",
  headlineSelfSown:
    "A free Self-sown stall costs you about {freeAnnual} a year in card processing",
  supportSelected:
    "{store} {plan}: about {storeAnnual} a year. Self-sown Free: about {freeAnnual} a year. Includes estimated card processing. Prices checked {date}.",
  supportSetup: "For a new store, {store} first-year setup costs add {setup}.",
  supportIncompleteHigher:
    "Some {store} fees are unverified, so its actual cost may be higher.",
  supportInsufficient:
    "{store}'s known seller costs are {storeAnnual} a year, plus fees we haven't verified. A free Self-sown stall costs about {freeAnnual} a year with estimated card processing.",
  hotplateBuyerFee:
    "Hotplate also charges your customers a fee, which is not included in this seller cost.",
  cta: "Open a free stall",
  ctaAlternate: "Create my free farm stall",
  helper:
    "$0 a month and no platform fee from Self-sown. Card processing is separate.",
  pricesChecked: "Prices checked {date}.",
} as const;

export function fillCalculatorCopy(
  template: string,
  values: Record<string, string>
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

export type CalculatorHeadline = {
  headline: string;
  amount: string | null;
  support: string;
  extra: string | null;
  highlightId: string | null;
};

function selectedSupport(
  store: PlanEstimate,
  free: PlanEstimate,
  incompleteHigher: boolean
): { support: string; extra: string | null } {
  if (store.annual.incomplete && !incompleteHigher) {
    return {
      support: fillCalculatorCopy(
        FARM_FEE_CALCULATOR_COPY.supportInsufficient,
        {
          store: store.name,
          storeAnnual: formatUsd(
            store.annual.sellerTotalCents,
            store.annual.incomplete
          ),
          freeAnnual: formatWholeUsd(free.annual.sellerTotalCents ?? 0),
        }
      ),
      extra: null,
    };
  }
  if (incompleteHigher) {
    return {
      support: fillCalculatorCopy(
        FARM_FEE_CALCULATOR_COPY.supportIncompleteHigher,
        { store: store.name }
      ),
      extra:
        store.id === "hotplate"
          ? FARM_FEE_CALCULATOR_COPY.hotplateBuyerFee
          : null,
    };
  }
  let support = fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.supportSelected, {
    store: store.name,
    plan: store.modeledPlan,
    storeAnnual: formatWholeUsd(store.annual.sellerTotalCents ?? 0),
    freeAnnual: formatWholeUsd(free.annual.sellerTotalCents ?? 0),
    date: PRICES_CHECKED_LABEL,
  });
  const setup = store.firstYear.setupCents;
  if (setup !== null && setup > 0) {
    support = `${support} ${fillCalculatorCopy(
      FARM_FEE_CALCULATOR_COPY.supportSetup,
      {
        store: store.name,
        setup: formatUsd(setup),
      }
    )}`;
  }
  return {
    support,
    extra:
      store.id === "hotplate"
        ? FARM_FEE_CALCULATOR_COPY.hotplateBuyerFee
        : null,
  };
}

export function calculatorHeadline(
  result: EstimateResult,
  currentPlatform: string | null
): CalculatorHeadline {
  const free = result.selfSown.find((row) => row.id === "free")!;
  const sales = formatUsd(Math.round(result.inputs.monthlySales * 100));
  const freeAnnual = formatWholeUsd(free.annual.sellerTotalCents ?? 0);

  if (currentPlatform === "self-sown") {
    return {
      headline: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.headlineSelfSown, {
        freeAnnual,
      }),
      amount: freeAnnual,
      support: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.supportDefault, {
        freeAnnual,
      }),
      extra: null,
      highlightId: "free",
    };
  }

  if (!currentPlatform || !isCalculatorCompetitorId(currentPlatform)) {
    return {
      headline: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.headlineDefault, {
        sales,
      }),
      amount: freeAnnual,
      support: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.supportDefault, {
        freeAnnual,
      }),
      extra: null,
      highlightId: "free",
    };
  }

  const comparison = compareStoreToFreeStall(result, currentPlatform)!;
  const { store } = comparison;
  const delta = comparison.annualDeltaCents;
  const incomplete = comparison.incomplete;

  if (delta === null) {
    const lines = selectedSupport(store, free, false);
    return {
      headline: fillCalculatorCopy(
        FARM_FEE_CALCULATOR_COPY.headlineInsufficient,
        {
          store: store.name,
        }
      ),
      amount: null,
      ...lines,
      highlightId: store.id,
    };
  }

  if (incomplete) {
    if (delta <= 0) {
      const lines = selectedSupport(store, free, false);
      return {
        headline: fillCalculatorCopy(
          FARM_FEE_CALCULATOR_COPY.headlineInsufficient,
          { store: store.name }
        ),
        amount: null,
        ...lines,
        highlightId: store.id,
      };
    }
    const floored = Math.floor(delta / 100);
    if (floored === 0) {
      const lines = selectedSupport(store, free, true);
      return {
        headline: fillCalculatorCopy(
          FARM_FEE_CALCULATOR_COPY.headlineIncompleteSameOrMore,
          { store: store.name }
        ),
        amount: null,
        ...lines,
        highlightId: store.id,
      };
    }
    const amount = formatWholeUsd(delta, true);
    const lines = selectedSupport(store, free, true);
    return {
      headline: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.headlineAtLeast, {
        store: store.name,
        amount,
      }),
      amount,
      ...lines,
      highlightId: store.id,
    };
  }

  const rounded = Math.round(delta / 100);
  if (rounded === 0) {
    const lines = selectedSupport(store, free, false);
    return {
      headline: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.headlineSame, {
        store: store.name,
      }),
      amount: null,
      ...lines,
      highlightId: store.id,
    };
  }
  if (rounded < 0) {
    const amount = formatWholeUsd(Math.abs(delta));
    const lines = selectedSupport(store, free, false);
    return {
      headline: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.headlineLess, {
        store: store.name,
        amount,
      }),
      amount,
      ...lines,
      highlightId: store.id,
    };
  }
  const amount = formatWholeUsd(delta);
  const lines = selectedSupport(store, free, false);
  return {
    headline: fillCalculatorCopy(FARM_FEE_CALCULATOR_COPY.headlineMore, {
      store: store.name,
      amount,
    }),
    amount,
    ...lines,
    highlightId: store.id,
  };
}

export const CALCULATOR_FAQ = [
  {
    q: "What does a Self-sown stall cost each month?",
    a: "Self-sown Free is $0 per month and Self-sown takes no platform fee. Card payments still pay the processor. Herd is optional at $21 per month or $168 per year. Wrangler is $2,100 once.",
  },
  {
    q: "Are card fees included in the Self-sown total?",
    a: "Card fees are listed separately. This calculator uses Stripe’s standard US online rate of 2.9% + $0.30 per order unless a platform’s sourced rate is different. Cash has no card fee. Check your own Stripe or Square rate.",
  },
  {
    q: "Why do some competitor totals end with a plus?",
    a: "A plus means the figure is a known subtotal. GrazeCart processing, Locally Grown card terms, and a possible Etsy setup fee were not verified, so those costs are still missing.",
  },
  {
    q: "Which platforms are left out?",
    a: "Castiron, BeefMaps and Facebook Marketplace are omitted because we do not have a complete, dated fee model for them. We leave a platform out rather than guess.",
  },
  {
    q: "When were these prices checked?",
    a: `Self-sown plan prices and the modeled competitor figures were checked ${PRICES_CHECKED_LABEL}. Published Barn2Door, Shopify and Homegrown ranges were checked ${formatPageDate(RANGE_CHECKED)}.`,
  },
];
