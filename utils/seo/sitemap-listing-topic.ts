// Self-sown's sitemap advertises local food and artisan goods. Listings
// tagged as software, digital services, tech help, or pet gifts still appear
// in the marketplace, but are left out of the sitemap so search engines don't
// read the site as a software-services or pet-products store. Owner decision
// (Dec 2026).
const OFF_TOPIC_CATEGORY_TAGS = new Set([
  "ai",
  "ai-agents",
  "bitcoin",
  "business-tools",
  "cashu",
  "change-orders",
  "code-review",
  "coding",
  "consulting",
  "contractor",
  "data",
  "debugging",
  "digital",
  "digital-download",
  "download",
  "ecommerce",
  "estimating",
  "freelance",
  "job-costing",
  "marketing",
  "printable",
  "printables",
  "nostr",
  "pet-gifts",
  "project-management",
  "research",
  "roas",
  "service",
  "services",
  "software",
  "spreadsheet",
  "writing",
]);

/** True when a listing carries a category tag outside local food and goods. */
export function isOffTopicListingForSitemap(tags: unknown): boolean {
  if (!Array.isArray(tags)) return false;
  return tags.some(
    (tag) =>
      Array.isArray(tag) &&
      tag[0] === "t" &&
      typeof tag[1] === "string" &&
      OFF_TOPIC_CATEGORY_TAGS.has(tag[1].trim().toLowerCase())
  );
}
