/** @jest-environment node */
import { readFileSync } from "node:fs";
import {
  farmCost,
  platforms,
  volumes,
  researchPath,
  annualTable,
} from "@/utils/seo/farm-costs";
import { SEO_PAGES, SEO_PAGE_PATHS, seoPageToMarkdown } from "@/utils/seo";
import { SEO_PAGE_META } from "@/utils/seo/meta";
import { buildSeoFaqJsonLd } from "@/utils/seo/static-props";
const site = "https://self-sown.com";
it("reconciles 36 first and renewal examples independently in cents", () => {
  expect(platforms).toHaveLength(12);
  expect(annualTable(platforms).rows).toHaveLength(12);
  for (const sales of volumes) {
    const orders = sales / 50,
      card = orders * 175;
    const yearly = {
      free: card,
      home: 12000 + card,
      barn:
        118800 +
        3564 +
        6000 +
        sales * (sales === 25000 ? 3 : sales === 100000 ? 2 : 1) +
        card,
      local: 104400 + card,
      grown: card + sales * 2,
      nearby: 0,
      square: orders * 195,
      shopify: 34800 + card,
      hot: orders * 184,
      graze: 106800,
      cartel: 18000 + card,
      etsy: orders * 520,
    };
    for (const key of platforms) {
      const c = farmCost(key, sales);
      expect(c.renewal).toBe(yearly[key]);
      expect(c.first).toBe(yearly[key] + (key === "barn" ? 41097 : 0));
      expect(c.buyer).toBe(
        orders * (key === "hot" ? 305 : key === "nearby" ? 150 : 0)
      );
      expect(c.processing === null).toBe(["graze", "nearby"].includes(key));
      expect(c.setup === null).toBe(["graze", "etsy"].includes(key));
    }
  }
});
it.each([
  "/pricing",
  researchPath,
  "/vs/homegrown",
  "/vs/castiron",
  "/alternatives/castiron",
  "/best/cottage-bakery-sourdough-preorders",
  "/vs/barn2door",
  "/vs/local-line",
  "/alternatives/barn2door",
  "/alternatives/local-line",
])("keeps the visible and machine versions aligned: %s", (path) => {
  const page = SEO_PAGES[path]!;
  const md = seoPageToMarkdown(page, site);
  expect(SEO_PAGE_PATHS.filter((p) => p === path)).toHaveLength(1);
  expect(SEO_PAGE_META[path]).toEqual({
    title: page.metaTitle,
    description: page.metaDescription,
  });
  expect(page.disclosure).toContain("Self-sown LLC");
  expect(md).toContain(page.h1);
  expect(md).toContain("flow=seller");
  page.faq.forEach((f, i) => {
    expect(md).toContain(f.a);
    expect(buildSeoFaqJsonLd(page)).toHaveProperty(
      `mainEntity.${i}.acceptedAnswer.text`,
      f.a
    );
  });
  if (/barn2door|local-line|research|pricing/.test(path))
    for (const volume of volumes)
      expect(md).toContain("$" + volume.toLocaleString("en-US") + " sales");
  else
    for (const file of ["llms.txt", "llms-full.txt"])
      expect(readFileSync("public/" + file, "utf8")).toContain(site + path);
});
