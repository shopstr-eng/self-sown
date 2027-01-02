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
  FARM_FEE_CALCULATOR_COPY,
  OMITTED_PLATFORMS,
  PRICES_CHECKED_LABEL,
  calculatorHeadline,
  estimateFees,
  fillCalculatorCopy,
  formatUsd,
  isCalculatorCompetitorId,
  parseFeeInputs,
  type PlanEstimate,
} from "@/utils/fees/farm-fees";
import { formatPageDate } from "@/utils/seo/dates";

const COPY = FARM_FEE_CALCULATOR_COPY;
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

function pickerValueFromQuery(platform: string): string {
  if (
    platform === "nothing" ||
    platform === "other" ||
    platform === "self-sown" ||
    isCalculatorCompetitorId(platform)
  ) {
    return platform;
  }
  return "";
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
  const [edited, setEdited] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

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
    if (platform) setCurrentPlatform(pickerValueFromQuery(platform));
    if (sales || orders || aov || platform) setPrefilled(true);
  }, [router.isReady, router.query]);

  const modeledPlatform =
    currentPlatform === "self-sown" || isCalculatorCompetitorId(currentPlatform)
      ? currentPlatform
      : null;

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
          currentPlatform: modeledPlatform,
        }),
      };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : "Check the inputs",
      };
    }
  }, [monthlySales, orderCount, averageOrderValue, modeledPlatform]);

  const showExample = !edited && !prefilled;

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
        <title>{COPY.title}</title>
        <meta name="description" content={COPY.description} />
        <link rel="canonical" href={`${SITE_URL}${CALCULATOR_PATH}`} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
        />
      </Head>
      <div className="bg-earth-cream min-h-screen font-sans text-black">
        <div className="mx-auto max-w-5xl px-4 pt-20 pb-6 sm:px-6 sm:pt-24 sm:pb-10">
          <button
            onClick={() => router.back()}
            className={`${WHITEBUTTONCLASSNAMES} mb-4 flex items-center gap-2 sm:mb-6`}
          >
            <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
            Back
          </button>

          <p className="text-primary-green text-sm font-bold">
            Free stall, no platform fee
          </p>
          <h1 className="mt-2 text-3xl font-black sm:text-4xl md:text-5xl">
            {COPY.h1}
          </h1>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-zinc-800 sm:mt-4 sm:text-lg">
            {fillCalculatorCopy(COPY.intro, { date: PRICES_CHECKED_LABEL })}
          </p>

          <form
            className="shadow-neo mt-4 grid gap-3 rounded-lg border-2 border-black bg-white p-4 sm:mt-6 sm:gap-4 sm:p-6 md:grid-cols-2"
            onSubmit={(event) => event.preventDefault()}
          >
            <label className="block md:col-span-2">
              <span className="font-bold">{COPY.pickerLabel}</span>
              <select
                className="mt-2 w-full rounded-md border-2 border-black bg-white px-3 py-2"
                value={currentPlatform}
                onChange={(event) => {
                  setEdited(true);
                  setCurrentPlatform(event.target.value);
                }}
              >
                <option value="">{COPY.pickerEmpty}</option>
                <option value="self-sown">{COPY.pickerSelfSown}</option>
                {COMPETITOR_PLANS.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
                <option value="nothing">{COPY.nothingYet}</option>
                <option value="other">{COPY.other}</option>
              </select>
            </label>
            <label className="block">
              <span className="font-bold">Monthly sales ($)</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={monthlySales}
                onChange={(event) => {
                  setEdited(true);
                  setMonthlySales(event.target.value);
                }}
              />
            </label>
            <label className="block">
              <span className="font-bold">Orders per month</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={orderCount}
                onChange={(event) => {
                  setEdited(true);
                  setOrderCount(event.target.value);
                }}
              />
            </label>
            <label className="block md:col-span-2">
              <span className="font-bold">Average order value ($)</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={averageOrderValue}
                onChange={(event) => {
                  setEdited(true);
                  setAverageOrderValue(event.target.value);
                }}
              />
            </label>
          </form>

          {!parsed.ok ? (
            <p className="mt-6 font-bold text-red-800" role="alert">
              {parsed.message}
            </p>
          ) : (
            <Results
              result={parsed.result}
              currentPlatform={currentPlatform}
              showExample={showExample}
            />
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
                      (checked {formatPageDate(item.checked)})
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
        </div>
        <InfoPageFooter />
      </div>
    </>
  );
}

function Results({
  result,
  currentPlatform,
  showExample,
}: {
  result: ReturnType<typeof estimateFees>;
  currentPlatform: string;
  showExample: boolean;
}) {
  const selected =
    currentPlatform === "self-sown" || isCalculatorCompetitorId(currentPlatform)
      ? currentPlatform
      : null;
  const copy = calculatorHeadline(result, selected);

  return (
    <div className="mt-4 space-y-8 sm:mt-6">
      <section
        className="shadow-neo rounded-lg border-2 border-black bg-white p-4 sm:p-6"
        aria-live="polite"
      >
        {showExample ? (
          <p className="mb-3 text-sm font-bold text-zinc-700">
            {fillCalculatorCopy(COPY.example, {
              sales: formatUsd(200000),
              orders: "40",
            })}
          </p>
        ) : null}
        <ResultHeadline copy={copy} />
        <p className="mt-3 text-base leading-relaxed text-zinc-800">
          {copy.support}
        </p>
        {copy.extra ? (
          <p className="mt-2 text-sm leading-relaxed text-zinc-700">
            {copy.extra}
          </p>
        ) : null}
        <Link
          href={CTA_HREF}
          className={`${PRIMARYBUTTONCLASSNAMES} mt-4 inline-block`}
        >
          {COPY.cta}
        </Link>
        <p className="mt-2 text-sm text-zinc-700">{COPY.helper}</p>
      </section>

      <FeeTable
        heading="Self-sown plans"
        rows={result.selfSown}
        highlightId={copy.highlightId === "free" ? "free" : undefined}
      />
      <FeeTable
        heading="Other stores with sourced fees"
        rows={result.competitors}
        highlightId={
          copy.highlightId && copy.highlightId !== "free"
            ? copy.highlightId
            : undefined
        }
      />
    </div>
  );
}

function ResultHeadline({
  copy,
}: {
  copy: ReturnType<typeof calculatorHeadline>;
}) {
  if (!copy.amount || !copy.headline.includes(copy.amount)) {
    return (
      <div>
        <h2 className="text-2xl leading-snug font-black sm:text-3xl">
          {copy.headline}
        </h2>
        {copy.amount ? (
          <p className="text-primary-green mt-2 text-5xl font-black tabular-nums sm:text-6xl">
            {copy.amount}
          </p>
        ) : null}
      </div>
    );
  }
  const [before, after] = copy.headline.split(copy.amount);
  return (
    <h2 className="text-xl leading-snug font-black sm:text-2xl">
      {before}
      <span className="text-primary-green mt-1 block text-5xl font-black tabular-nums sm:text-6xl">
        {copy.amount}
      </span>
      {after}
    </h2>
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
        Checked {PRICES_CHECKED_LABEL}. Processor fees are not platform fees. A
        plus marks a known subtotal with unverified costs still to add. On a
        narrow screen, scroll the table sideways to see seller total and first
        year.
      </p>
    </section>
  );
}
