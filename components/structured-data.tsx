import { androidDownloads } from "@/utils/android-downloads";
import Head from "next/head";
import { useRouter } from "next/router";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { HOMEPAGE_FAQ } from "@/utils/homepage-faq";
import { SITE_URL } from "@/utils/site-url";
import {
  PRO_ANNUAL_PRICE_CENTS,
  PRO_MONTHLY_PRICE_CENTS,
  WRANGLER_LIFETIME_PRICE_CENTS,
} from "@/utils/pro/constants";

export const organizationSchema = {
  "@id": `${SITE_URL}/#organization`,
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Self-sown",
  legalName: "Self-sown LLC",
  foundingDate: "2025",
  url: SITE_URL,
  parentOrganization: {
    "@type": "Organization",
    name: "Shopstr Markets Inc.",
    legalName: "Shopstr Markets Inc.",
  },
  logo: `${SITE_URL}/self-sown-black.png`,
  description:
    "Self-sown is a decentralized, permissionless marketplace connecting local food producers and artisans directly with consumers. Zero platform fees, direct payments via Bitcoin and traditional methods.",
  contactPoint: {
    "@type": "ContactPoint",
    email: "hello@self-sown.com",
    contactType: "customer service",
    availableLanguage: "English",
  },
  // Identity links that let agents disambiguate the brand from similarly
  // named entities (repo, org, video channel, Nostr identity).
  sameAs: [
    "https://github.com/shopstr-eng",
    "https://github.com/shopstr-eng/self-sown",
    "https://www.youtube.com/@self-sown",
    "https://njump.me/self-sown@self-sown.com",
    "https://www.g2.com/products/self-sown/reviews",
    "https://www.crunchbase.com/organization/self-sown",
    ...androidDownloads
      .filter(({ store }) => store === "Zapstore")
      .map(({ href }) => href),
  ],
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
};

// Self-sown is online software, not a storefront with opening hours, so the
// platform is described as a SoftwareApplication (not LocalBusiness). The
// company's location lives on the Organization block above.
const softwareApplicationSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Self-sown",
  url: SITE_URL,
  downloadUrl: androidDownloads.map(({ href }) => href),
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, Android, iOS",
  description:
    "Open an online stall for farm and artisan products. Unlimited listings on the free plan, no platform fees from Self-sown.",
  // The web app and every seller's first stall are free; paid plans are
  // optional upgrades.
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    description: "Free plan with unlimited listings",
  },
  publisher: {
    "@type": "Organization",
    name: "Self-sown",
    legalName: "Self-sown LLC",
    url: SITE_URL,
  },
};

const homepageFaqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: HOMEPAGE_FAQ.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Self-sown",
  url: SITE_URL,
  description:
    "Local food and artisan goods marketplace. Buy farm-fresh food and handmade goods direct from local producers with zero platform fees.",
  potentialAction: {
    "@type": "SearchAction",
    target: {
      "@type": "EntryPoint",
      urlTemplate: `${SITE_URL}/marketplace?q={search_term_string}`,
    },
    "query-input": "required name=search_term_string",
  },
};

const usdPrice = (cents: number) => (cents / 100).toFixed(2);

// Seller-plan pricing as schema.org Offers so agents can discover it without
// scraping the marketing section. Prices come from utils/pro/constants (the
// same source the checkout charges), never hardcoded here.
const serviceSchema = {
  "@context": "https://schema.org",
  "@type": "Service",
  name: "Self-sown seller plans",
  provider: { "@type": "Organization", name: "Self-sown", url: SITE_URL },
  serviceType: "Marketplace seller membership",
  description:
    "Sell local food and artisan goods with zero platform fees. The Free plan includes unlimited listings, custom stall design, custom product pages, a community page, mobile app and point-of-sale tools, products sold by weight or volume, and Subscribe & Save orders. Herd adds custom domains, affiliate management, discount codes, automated email flows, and agentic management and commerce tools; Wrangler lifetime adds self-hosting, early access to new features, and a priority support line.",
  offers: [
    {
      "@type": "Offer",
      name: "Free",
      price: "0.00",
      priceCurrency: "USD",
      description: "Unlimited product listings, seller profile, and payouts.",
    },
    {
      "@type": "Offer",
      name: "Herd (monthly)",
      price: usdPrice(PRO_MONTHLY_PRICE_CENTS),
      priceCurrency: "USD",
      description: "Per month. 30-day free trial for new sellers.",
    },
    {
      "@type": "Offer",
      name: "Herd (yearly)",
      price: usdPrice(PRO_ANNUAL_PRICE_CENTS),
      priceCurrency: "USD",
      description: "Per year.",
    },
    {
      "@type": "Offer",
      name: "Wrangler (lifetime)",
      price: usdPrice(WRANGLER_LIFETIME_PRICE_CENTS),
      priceCurrency: "USD",
      description: "One-time payment; includes self-hosting.",
    },
  ],
};

export default function StructuredData() {
  const router = useRouter();
  const isHomePage = router.pathname === "/";
  const isAboutPage = router.pathname === "/about";
  const isContactPage = router.pathname === "/contact";

  return (
    <Head>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdString(organizationSchema),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdString(websiteSchema),
        }}
      />
      {(isHomePage || isAboutPage || isContactPage) && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString(softwareApplicationSchema),
          }}
        />
      )}
      {isHomePage && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString(homepageFaqSchema),
          }}
        />
      )}
      {isHomePage && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString(serviceSchema),
          }}
        />
      )}
    </Head>
  );
}
