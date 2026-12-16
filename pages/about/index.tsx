import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { SITE_URL } from "@/utils/site-url";
import {
  PRIMARYBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import InfoPageFooter from "@/components/info-page-footer";

export default function AboutPage() {
  const router = useRouter();
  return (
    <>
      <Head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString({
              "@context": "https://schema.org",
              "@type": "AboutPage",
              name: "About Self-sown",
              url: `${SITE_URL}/about`,
              description:
                "Self-sown is a decentralized marketplace connecting local food producers directly with consumers. Learn about our mission for food sovereignty, zero-fee commerce, and supporting local producers.",
              mainEntity: {
                "@type": "Organization",
                name: "Self-sown",
                legalName: "Self-sown LLC",
                parentOrganization: {
                  "@type": "Organization",
                  name: "Shopstr Markets Inc.",
                  legalName: "Shopstr Markets Inc.",
                },
                url: SITE_URL,
                logo: `${SITE_URL}/self-sown-black.png`,
                foundingDate: "2024",
                description:
                  "Decentralized, permissionless marketplace connecting local food producers directly with consumers. Zero mandatory platform fees, direct payments via Bitcoin and traditional methods.",
                founder: [
                  {
                    "@type": "Person",
                    name: "Cristian Alvarez-Hernandez",
                    description:
                      "Co-founder of Self-sown, which he runs with his partner Zoé Marin.",
                  },
                  {
                    "@type": "Person",
                    name: "Zoé Marin",
                    description:
                      "Co-founder of Self-sown, which she runs with her partner Cristian Alvarez-Hernandez.",
                  },
                ],
                address: {
                  "@type": "PostalAddress",
                  addressLocality: "Port Angeles",
                  addressRegion: "WA",
                  addressCountry: "US",
                },
                areaServed: {
                  "@type": "Country",
                  name: "United States",
                },
                sameAs: [
                  "https://github.com/shopstr-eng/self-sown",
                  "https://www.youtube.com/@self-sown",
                ],
              },
            }),
          }}
        />
      </Head>

      <div className="min-h-screen bg-white font-sans text-black">
        <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="mb-4">
            <button
              onClick={() => router.back()}
              className={`${WHITEBUTTONCLASSNAMES} mb-8 flex items-center gap-2`}
            >
              <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
          </div>

          <h1 className="mb-8 text-4xl font-black md:text-5xl">
            About Self-sown
          </h1>

          <section className="mb-12">
            <h2 className="mb-4 text-2xl font-black">Our Mission</h2>
            <p className="mb-4 text-lg text-zinc-700">
              Self-sown exists to restore the direct connection between local
              food producers and the people they feed. We believe everyone
              deserves access to fresh, high-quality food &mdash; from
              farm-fresh produce and dairy to meat, eggs, and handmade goods
              &mdash; without middlemen inflating prices or dictating what you
              can buy.
            </p>
            <p className="mb-4 text-lg text-zinc-700">
              According to the{" "}
              <a
                href="https://www.ers.usda.gov/data-products/charts-of-note/chart-detail?chartId=82244"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-black underline"
              >
                USDA Economic Research Service
              </a>
              , the U.S. dairy industry generated $45.9 billion in cash receipts
              in 2023, yet the{" "}
              <a
                href="https://www.ers.usda.gov/data-products/food-dollar-series/quick-facts"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-black underline"
              >
                USDA Food Dollar Series
              </a>{" "}
              shows farmers receive just 15.9 cents of every food dollar. Direct
              food sales from farms reached $17.5 billion in 2022, up 25% since
              2017, reflecting growing demand for transparency and freshness in
              the food supply chain.
            </p>
          </section>

          <section className="shadow-neo mb-12 rounded-lg border-2 border-black bg-zinc-50 p-8">
            <h2 className="mb-4 text-2xl font-black">Why We Built This</h2>
            <p className="mb-4 text-zinc-700">
              The modern food supply chain is broken. Large processors and
              retailers capture most of the value, while small farmers struggle
              to survive and consumers pay premium prices for products that may
              be weeks old. The{" "}
              <a
                href="https://www.ers.usda.gov/data-products/food-dollar-series/quick-facts"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-black underline"
              >
                USDA Food Dollar Series
              </a>{" "}
              shows that 84.1 cents of every food dollar goes to marketing,
              processing, and retail &mdash; leaving farmers with just 15.9
              cents. Direct sales cut out those middlemen.
            </p>
            <blockquote className="my-6 border-l-4 border-black bg-white p-4 text-zinc-600 italic">
              &ldquo;The shorter the chain between raw food and fork, the
              fresher it is and the more transparent the system is.&rdquo;
              <br />
              <span className="mt-2 block text-sm font-bold text-black not-italic">
                &mdash; Joel Salatin,{" "}
                <span className="font-normal italic">
                  Everything I Want To Do Is Illegal
                </span>
              </span>
            </blockquote>
            <p className="text-zinc-700">
              Self-sown solves this by creating a permissionless marketplace
              where farmers list products, set their own prices, and keep their
              earnings. There are no mandatory platform fees or per-sale
              commissions &mdash; farmers can optionally elect a donation rate
              to support the site, but it&apos;s always their choice. Selling is
              free with unlimited listings, and an optional Herd plan ($21/month
              or $168/year, with a 30-day free trial for new sellers) adds
              advanced tools like custom domains and automated email. Prefer to
              pay once? Wrangler gives lifetime access for a one-time $2,100. No
              gatekeepers. No middlemen.
            </p>
          </section>

          <section className="mb-12">
            <h2 className="mb-6 text-2xl font-black">
              What Makes Us Different
            </h2>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
                <h3 className="mb-2 text-xl font-bold">No Mandatory Fees</h3>
                <p className="text-zinc-600">
                  There are no mandatory platform fees or per-sale commissions.
                  Farmers can elect an optional donation rate to give back to
                  the site if they wish, but every sale defaults to 100% going
                  to the farmer. An optional Herd plan adds advanced tools for
                  sellers who want them.
                </p>
              </div>
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
                <h3 className="mb-2 text-xl font-bold">Privacy-First</h3>
                <p className="text-zinc-600">
                  Built on the Nostr protocol, all communications are encrypted
                  end-to-end. Your data is never sold or shared with third
                  parties.
                </p>
              </div>
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
                <h3 className="mb-2 text-xl font-bold">
                  Multiple Payment Options
                </h3>
                <p className="text-zinc-600">
                  Pay with Bitcoin (Lightning Network), credit cards via Stripe,
                  or arrange cash and other methods directly with your farmer.
                </p>
              </div>
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
                <h3 className="mb-2 text-xl font-bold">
                  Decentralized & Censorship-Resistant
                </h3>
                <p className="text-zinc-600">
                  No central authority can shut down the marketplace or prevent
                  farmers from selling legal products. Food freedom is a core
                  value.
                </p>
              </div>
            </div>
          </section>

          <section className="shadow-neo mb-12 rounded-lg border-2 border-black bg-zinc-50 p-8">
            <h2 className="mb-4 text-2xl font-black">Our Team</h2>
            <p className="mb-4 text-zinc-700">
              Self-sown is run by Cristian Alvarez-Hernandez and Zoé Marin, a
              couple who started it together and built it side by side in
              Seattle. They now live in Port Angeles, Washington, where they are
              building their own homestead. We believe buying food from the
              people who grow and make it should be simple, private, and fair.
              Our work draws on:
            </p>
            <ul className="mb-4 list-disc space-y-2 pl-6 text-zinc-700">
              <li>
                <strong>Decentralized protocols</strong> &mdash; Deep experience
                building on the Nostr protocol and Bitcoin payment
                infrastructure
              </li>
              <li>
                <strong>Agricultural economics</strong> &mdash; Understanding
                the challenges facing small-scale farmers and food producers in
                the modern supply chain
              </li>
              <li>
                <strong>Privacy engineering</strong> &mdash; Commitment to
                end-to-end encryption and user data sovereignty
              </li>
              <li>
                <strong>E-commerce platforms</strong> &mdash; Years of
                experience building marketplace technology at scale
              </li>
            </ul>
            <p className="text-zinc-700">
              Self-sown is operated by Self-sown LLC, a wholly owned subsidiary
              of Shopstr Markets Inc. We are headquartered in Port Angeles,
              Washington, and serve farms, food producers, and consumers across
              the United States, with plans to expand internationally.
            </p>
          </section>

          <section className="mb-12">
            <h2 className="mb-4 text-2xl font-black">Industry Context</h2>
            <p className="mb-4 text-zinc-700">
              The direct-to-consumer local food movement is accelerating. Key
              statistics:
            </p>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-4 text-center">
                <span className="block text-3xl font-black">$45.9B</span>
                <span className="text-sm text-zinc-600">
                  U.S. dairy cash receipts in 2023 (
                  <a
                    href="https://www.ers.usda.gov/data-products/charts-of-note/chart-detail?chartId=82244"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-black underline"
                  >
                    USDA ERS
                  </a>
                  )
                </span>
              </div>
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-4 text-center">
                <span className="block text-3xl font-black">25%</span>
                <span className="text-sm text-zinc-600">
                  Growth in direct farm sales, 2017-2022 (
                  <a
                    href="https://www.ers.usda.gov/data-products/charts-of-note/chart-detail?chartId=108821"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-black underline"
                  >
                    USDA Census
                  </a>
                  )
                </span>
              </div>
              <div className="shadow-neo rounded-lg border-2 border-black bg-white p-4 text-center">
                <span className="block text-3xl font-black">15.9¢</span>
                <span className="text-sm text-zinc-600">
                  Farm share of each food dollar in 2023 (
                  <a
                    href="https://www.ers.usda.gov/data-products/food-dollar-series/quick-facts"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-black underline"
                  >
                    USDA ERS
                  </a>
                  )
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-lg border-2 border-black bg-black p-8 text-center text-white">
            <h2 className="mb-4 text-2xl font-black">Ready to Get Started?</h2>
            <p className="mb-6 text-zinc-300">
              Whether you&apos;re a farmer looking to sell or a consumer seeking
              fresh local food, Self-sown is here for you.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <Link href="/marketplace">
                <button className={PRIMARYBUTTONCLASSNAMES}>
                  Browse Marketplace
                </button>
              </Link>
              <Link href="/vendor-guide">
                <button className={WHITEBUTTONCLASSNAMES}>Start Selling</button>
              </Link>
              <Link href="/contact">
                <button className={WHITEBUTTONCLASSNAMES}>Contact Us</button>
              </Link>
            </div>
          </section>
        </div>
      </div>
      <InfoPageFooter />
    </>
  );
}
