import Head from "next/head";
import SeoPage from "@/components/seo/seo-page";
import { VS_PAGES } from "@/utils/seo/vs-pages";
import {
  buildSeoBreadcrumbJsonLd,
  buildSeoFaqJsonLd,
  makeSeoGetStaticPaths,
  makeSeoGetStaticProps,
} from "@/utils/seo/static-props";
import { safeJsonLdString } from "@/utils/safe-json-ld";
import { SITE_URL } from "@/utils/site-url";
import type { SeoPageContent } from "@/utils/seo/model";

export const getStaticPaths = makeSeoGetStaticPaths(VS_PAGES);
export const getStaticProps = makeSeoGetStaticProps(VS_PAGES);

export default function VsPage({ page }: { page: SeoPageContent }) {
  const faqJsonLd = buildSeoFaqJsonLd(page);
  const breadcrumbJsonLd = buildSeoBreadcrumbJsonLd(page, SITE_URL);
  return (
    <>
      <Head>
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
