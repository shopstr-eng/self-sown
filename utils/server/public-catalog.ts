import {
  fetchAllProductsPageFromDb,
  fetchProductsByPubkeyPageFromDb,
  getAuthedSellerPubkeys,
} from "@/utils/db/db-service";
import parseTags from "@/utils/parsers/product-parser-functions";
import { isMarketplaceListing } from "@/utils/parsers/product-filter-helpers";
import type { NostrEvent } from "@/utils/types/types";

const PAGE_SIZE = 500;

async function collectPages(
  fetchPage: (
    limit: number,
    offset: number
  ) => Promise<{ events: NostrEvent[]; nextOffset: number | null }>
): Promise<NostrEvent[]> {
  const events: NostrEvent[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page = await fetchPage(PAGE_SIZE, offset);
    events.push(...page.events);
    offset = page.nextOffset;
  }
  return events;
}

/**
 * Public marketplace catalog: every live listing a shopper can see on
 * /marketplace. Pages past the default 500-row fetch, keeps only sellers who
 * have entered the listing password, and applies the same price/image/content
 * warning gates as the marketplace grid. Fail closed if the allowlist lookup
 * fails.
 */
export async function fetchMarketplaceCatalogEvents(): Promise<NostrEvent[]> {
  const sellers = new Set(await getAuthedSellerPubkeys());
  const events = await collectPages(fetchAllProductsPageFromDb);
  return events.filter((event) => {
    try {
      const product = parseTags(event);
      return !!product && isMarketplaceListing(product, sellers);
    } catch {
      return false;
    }
  });
}

/** Every published listing for one seller, paging past the default fetch cap. */
export async function fetchSellerCatalogEvents(
  pubkey: string
): Promise<NostrEvent[]> {
  return collectPages((limit, offset) =>
    fetchProductsByPubkeyPageFromDb(pubkey, limit, offset)
  );
}
