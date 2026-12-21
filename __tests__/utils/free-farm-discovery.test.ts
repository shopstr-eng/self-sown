/** @jest-environment node */
import { readFileSync } from "node:fs";
import { SEO_PAGES, SEO_PAGE_PATHS, seoPageToMarkdown } from "@/utils/seo";
import { SEO_PAGE_META } from "@/utils/seo/meta";
import {
  buildSeoFaqJsonLd,
  buildSeoBreadcrumbJsonLd,
} from "@/utils/seo/static-props";
import {
  buildStallMetaDescription as describeShop,
  buildStallMetaTitle,
} from "@/utils/storefront/stall-branding";

const site = "https://self-sown.com";
const paths = [
  "/vs/grownby",
  "/vs/locally-grown",
  "/best/free-farm-ecommerce-platform",
];
it.each(paths)(
  "publishes consistent discovery and buyer information for %s",
  (path) => {
    const page = SEO_PAGES[path]!;
    expect(SEO_PAGE_PATHS.filter((p) => p === path)).toHaveLength(1);
    expect(SEO_PAGE_META[path]).toEqual({
      title: page.metaTitle,
      description: page.metaDescription,
    });
    const md = seoPageToMarkdown(page, site);
    for (const text of [
      page.h1,
      "$100",
      "processing",
      "donat",
      "December 18, 2026",
      ...paths.filter((p) => p !== path).map((p) => site + p),
    ])
      expect(md).toContain(text);
    for (const file of ["llms.txt", "llms-full.txt"])
      expect(readFileSync(`public/${file}`, "utf8")).toContain(site + path);
    expect(buildSeoBreadcrumbJsonLd(page, site)).toHaveProperty(
      "itemListElement.2.item",
      site + path
    );
    page.faq.forEach(({ a }, index) => {
      expect(md).toContain(a);
      expect(buildSeoFaqJsonLd(page)).toHaveProperty(
        `mainEntity.${index}.acceptedAnswer.text`,
        a
      );
    });
  }
);
it("distinguishes the promotional price from standard Core throughout", () => {
  const md = seoPageToMarkdown(SEO_PAGES["/vs/local-line"]!, site);
  for (const text of [
    "$87/mo",
    "$1,044/yr",
    "$76/mo",
    "promotion",
    "https://www.localline.co/suppliers/pricing",
  ])
    expect(md).toContain(text);
  expect(JSON.stringify([SEO_PAGES, SEO_PAGE_META])).not.toMatch(
    /\$(?:79\/mo|950\+?\/yr|948\/yr)/
  );
});
it("preserves explicit SEO, cleans multiline bios and falls back to inventory for link-only profiles", () => {
  const about =
    "Family dairy\n  Cows and calves together.\nhttps://example.org/farm\nFresh milk. www.example.org\nBuy with bitcoin on:\nhttps://example.org/shop";
  expect(describeShop({ about })).toBe(
    "Family dairy Cows and calves together. Fresh milk."
  );
  expect(describeShop({ about, metaDescription: "Chosen description." })).toBe(
    "Chosen description."
  );
  expect(
    describeShop({
      about: "https://example.org",
      shopName: "Family Dairy",
      productTitles: ["Cheese"],
    })
  ).toContain("Cheese direct from Family Dairy");
  const description = describeShop({ about: "Farm fresh milk ".repeat(18) });
  expect(description.length).toBeLessThanOrEqual(160);
  expect(description).toMatch(/(Farm|fresh|milk)\.\.\.$/);
});

it("uses Self-sown in generated stall metadata while preserving seller-written SEO", () => {
  expect(buildStallMetaTitle({ shopName: "Family Dairy" })).toBe(
    "Family Dairy: Farm-Fresh Products | Self-sown"
  );
  expect(
    buildStallMetaTitle({
      shopName: "Family Dairy",
      metaTitle: "Family Dairy's chosen title",
      subPage: "shop",
    })
  ).toBe("Family Dairy's chosen title: Shop");
  expect(
    describeShop({
      shopName: "Family Dairy",
      about: "",
    })
  ).toContain("on Self-sown.");
});
