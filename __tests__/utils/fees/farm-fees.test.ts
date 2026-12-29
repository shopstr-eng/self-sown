/** @jest-environment node */
import {
  COMPETITOR_PLANS,
  estimateFees,
  getPricing,
  parseFeeInputs,
} from "@/utils/fees/farm-fees";
import { farmCost, volumes } from "@/utils/seo/farm-costs";
import {
  PRO_ANNUAL_PRICE_CENTS,
  PRO_MONTHLY_PRICE_CENTS,
  WRANGLER_LIFETIME_PRICE_CENTS,
} from "@/utils/pro/constants";

const farmCostKey = {
  barn2door: "barn",
  "local-line": "local",
  grazecart: "graze",
  shopify: "shopify",
  homegrown: "home",
  grownby: "grown",
  "locally-grown": "nearby",
  square: "square",
  hotplate: "hot",
  "big-cartel": "cartel",
  etsy: "etsy",
} as const;

it("reads Self-sown plan prices from the billing constants", () => {
  const pricing = getPricing();
  expect(pricing.platformFee.percent).toBe(0);
  expect(pricing.lastUpdated).toBe("2026-12-21");
  expect(pricing.plans.find((plan) => plan.id === "free")?.priceCents).toBe(0);
  expect(
    pricing.plans.find((plan) => plan.id === "herd-monthly")?.priceCents
  ).toBe(PRO_MONTHLY_PRICE_CENTS);
  expect(
    pricing.plans.find((plan) => plan.id === "herd-annual")?.priceCents
  ).toBe(PRO_ANNUAL_PRICE_CENTS);
  expect(pricing.plans.find((plan) => plan.id === "wrangler")?.priceCents).toBe(
    WRANGLER_LIFETIME_PRICE_CENTS
  );
});

it("matches the sourced annual $50-basket research totals", () => {
  for (const sales of volumes) {
    const result = estimateFees({
      monthlySales: sales / 12,
      orderCount: sales / 50 / 12,
      averageOrderValue: 50,
    });
    const free = result.selfSown.find((row) => row.id === "free")!;
    expect(free.annual.sellerTotalCents).toBe(farmCost("free", sales).renewal);
    expect(free.annual.platformCents).toBe(0);

    for (const plan of COMPETITOR_PLANS) {
      const row = result.competitors.find((item) => item.id === plan.id)!;
      const expected = farmCost(farmCostKey[plan.id], sales);
      expect(row.annual.sellerTotalCents).toBe(expected.renewal);
      expect(row.firstYear.sellerTotalCents).toBe(expected.first);
      expect(row.annual.incomplete).toBe(
        expected.processing === null || expected.setup === null
      );
      expect(row.sources.length).toBeGreaterThan(0);
      expect(row.checked).toBe("2026-12-21");
    }
  }
});

it("keeps processor fees separate from platform fees", () => {
  const result = estimateFees({
    monthlySales: 2000,
    orderCount: 40,
    averageOrderValue: 50,
  });
  const free = result.selfSown.find((row) => row.id === "free")!;
  expect(free.monthly.platformCents).toBe(0);
  expect(free.monthly.processorCents).toBe(40 * 175);
  expect(free.monthly.sellerTotalCents).toBe(40 * 175);
});

it("returns published ranges for Barn2Door, Shopify and Homegrown", () => {
  const result = estimateFees({
    monthlySales: 2000,
    orderCount: 40,
    averageOrderValue: 50,
  });
  expect(
    result.competitors.find((row) => row.id === "barn2door")
      ?.monthlyPlatformRange
  ).toEqual({ minCents: 9900, maxCents: 29900 });
  expect(
    result.competitors.find((row) => row.id === "shopify")?.monthlyPlatformRange
  ).toEqual({ minCents: 2900, maxCents: 3900 });
  expect(
    result.competitors.find((row) => row.id === "homegrown")
      ?.monthlyPlatformRange
  ).toEqual({ minCents: 1000, maxCents: 1250 });
});

it("rejects inconsistent sales inputs", () => {
  expect(() =>
    parseFeeInputs({
      monthlySales: 2000,
      orderCount: 10,
      averageOrderValue: 50,
    })
  ).toThrow(/Monthly sales should equal/);
});
