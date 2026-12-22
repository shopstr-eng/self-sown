// ponytail: keep this specifically named thin profile out until its public
// description or listings provide enough server-rendered content.
const NOINDEX_MARKETPLACE_SLUGS = new Set(["naughtygoatco"]);

export function isThinSellerMarketplaceSlug(slug: string): boolean {
  return NOINDEX_MARKETPLACE_SLUGS.has(slug);
}
