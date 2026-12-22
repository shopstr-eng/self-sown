import type { SeoSection, SeoTable } from "./model";

export const researchPath = "/research/farm-ecommerce-cost-teardown-2026";
export const volumes = [25000, 100000, 250000] as const;
export const byline =
  "By the Self-sown team, Self-sown LLC. We sell optional upgrades. Cost sources checked December 21, 2026.";
export const stripe = {
  href: "https://stripe.com/pricing",
  label: "Stripe: US domestic card fees",
};
const vendors = {
  free: [
    "Self-sown Free",
    "/pricing",
    0,
    "Stripe standard; optional donation set to 0%.",
  ],
  barn: [
    "Barn2Door Entrepreneur",
    "https://www.barn2door.com/pricing",
    99,
    "Annual billing. $399 setup. See merchant fee assumptions below.",
  ],
  local: [
    "Local Line Core",
    "https://www.localline.co/suppliers/pricing",
    87,
    "Annual billing. Two price lists. Regular $1,044/year, excluding the December promotion.",
  ],
  home: [
    "Homegrown",
    "https://support.findhomegrown.com/en/articles/10684249-how-much-does-homegrown-cost",
    10,
    "Annual billing; month-to-month is $12.50.",
  ],
  grown: [
    "GrownBy Free",
    "https://coop.grownby.com/fees",
    0,
    "Farm covers 2% co-op fee and Stripe processing.",
  ],
  nearby: [
    "Locally Grown",
    "https://www.locallygrown.app/farm-marketing",
    0,
    "Buyer covers 3%. Separate card terms unverified; seller totals are incomplete.",
  ],
  square: [
    "Square Free",
    "https://squareup.com/us/en/pricing",
    0,
    "US online rate 3.3% + $0.30.",
  ],
  shopify: [
    "Shopify Basic",
    "https://www.shopify.com/pricing",
    29,
    "Annual billing, standard Shopify Payments cards at the starting rate. Monthly plan is $39.",
  ],
  hot: [
    "Hotplate",
    "https://www.hotplate.com/pricing",
    0,
    "Buyer adds 5% + $0.55. Card fee applies to the full $53.05 checkout.",
  ],
  graze: [
    "GrazeCart Starter",
    "https://www.grazecart.com/pricing",
    89,
    "Annual, up to three delivery zones. Setup, processing and other variable fees unverified.",
  ],
  cartel: [
    "Big Cartel Platinum",
    "https://www.bigcartel.com/pricing",
    15,
    "Month-to-month with Stripe for a small physical catalog.",
  ],
  etsy: [
    "Etsy Standard",
    "https://www.etsy.com/legal/fees/",
    0,
    "Eligible handmade item. One $0.20 listing per order, 6.5% transaction fee and 3% + $0.25 processing. Possible setup fee unknown. No ad-attributed sales.",
  ],
} as const;
export type Vendor = keyof typeof vendors;
export const platforms = Object.keys(vendors) as Vendor[];
const money = (cents: number) =>
  "$" +
  (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: cents % 100 ? 2 : 0,
  });
// Integer cents. Compare equal $50 baskets, rounding the processor charge per order.
export function farmCost(key: Vendor, sales: (typeof volumes)[number]) {
  const orders = sales / 50,
    gross = sales * 100;
  const setup =
    key === "barn" ? 39900 : key === "etsy" || key === "graze" ? null : 0;
  const subscription = vendors[key][2] * 1200;
  const buyer =
    key === "hot" ? 305 * orders : key === "nearby" ? 150 * orders : 0;
  const processing =
    key === "graze" || key === "nearby"
      ? null
      : orders *
        Math.round(
          ((5000 + buyer / orders) *
            (key === "square" ? 33 : key === "etsy" ? 30 : 29)) /
            1000 +
            (key === "etsy" ? 25 : 30)
        );
  const donation = 0;
  const transferRate = sales >= 250000 ? 1 : sales >= 100000 ? 2 : 3;
  const seller =
    key === "barn"
      ? 6000 + (subscription * 3) / 100 + (gross * transferRate) / 100
      : key === "grown"
        ? (gross * 2) / 100
        : key === "etsy"
          ? orders * 345
          : 0;
  const renewal = subscription + seller + (processing ?? 0) + donation;
  const first = renewal + (setup ?? 0) + (key === "barn" ? 1197 : 0);
  return {
    orders,
    subscription,
    setup,
    processing,
    buyer,
    seller,
    donation,
    first,
    renewal,
  };
}
export const assumptions =
  "US dollars, $50 per pickup order, 100% domestic online cards. Figures are seller costs for year one and one renewal year at the same volume. Buyer fees stay separate. A + means a known subtotal with unverified costs still to add.";
export const barnNote =
  "Barn2Door: $99 × 12 plus $399 setup gives $1,587 before fees. We apply the 3% service charge to the subscription and setup, plus $5/month for Connect. We model gross transfers equal to sales at a constant 365-day tier: 3% below $100,000, 2% from $100,000 and 1% from $250,000. Confirm the transfer base and timing: a new farm starting at 3% may pay more before qualifying.";
export const localNote =
  "Local Line Core is $87/mo billed annually ($1,044/yr). The December 1–31, 2026 promotion lists $76/mo ($916 for the year). We use the regular annual price, not the promotion.";
export function sources(...keys: Vendor[]) {
  return [
    ...keys.map((key) => ({
      href: vendors[key][1],
      label: vendors[key][0] + " pricing",
    })),
    stripe,
    ...(keys.includes("barn")
      ? [
          {
            href: "https://www.barn2door.com/terms",
            label: "Barn2Door terms: service and merchant fees",
          },
        ]
      : []),
    ...(keys.includes("etsy")
      ? [
          {
            href: "https://www.etsy.com/legal/etsy-payments/",
            label: "Etsy Payments: US rates",
          },
          {
            href: "https://www.bigcartel.com/resources/help/article/stripe",
            label: "Big Cartel: Stripe processing",
          },
        ]
      : []),
  ];
}
export function annualTable(keys: Vendor[]): SeoTable {
  return {
    columns: [
      "First / renewal",
      ...volumes.map((s) => money(s * 100) + " sales"),
    ],
    rows: keys.map((k) => [
      vendors[k][0],
      ...volumes.map((s) => {
        const c = farmCost(k, s);
        return `${money(c.first)}${c.setup === null || c.processing === null ? "+" : ""} / ${money(c.renewal)}${c.processing === null ? "+" : ""}`;
      }),
    ]),
  };
}
export function breakdown(sales: (typeof volumes)[number]): SeoTable {
  const fmt = (cost: number | null) =>
    cost === null ? "Unknown" : money(cost);
  return {
    columns: [
      "Store",
      "Setup",
      "Annual plan",
      "Other seller fees¹",
      "Card fees",
      "Buyer fees",
    ],
    rows: platforms.map((k) => {
      const c = farmCost(k, sales);
      return [
        vendors[k][0],
        fmt(c.setup),
        fmt(c.subscription),
        fmt(c.seller),
        fmt(c.processing),
        fmt(c.buyer),
      ];
    }),
  };
}
export function examples(...keys: Vendor[]): SeoSection {
  return {
    heading: "Annual costs at three sales volumes",
    paragraphs: [
      assumptions,
      "We use 2.9% + $0.30 per card order unless noted. No tax, delivery, promotions or optional donations. Self-sown uses Stripe standard pricing.",
      ...(keys.includes("barn") ? [barnNote] : []),
      ...(keys.includes("local") ? [localNote] : []),
    ],
    table: annualTable(["free", ...keys]),
  };
}
export const terms = platforms.map(
  (k) =>
    `${vendors[k][0]}: ${money(vendors[k][2] * 100)}/month. ${vendors[k][3]}`
);
