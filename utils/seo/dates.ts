// Content dates for public marketing, guide, and comparison URLs.
// Sitemap <lastmod>, visible "Updated" lines, and JSON-LD datePublished /
// dateModified all read from this registry. Dates are content dates, never
// the build or request time.

export interface PageDates {
  datePublished: string;
  dateModified: string;
}

const TODAY = "2026-12-29";

/** First publication and last intentional content change, keyed by path. */
export const PAGE_DATES: Record<string, PageDates> = {
  "/": { datePublished: "2023-10-04", dateModified: TODAY },
  "/marketplace": { datePublished: "2023-10-04", dateModified: "2026-12-24" },
  "/map": { datePublished: "2026-12-30", dateModified: "2026-12-30" },
  "/vendor-guide": { datePublished: "2026-10-25", dateModified: "2026-12-28" },
  "/about": { datePublished: "2026-03-19", dateModified: "2026-12-26" },
  "/manifesto": { datePublished: "2026-09-10", dateModified: "2026-12-29" },
  "/contact": { datePublished: "2026-03-19", dateModified: "2026-12-29" },
  "/faq": { datePublished: "2025-01-29", dateModified: "2026-12-29" },
  "/sprout": { datePublished: "2026-12-28", dateModified: "2026-12-28" },
  "/developers": { datePublished: "2026-08-23", dateModified: "2026-12-29" },
  "/tools/farm-fee-calculator": {
    datePublished: "2026-12-29",
    dateModified: "2026-12-29",
  },
  "/tap-to-pay": { datePublished: "2026-11-02", dateModified: "2026-12-29" },
  "/terms": { datePublished: "2025-04-25", dateModified: "2026-12-29" },
  "/privacy": { datePublished: "2025-04-25", dateModified: "2026-12-29" },
  "/communities": { datePublished: "2025-09-24", dateModified: "2026-12-26" },
  "/pricing": { datePublished: "2026-12-22", dateModified: TODAY },
  "/research/farm-ecommerce-cost-teardown-2026": {
    datePublished: "2026-12-22",
    dateModified: TODAY,
  },
  "/vs": { datePublished: "2026-10-02", dateModified: TODAY },
  "/alternatives": { datePublished: "2026-10-02", dateModified: TODAY },
  "/best": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/shopify": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/etsy": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/barn2door": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/square-online": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/local-line": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/grazecart": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/facebook-marketplace": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/vs/beefmaps": { datePublished: "2026-10-02", dateModified: TODAY },
  "/vs/castiron": { datePublished: "2026-12-22", dateModified: TODAY },
  "/vs/homegrown": { datePublished: "2026-12-22", dateModified: TODAY },
  "/vs/grownby": { datePublished: "2026-12-18", dateModified: TODAY },
  "/vs/locally-grown": { datePublished: "2026-12-18", dateModified: TODAY },
  "/alternatives/shopify": { datePublished: "2026-10-02", dateModified: TODAY },
  "/alternatives/etsy": {
    datePublished: "2026-10-02",
    dateModified: "2026-12-26",
  },
  "/alternatives/barn2door": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/alternatives/square-online": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/alternatives/local-line": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/alternatives/grazecart": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/alternatives/facebook-marketplace": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/alternatives/beefmaps": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/alternatives/castiron": {
    datePublished: "2026-12-22",
    dateModified: "2026-12-22",
  },
  "/best/online-marketplace-for-farmers": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/ecommerce-platform-for-homesteaders": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/platform-for-beef-ranches": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/online-store-for-farmers-market-vendors": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/platform-for-selling-honey-preserves": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/ecommerce-for-raw-milk-dairies": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/marketplace-for-handmade-soap-candles": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/platform-for-selling-eggs-produce": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/marketplace-for-wool-fiber": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/online-store-for-flower-farms": {
    datePublished: "2026-10-02",
    dateModified: TODAY,
  },
  "/best/free-farm-ecommerce-platform": {
    datePublished: "2026-12-18",
    dateModified: TODAY,
  },
  "/best/cottage-bakery-sourdough-preorders": {
    datePublished: "2026-12-22",
    dateModified: TODAY,
  },
};

export function getPageDates(path: string): PageDates | null {
  return PAGE_DATES[path] ?? null;
}

export function sitemapLastmod(path: string): string | undefined {
  return PAGE_DATES[path]?.dateModified;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Human date for the visible Updated line, e.g. December 29, 2026. */
export function formatPageDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return isoDate;
  return `${month} ${Number(match[3])}, ${match[1]}`;
}
