import { nip19 } from "nostr-tools";
import locationSelection from "../../public/locationSelection.json";
import { ProductData } from "./product-parser-functions";

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const usStates = new Set(
  locationSelection.states.map(({ state }) => state.toLowerCase())
);

/**
 * Checks if a product satisfies the category filter.
 * @param productData - The product to check.
 * @param selectedCategories - Set of selected category names.
 * @returns boolean
 */
export const productSatisfiesCategoryFilter = (
  productData: ProductData,
  selectedCategories: Set<string>
) => {
  if (selectedCategories.size === 0) return true;
  return Array.from(selectedCategories).some((selectedCategory) => {
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- The dynamic pattern is escaped or built from a validated constant.
    const re = new RegExp(escapeRegExp(selectedCategory), "gi");
    return productData?.categories?.some((category) => {
      const match = category.match(re);
      return match && match.length > 0;
    });
  });
};

/**
 * Checks if a product satisfies the location filter.
 * @param productData - The product to check.
 * @param selectedLocation - The selected location string.
 * @returns boolean
 */
export const productSatisfiesLocationFilter = (
  productData: ProductData,
  selectedLocation: string
) => {
  if (!selectedLocation || productData.location === selectedLocation)
    return true;

  const selectedCountry = selectedLocation.trim().toLowerCase();
  if (
    selectedCountry === "united states" ||
    selectedCountry === "united states of america"
  ) {
    return usStates.has(productData.location.trim().toLowerCase());
  }

  return false;
};

/**
 * Checks if a product satisfies the search filter.
 * Supports Nip-19 addresses (naddr1, npub1) and text-based search in title/summary.
 * Also supports numeric price matching.
 * @param productData - The product to check.
 * @param selectedSearch - The search query string.
 * @returns boolean
 */
export const productSatisfiesSearchFilter = (
  productData: ProductData,
  selectedSearch: string
) => {
  const normalizedSearch = selectedSearch.trim();

  if (!normalizedSearch) return true;
  if (!productData.title) return false;

  // Handle Nip-19 naddr search
  if (normalizedSearch.includes("naddr1")) {
    try {
      const parsedNaddr = nip19.decode(normalizedSearch);
      if (parsedNaddr.type === "naddr") {
        return (
          productData.d === parsedNaddr.data.identifier &&
          productData.pubkey === parsedNaddr.data.pubkey
        );
      }
      return false;
    } catch {
      return false;
    }
  }

  // Handle Nip-19 npub search
  if (normalizedSearch.includes("npub1")) {
    try {
      const parsedNpub = nip19.decode(normalizedSearch);
      if (parsedNpub.type === "npub") {
        return parsedNpub.data === productData.pubkey;
      }
      return false;
    } catch {
      return false;
    }
  }

  try {
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- The dynamic pattern is escaped or built from a validated constant.
    const re = new RegExp(escapeRegExp(normalizedSearch), "i");

    // Match in title
    const titleMatch = productData.title.match(re);
    if (titleMatch && titleMatch.length > 0) return true;

    // Match in summary
    if (productData.summary) {
      const summaryMatch = productData.summary.match(re);
      if (summaryMatch && summaryMatch.length > 0) return true;
    }

    // Match numeric price
    const numericSearch = parseFloat(normalizedSearch);
    if (!isNaN(numericSearch) && productData.price === numericSearch) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
};

/**
 * Checks if a product has a valid price (>= 1 in its currency).
 * Products with a price below 1 are considered invalid and hidden.
 * @param productData - The product to check.
 * @returns boolean
 */
export const productSatisfiesPriceFilter = (productData: ProductData) => {
  return Number(productData.price) >= 1;
};

// Shared by the marketplace grid and Sprout's public catalog. The owner
// exception is for the signed-in grid viewer only, never a public search.
export function isMarketplaceListing(
  product: ProductData,
  sellers: ReadonlySet<string> | null,
  viewer?: string | null
): boolean {
  return (
    productSatisfiesPriceFilter(product) &&
    !!product.currency &&
    product.images.length > 0 &&
    !product.contentWarning &&
    (viewer === product.pubkey || !!sellers?.has(product.pubkey))
  );
}

/**
 * Orchestrates all individual filters for a product.
 */
export const productSatisfiesAllFilters = (
  productData: ProductData,
  filters: {
    selectedCategories: Set<string>;
    selectedLocation: string;
    selectedSearch: string;
  }
) => {
  return (
    productSatisfiesPriceFilter(productData) &&
    productSatisfiesCategoryFilter(productData, filters.selectedCategories) &&
    productSatisfiesLocationFilter(productData, filters.selectedLocation) &&
    productSatisfiesSearchFilter(productData, filters.selectedSearch)
  );
};
