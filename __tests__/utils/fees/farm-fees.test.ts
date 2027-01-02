/** @jest-environment node */
import {
  COMPETITOR_PLANS,
  FARM_FEE_CALCULATOR_COPY,
  PRICES_CHECKED,
  calculatorHeadline,
  compareStoreToFreeStall,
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
  expect(pricing.lastUpdated).toBe(PRICES_CHECKED);
  expect(PRICES_CHECKED).toBe("2027-01-01");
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
      expect(row.checked).toBe(PRICES_CHECKED);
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

it("compares a store to Self-sown Free from the modeled annual totals", () => {
  const result = estimateFees({
    monthlySales: 2000,
    orderCount: 40,
    averageOrderValue: 50,
  });
  const free = result.selfSown.find((row) => row.id === "free")!;
  const barn = result.competitors.find((row) => row.id === "barn2door")!;
  const comparison = compareStoreToFreeStall(result, "barn2door")!;
  expect(comparison.annualDeltaCents).toBe(
    barn.annual.sellerTotalCents! - free.annual.sellerTotalCents!
  );
  expect(comparison.annualDeltaCents).toBeGreaterThan(0);
  expect(comparison.incomplete).toBe(false);
  expect(barn.firstYear.setupCents).toBeGreaterThan(
    barn.annual.setupCents ?? 0
  );

  const graze = compareStoreToFreeStall(result, "grazecart")!;
  expect(graze.incomplete).toBe(true);
  expect(graze.store.annual.incomplete).toBe(true);
});

it("builds search headlines from annual totals and incomplete flags", () => {
  const result = estimateFees({
    monthlySales: 2000,
    orderCount: 40,
    averageOrderValue: 50,
  });
  const barn = calculatorHeadline(result, "barn2door");
  expect(barn.headline).toMatch(
    /^Barn2Door costs you about \$[\d,]+ more a year than a free Self-sown stall$/
  );
  expect(barn.support).toMatch(/first-year setup costs add/);

  const graze = calculatorHeadline(result, "grazecart");
  expect(graze.headline).toMatch(
    /^GrazeCart costs you at least \$[\d,]+ more a year than a free Self-sown stall$/
  );
  expect(graze.support).toBe(
    "Some GrazeCart fees are unverified, so its actual cost may be higher."
  );

  const nearby = calculatorHeadline(result, "locally-grown");
  expect(nearby.headline).toBe(
    "We don't have enough data to compare Locally Grown with a free Self-sown stall"
  );

  const hotplate = calculatorHeadline(result, "hotplate");
  expect(hotplate.extra).toBe(FARM_FEE_CALCULATOR_COPY.hotplateBuyerFee);

  expect(calculatorHeadline(result, "self-sown").headline).toMatch(
    /^A free Self-sown stall costs you about \$[\d,]+ a year in card processing$/
  );
  expect(FARM_FEE_CALCULATOR_COPY.cta).toBe("Open a free stall");
  expect(FARM_FEE_CALCULATOR_COPY.title).toHaveLength(55);
  expect(FARM_FEE_CALCULATOR_COPY.description).toHaveLength(142);
});
