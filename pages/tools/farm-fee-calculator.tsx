import Head from "next/head";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import InfoPageFooter from "@/components/info-page-footer";
import { joinClassNames } from "@/utils/class-names";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { SITE_URL } from "@/utils/site-url";
import {
  PRIMARYBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import {
  CALCULATOR_FAQ,
  CALCULATOR_PATH,
  COMPETITOR_PLANS,
  OMITTED_PLATFORMS,
  estimateFees,
  formatUsd,
  parseFeeInputs,
  type PlanEstimate,
} from "@/utils/fees/farm-fees";

const TITLE = "Farm Fee Calculator: Self-sown vs Other Farm Stores";
const DESCRIPTION =
  "See what a small farm would pay on Self-sown Free, Herd and Wrangler next to Barn2Door, Local Line, GrazeCart, Shopify and other stores with sourced fees.";
const CTA_HREF = "/onboarding/new-account?flow=seller&utm_campaign=IDEA-002";

const DEFAULTS = {
  monthlySales: "2000",
  orderCount: "40",
  averageOrderValue: "50",
  currentPlatform: "",
};

function money(
  slice: PlanEstimate["monthly"],
  field: keyof PlanEstimate["monthly"]
) {
  const value = slice[field];
  if (typeof value !== "number" && value !== null) return "";
  const incomplete =
    field === "sellerTotalCents" ? slice.incomplete : value === null;
  return formatUsd(value as number | null, incomplete && value !== null);
}

export default function FarmFeeCalculatorPage() {
  const router = useRouter();
  const [monthlySales, setMonthlySales] = useState(DEFAULTS.monthlySales);
  const [orderCount, setOrderCount] = useState(DEFAULTS.orderCount);
  const [averageOrderValue, setAverageOrderValue] = useState(
    DEFAULTS.averageOrderValue
  );
  const [currentPlatform, setCurrentPlatform] = useState(
    DEFAULTS.currentPlatform
  );

  useEffect(() => {
    if (!router.isReady) return;
    const read = (key: string) => {
      const value = router.query[key];
      return typeof value === "string" ? value : "";
    };
    const sales = read("monthlySales");
    const orders = read("orderCount");
    const aov = read("averageOrderValue");
    const platform = read("currentPlatform");
    if (sales) setMonthlySales(sales);
    if (orders) setOrderCount(orders);
    if (aov) setAverageOrderValue(aov);
    if (platform) setCurrentPlatform(platform);
  }, [router.isReady, router.query]);

  const parsed = useMemo(() => {
    try {
      return {
        ok: true as const,
        result: estimateFees({
          ...parseFeeInputs({
            monthlySales,
            orderCount,
            averageOrderValue,
          }),
          currentPlatform: currentPlatform || null,
        }),
      };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : "Check the inputs",
      };
    }
  }, [monthlySales, orderCount, averageOrderValue, currentPlatform]);

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: CALCULATOR_FAQ.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  return (
    <>
      <Head>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={`${SITE_URL}${CALCULATOR_PATH}`} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
        />
      </Head>
      <div className="min-h-screen bg-white font-sans text-black">
        <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
          <button
            onClick={() => router.back()}
            className={`${WHITEBUTTONCLASSNAMES} mb-8 flex items-center gap-2`}
          >
            <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
            Back
          </button>

          <p className="text-primary-green text-sm font-bold">
            Free stall, no platform fee
          </p>
          <h1 className="mt-2 text-4xl font-black md:text-5xl">
            What would this farm pay in store fees?
          </h1>
          <p className="mt-4 max-w-3xl text-lg leading-relaxed text-zinc-800">
            Self-sown Free is a $0 stall with no platform fee. Enter monthly
            sales, order count and average order value to see that cost next to
            Barn2Door, Local Line, GrazeCart, Shopify and the other stores whose
            public prices we have already checked. Card processing is listed
            apart from platform fees. Prices checked December 21, 2026.
          </p>

          <form
            className="shadow-neo mt-8 grid gap-4 rounded-lg border-2 border-black bg-white p-6 md:grid-cols-2"
            onSubmit={(event) => event.preventDefault()}
          >
            <label className="block">
              <span className="font-bold">Monthly sales ($)</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={monthlySales}
                onChange={(event) => setMonthlySales(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="font-bold">Orders per month</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={orderCount}
                onChange={(event) => setOrderCount(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="font-bold">Average order value ($)</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={averageOrderValue}
                onChange={(event) => setAverageOrderValue(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="font-bold">Platform you use now (optional)</span>
              <select
                className="mt-2 w-full rounded-md border-2 border-black bg-white px-3 py-2"
                value={currentPlatform}
                onChange={(event) => setCurrentPlatform(event.target.value)}
              >
                <option value="">Compare all sourced platforms</option>
                <option value="self-sown">Self-sown</option>
                {COMPETITOR_PLANS.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>
          </form>

          {!parsed.ok ? (
            <p className="mt-6 font-bold text-red-800" role="alert">
              {parsed.message}
            </p>
          ) : (
            <Results result={parsed.result} currentPlatform={currentPlatform} />
          )}

          <section className="mt-12">
            <h2 className="text-2xl font-black">Questions</h2>
            <div className="mt-4 space-y-6">
              {CALCULATOR_FAQ.map((item) => (
                <div key={item.q}>
                  <h3 className="text-lg font-bold">{item.q}</h3>
                  <p className="mt-2 leading-relaxed text-zinc-700">{item.a}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-12">
            <h2 className="text-2xl font-black">
              Sources and omitted platforms
            </h2>
            <p className="mt-3 leading-relaxed text-zinc-700">
              Competitor figures come from public pricing pages already recorded
              in this site’s comparison research. A platform with no sourced
              figure is left out.
            </p>
            <ul className="mt-4 list-disc space-y-2 pl-6">
              {COMPETITOR_PLANS.map((plan) => (
                <li key={plan.id}>
                  {plan.name}:{" "}
                  {plan.sources.map((item, index) => (
                    <span key={item.href}>
                      {index > 0 ? "; " : ""}
                      <a
                        href={item.href}
                        className="text-primary-green font-bold underline"
                        rel="noreferrer"
                        target="_blank"
                      >
                        {item.label}
                      </a>{" "}
                      (checked {item.checked})
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <ul className="mt-4 list-disc space-y-2 pl-6 text-zinc-700">
              {OMITTED_PLATFORMS.map((item) => (
                <li key={item.name}>
                  {item.name}: {item.reason.replace(" in the repo", "")}
                </li>
              ))}
            </ul>
          </section>

          <section className="shadow-neo bg-primary-yellow mt-12 rounded-lg border-2 border-black p-8">
            <h2 className="text-2xl font-black">Open a free stall</h2>
            <p className="mt-3 max-w-2xl text-lg">
              List products, take pickup orders and get paid directly. Stay on
              Free unless a custom domain or email tools earn their keep.
            </p>
            <Link
              href={CTA_HREF}
              className={`${PRIMARYBUTTONCLASSNAMES} mt-6 inline-block`}
            >
              Start selling free
            </Link>
          </section>
        </div>
        <InfoPageFooter />
      </div>
    </>
  );
}

function Results({
  result,
  currentPlatform,
}: {
  result: ReturnType<typeof estimateFees>;
  currentPlatform: string;
}) {
  const free = result.selfSown.find((row) => row.id === "free")!;
  const current = result.currentPlatform;
  return (
    <div className="mt-8 space-y-8">
      <section className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
        <h2 className="text-2xl font-black">The useful answer</h2>
        <p className="mt-3 text-lg leading-relaxed">
          At {formatUsd(Math.round(result.inputs.monthlySales * 100))} in
          monthly sales, Self-sown Free costs{" "}
          {formatUsd(free.monthly.platformCents)} in platform fees. Estimated
          card processing is {formatUsd(free.monthly.processorCents)} this
          month, so the seller total is{" "}
          {formatUsd(free.monthly.sellerTotalCents)}.
          {current && currentPlatform && currentPlatform !== "self-sown"
            ? ` ${current.name} is modeled at ${formatUsd(current.monthly.sellerTotalCents, current.monthly.incomplete)} seller cost this month, with platform and processor fees shown separately below.`
            : ""}
        </p>
      </section>

      <FeeTable
        heading="Self-sown plans"
        rows={result.selfSown}
        highlightId="free"
      />
      <FeeTable
        heading="Other stores with sourced fees"
        rows={result.competitors}
      />
    </div>
  );
}

function FeeTable({
  heading,
  rows,
  highlightId,
}: {
  heading: string;
  rows: PlanEstimate[];
  highlightId?: string;
}) {
  return (
    <section>
      <h2 className="mb-4 text-2xl font-black">{heading}</h2>
      <div
        tabIndex={0}
        role="region"
        aria-label={heading}
        className="shadow-neo overflow-x-auto rounded-lg border-2 border-black bg-white"
      >
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="bg-primary-green border-b-2 border-black text-white">
              <th className="px-4 py-3 font-bold" scope="col">
                Store
              </th>
              <th className="px-4 py-3 font-bold" scope="col">
                Platform / month
              </th>
              <th className="px-4 py-3 font-bold" scope="col">
                Processor / month
              </th>
              <th className="px-4 py-3 font-bold" scope="col">
                Other seller fees / month
              </th>
              <th className="px-4 py-3 font-bold" scope="col">
                Seller total / month
              </th>
              <th className="px-4 py-3 font-bold" scope="col">
                First year
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={joinClassNames(
                  "border-b border-zinc-200",
                  row.id === highlightId ? "bg-primary-yellow" : "bg-white"
                )}
              >
                <th className="px-4 py-3 font-bold" scope="row">
                  {row.name}
                  <div className="font-normal text-zinc-600">
                    {row.modeledPlan}
                    {row.monthlyPlatformRange
                      ? ` · published ${formatUsd(row.monthlyPlatformRange.minCents)}–${formatUsd(row.monthlyPlatformRange.maxCents)}/mo`
                      : ""}
                  </div>
                </th>
                <td className="px-4 py-3 tabular-nums">
                  {money(row.monthly, "platformCents")}
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {money(row.monthly, "processorCents")}
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {money(row.monthly, "otherSellerCents")}
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {money(row.monthly, "sellerTotalCents")}
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {formatUsd(
                    row.firstYear.sellerTotalCents,
                    row.firstYear.incomplete
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-zinc-600">
        Checked {rows[0]?.checked}. Processor fees are not platform fees. A plus
        marks a known subtotal with unverified costs still to add. On a narrow
        screen, scroll the table sideways to see seller total and first year.
      </p>
    </section>
  );
}
