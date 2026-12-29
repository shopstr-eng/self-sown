// Shared SSG helpers for the /vs/[slug], /alternatives/[slug], /best/[slug]
// routes. Content is static, so everything pre-renders at build time.

import type { GetStaticPaths, GetStaticProps } from "next";
import type { SeoPageContent } from "./model";
import { getSeoPage } from "./index";

export function makeSeoGetStaticPaths(
  pages: Record<string, SeoPageContent>
): GetStaticPaths {
  return () => ({
    paths: Object.keys(pages).map((slug) => ({ params: { slug } })),
    fallback: false,
  });
}

export function makeSeoGetStaticProps(
  pages: Record<string, SeoPageContent>
): GetStaticProps<{ page: SeoPageContent }> {
  return ({ params }) => {
    const slug = typeof params?.slug === "string" ? params.slug : "";
    const page = pages[slug];
    if (!page) return { notFound: true };
    return { props: { page: getSeoPage(page.path) ?? page } };
  };
}

/** Article or WebPage JSON-LD with publication dates for guide/comparison pages. */
export function buildSeoPageJsonLd(
  page: SeoPageContent,
  siteUrl: string
): Record<string, unknown> {
  const type =
    page.kind === "best" || page.kind === "research" ? "Article" : "WebPage";
  const node: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": type,
    headline: page.h1,
    name: page.h1,
    description: page.metaDescription,
    url: `${siteUrl}${page.path}`,
    mainEntityOfPage: `${siteUrl}${page.path}`,
  };
  if (page.datePublished) node.datePublished = page.datePublished;
  if (page.dateModified) node.dateModified = page.dateModified;
  return node;
}

/** FAQPage JSON-LD for the guide/comparison pages. */
export function buildSeoFaqJsonLd(
  page: SeoPageContent
): Record<string, unknown> | null {
  if (page.faq.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: page.faq.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

const SEO_HUB_CRUMBS: Record<
  SeoPageContent["kind"],
  { name: string; path: string }
> = {
  pricing: { name: "Home", path: "/" },
  research: { name: "Home", path: "/" },
  vs: { name: "Comparisons", path: "/vs" },
  alternatives: { name: "Alternatives", path: "/alternatives" },
  best: { name: "Guides", path: "/best" },
};

/** BreadcrumbList JSON-LD: Home > hub > page. */
export function buildSeoBreadcrumbJsonLd(
  page: SeoPageContent,
  siteUrl: string
): Record<string, unknown> {
  const hub = SEO_HUB_CRUMBS[page.kind];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
      ...(hub.path === "/"
        ? []
        : [
            {
              "@type": "ListItem",
              position: 2,
              name: hub.name,
              item: `${siteUrl}${hub.path}`,
            },
          ]),
      {
        "@type": "ListItem",
        position: hub.path === "/" ? 2 : 3,
        name: page.h1.replace(/\s*\(\d{4}\)\s*$/, ""),
        item: `${siteUrl}${page.path}`,
      },
    ],
  };
}
