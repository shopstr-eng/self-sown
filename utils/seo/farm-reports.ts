import {
  FREE_FEATURES,
  PRO_FEATURES,
  WRANGLER_EXTRA_FEATURES,
} from "@/components/pro/plan-features";
import {
  PRO_MONTHLY_PRICE_CENTS,
  PRO_ANNUAL_PRICE_CENTS,
  WRANGLER_LIFETIME_PRICE_USD,
  PRO_NEW_USER_TRIAL_DAYS,
} from "@/utils/pro/constants";
import { pageInfo, research } from "./farm-guides";
import {
  annualTable,
  assumptions,
  barnNote,
  breakdown,
  examples,
  localNote,
  platforms,
  researchPath,
  sources,
  terms,
  volumes,
} from "./farm-costs";
import type { SeoPageContent } from "./model";
const trial = {
  href: "/onboarding/new-account?plan=pro&flow=seller",
  label: "Compare Herd and Wrangler during setup",
};
const monthly = PRO_MONTHLY_PRICE_CENTS / 100,
  annual = PRO_ANNUAL_PRICE_CENTS / 100,
  lifetime = WRANGLER_LIFETIME_PRICE_USD.toLocaleString("en-US");
export const pricing: SeoPageContent = {
  kind: "pricing",
  ...pageInfo("/pricing", "Self-sown pricing for sellers"),
  intro: [
    `Start with unlimited listings for $0. Choose Herd for your own domain, discount codes and email tools, or Wrangler if you want the option to run your own store server. New sellers can try Herd for ${PRO_NEW_USER_TRIAL_DAYS} days without payment. These are US web prices.`,
  ],
  table: {
    columns: ["Web plan", "First year", "Renewal"],
    rows: [
      ["Free", "$0", "$0"],
      [`Herd · $${monthly}/month`, `$${monthly * 12}`, `$${monthly * 12}/year`],
      ["Herd · annual", `$${annual}`, `$${annual}/year`],
      ["Wrangler · lifetime", `$${lifetime} once`, "$0"],
    ],
  },
  sections: [
    {
      heading: "Features and limits",
      paragraphs: [
        `Annual Herd saves $${monthly * 12 - annual} compared with 12 monthly payments. The table above assumes a full paid year after any trial. No plan requires a platform commission or setup fee.`,
      ],
      table: {
        columns: ["Included", "Free", "Herd", "Wrangler"],
        rows: [
          ["Product listings", "Unlimited", "Unlimited", "Unlimited"],
          ["Custom stall design, payments and pickup", "Yes", "Yes", "Yes"],
          ["Custom product pages and community page", "Yes", "Yes", "Yes"],
          ["Custom domain", "No", "Yes", "Yes"],
          ["Discount codes and affiliates", "No", "Yes", "Yes"],
          ["Email automation and analytics", "No", "Yes", "Yes"],
          ["Shippo shipping labels", "Yes", "Yes", "Yes"],
          ["Sprout AI helper and agent tools", "No", "Yes", "Yes"],
          ["Private self-hosting", "No", "No", "One store"],
        ],
      },
    },
    { heading: "Free", bullets: FREE_FEATURES },
    { heading: "Herd", bullets: PRO_FEATURES },
    {
      heading: "Wrangler",
      paragraphs: [
        "Includes Herd for life. A self-hosted copy serves one seller without the shared marketplace. You provide hosting, maintenance, backups and your payment account.",
      ],
      bullets: WRANGLER_EXTRA_FEATURES,
    },
    {
      heading: "What an order costs",
      paragraphs: [
        "On a $50 pickup sale, cash has no card charge. At Stripe’s standard US rate of 2.9% + $0.30, a card costs $1.75. The seller keeps $48.25 before expenses with donations set to zero. An optional 1% donation would cost another $0.50. Check your own Stripe or Square rate. Domain registration, postage, hosting and applicable taxes are separate.",
      ],
    },
    examples("barn", "local", "home"),
  ],
  faq: [
    {
      q: "Can customers order without a paid plan?",
      a: "Yes. Free includes a custom stall, unlimited listings, order management and direct payments. A custom domain requires Herd or Wrangler.",
    },
    {
      q: "Does a lifetime purchase cover hosting bills?",
      a: "No. Wrangler covers lifetime membership and the option to self-host. External services still bill you.",
    },
  ],
  related: [
    trial,
    research,
    { href: "/vs/barn2door", label: "Compare Barn2Door" },
    { href: "/alternatives/barn2door", label: "Barn2Door alternatives" },
    { href: "/vs/local-line", label: "Compare Local Line" },
    { href: "/tools/farm-fee-calculator", label: "Farm fee calculator" },
    ...sources("barn", "local", "home"),
  ],
};
export const teardown: SeoPageContent = {
  kind: "research",
  ...pageInfo(researchPath, "2026 farm ecommerce costs: 12 platforms"),
  intro: [
    "At $25,000 of sales, card processing alone can cost $875. At $100,000, a 2% seller commission adds $2,000. Compare the same basket before choosing a subscription.",
    assumptions,
  ],
  table: annualTable(platforms),
  sections: [
    {
      heading: "How to reproduce the totals",
      paragraphs: [
        "Divide pretax sales by $50 for the number of orders. Multiply the monthly equivalent by 12. Round card fees per order to cents and multiply by orders. Use 2.9% + $0.30 ($1.75) unless noted. Add plan, card and other seller fees for renewal. Add setup and applicable setup surcharge for year one. Buyer fees are additional, not seller deductions.",
        "Assume one eligible US seller with a small catalog, basic pickup needs and the stated plan at each volume. These are fixed-plan comparisons, not eligibility guarantees or cheapest-tier recommendations. Exclude trial credits, optional apps, donations, tax, delivery, tips, refunds, ads, domain costs, labor and custom rates. Confirm your limits and rates before signing.",
        "¹ Other seller fees recur. For Barn2Door only, add $11.97 service charge on setup in year one as well.",
        barnNote,
        localNote,
      ],
    },
    { heading: "Rates and plan assumptions", bullets: terms },
    ...volumes.map((s) => ({
      heading: `$${s.toLocaleString("en-US")} in sales · ${(s / 50).toLocaleString("en-US")} orders`,
      table: breakdown(s),
    })),
    {
      heading: "Who pays the difference?",
      paragraphs: [
        "At $100,000, the $3,000 Locally Grown marketplace fee sits on the buyer side in this model. If a farm absorbs it, move that amount to the seller column. Do not count it twice. Ask about card processing before comparing its subtotal with another store.",
        "At the same volume, GrownBy’s 2% co-op fee costs the farm $2,000 if it absorbs the fee. Compare that amount with the value of packing lists and pickup reminders to your team.",
      ],
    },
  ],
  faq: [
    {
      q: "Why are some figures marked with a plus?",
      a: "We did not verify GrazeCart’s variable costs or whether Etsy will quote a setup fee. Locally Grown’s separate card terms also need confirmation. These are subtotals, not complete quotes.",
    },
    {
      q: "Are these results from individual farms?",
      a: "No. These are modeled examples from public prices. Actual payments and contract terms vary.",
    },
  ],
  related: [
    ...sources(...platforms),
    {
      href: "/best/free-farm-ecommerce-platform",
      label: "Compare free farm stores",
    },
    { href: "/alternatives/barn2door", label: "Barn2Door alternatives" },
  ],
};
