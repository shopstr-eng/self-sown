import Head from "next/head";
import SeoPage from "@/components/seo/seo-page";
import { ALTERNATIVES_PAGES } from "@/utils/seo/alternatives-pages";
import {
  buildSeoBreadcrumbJsonLd,
  buildSeoFaqJsonLd,
  buildSeoPageJsonLd,
  makeSeoGetStaticPaths,
  makeSeoGetStaticProps,
} from "@/utils/seo/static-props";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { SITE_URL } from "@/utils/site-url";
import type { SeoPageContent } from "@/utils/seo/model";

export const getStaticPaths = makeSeoGetStaticPaths(ALTERNATIVES_PAGES);
export const getStaticProps = makeSeoGetStaticProps(ALTERNATIVES_PAGES);

export default function AlternativesPage({ page }: { page: SeoPageContent }) {
  const faqJsonLd = buildSeoFaqJsonLd(page);
  const breadcrumbJsonLd = buildSeoBreadcrumbJsonLd(page, SITE_URL);
  const pageJsonLd = buildSeoPageJsonLd(page, SITE_URL);
  return (
    <>
      <Head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(pageJsonLd) }}
        />
        {faqJsonLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
          />
        )}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLdString(breadcrumbJsonLd),
          }}
        />
      </Head>
      <SeoPage page={page} />
    </>
  );
}
