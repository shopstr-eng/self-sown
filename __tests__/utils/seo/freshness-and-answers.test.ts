/** @jest-environment node */
import { SEO_PAGES, SEO_PAGE_PATHS, seoPageToMarkdown } from "@/utils/seo";
import { PAGE_DATES, sitemapLastmod } from "@/utils/seo/dates";
import {
  buildSeoFaqJsonLd,
  buildSeoPageJsonLd,
} from "@/utils/seo/static-props";
import { SITE_URL } from "@/utils/site-url";

const STATIC_SITEMAP_PATHS = [
  "/",
  "/marketplace",
  "/vendor-guide",
  "/about",
  "/manifesto",
  "/contact",
  "/faq",
  "/sprout",
  "/developers",
  "/tools/farm-fee-calculator",
  "/tap-to-pay",
  "/terms",
  "/privacy",
  "/communities",
];

it("gives every static and SEO sitemap URL a content lastmod", () => {
  for (const path of [...STATIC_SITEMAP_PATHS, ...SEO_PAGE_PATHS]) {
    const lastmod = sitemapLastmod(path);
    expect(lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PAGE_DATES[path]?.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      PAGE_DATES[path]!.dateModified >= PAGE_DATES[path]!.datePublished
    ).toBe(true);
  }
});

it("puts datePublished and dateModified on guide and comparison JSON-LD", () => {
  for (const path of [
    "/best/free-farm-ecommerce-platform",
    "/vs/barn2door",
    "/alternatives/barn2door",
    "/vs/local-line",
  ]) {
    const page = SEO_PAGES[path]!;
    const ld = buildSeoPageJsonLd(page, SITE_URL);
    expect(ld.datePublished).toBe(page.datePublished);
    expect(ld.dateModified).toBe(page.dateModified);
    expect(ld.url).toBe(SITE_URL + path);
  }
});

it("keeps the new answer blocks, sourced figures, and seller FAQ in HTML markdown and JSON-LD", () => {
  const barnAlt = SEO_PAGES["/alternatives/barn2door"]!;
  expect(barnAlt.answerBlock?.heading).toBe(
    "What is a good Barn2Door alternative for a small farm?"
  );
  expect(seoPageToMarkdown(barnAlt, SITE_URL)).toContain("$1,587");
  expect(seoPageToMarkdown(barnAlt, SITE_URL)).toContain("January 1, 2027");
  expect(barnAlt.h1).toContain("Barn2Door alternatives");
  expect(barnAlt.metaTitle).toContain("Competitors");

  const barnVs = SEO_PAGES["/vs/barn2door"]!;
  expect(barnVs.answerBlock?.heading).toBe("How much does Barn2Door cost?");
  for (const figure of ["$1,587", "$2,407", "$4,187", "$99/month"])
    expect(barnVs.answerBlock?.paragraph).toContain(figure);

  for (const path of ["/vs/local-line", "/alternatives/local-line"]) {
    const page = SEO_PAGES[path]!;
    const md = seoPageToMarkdown(page, SITE_URL);
    expect(page.answerBlock?.heading).toBe("Local Line pricing");
    for (const figure of ["$87/month", "$1,044"]) expect(md).toContain(figure);
    expect(md).not.toContain("$76/month");
    expect(md).toContain("food hub");
    expect(md).toContain("January 1, 2027");
  }

  const free = SEO_PAGES["/best/free-farm-ecommerce-platform"]!;
  expect(free.answerBlock?.heading).toBe(
    "What is a free online store for a small farm?"
  );
  expect(free.faq.map((f) => f.q)).toEqual(
    expect.arrayContaining([
      "What is ecommerce for farmers?",
      "Is there a free online store for a small farm?",
    ])
  );
  const faqLd = buildSeoFaqJsonLd(free)!;
  expect(JSON.stringify(faqLd)).toContain("ecommerce for farmers");
  expect(seoPageToMarkdown(free, SITE_URL)).toContain("Best if you...");
});

it("adds Best if you matches on every /best and /vs page", () => {
  for (const [path, page] of Object.entries(SEO_PAGES)) {
    if (page.kind !== "best" && page.kind !== "vs") continue;
    expect(page.bestIf?.length).toBeGreaterThan(0);
    expect(seoPageToMarkdown(page, SITE_URL)).toContain("Best if you...");
    expect(path.startsWith("/best/") || path.startsWith("/vs/")).toBe(true);
  }
});

it("links Barn2Door mentions to the alternatives page with the requested anchor", () => {
  for (const page of Object.values(SEO_PAGES)) {
    const mentions = JSON.stringify(page).includes("Barn2Door");
    if (!mentions || page.path === "/alternatives/barn2door") continue;
    expect(page.related).toEqual(
      expect.arrayContaining([
        { href: "/alternatives/barn2door", label: "Barn2Door alternatives" },
      ])
    );
  }
});
