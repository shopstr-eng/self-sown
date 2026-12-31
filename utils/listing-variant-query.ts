import type { ProductData } from "@/utils/parsers/product-parser-functions";

export type ListingQueryValue = string | string[] | undefined;

export interface ListingVariantSelection {
  size?: string;
  volume?: string;
  weight?: string;
  variant?: string;
}

function firstQueryValue(value: ListingQueryValue): string {
  if (Array.isArray(value)) return (value[0] || "").trim();
  return (value || "").trim();
}

function matchOption(
  options: string[] | undefined,
  value: string
): string | undefined {
  if (!value || !options?.length) return undefined;
  return options.find((option) => option === value);
}

function selectionFromDimension(
  dimension: string,
  value: string,
  product: Pick<ProductData, "sizes" | "volumes" | "weights" | "variants">
): ListingVariantSelection | null {
  if (dimension === "size") {
    const size = matchOption(product.sizes, value);
    return size ? { size } : null;
  }
  if (dimension === "volume") {
    const volume = matchOption(product.volumes, value);
    return volume ? { volume } : null;
  }
  if (dimension === "weight") {
    const weight = matchOption(product.weights, value);
    return weight ? { weight } : null;
  }
  if (dimension === "variant") {
    const variant = matchOption(product.variants, value);
    return variant ? { variant } : null;
  }
  return null;
}

function selectionFromBareValue(
  value: string,
  product: Pick<ProductData, "sizes" | "volumes" | "weights" | "variants">
): ListingVariantSelection | null {
  return (
    selectionFromDimension("volume", value, product) ||
    selectionFromDimension("weight", value, product) ||
    selectionFromDimension("size", value, product) ||
    selectionFromDimension("variant", value, product)
  );
}

/** Read `?variant=<key>` or `?size=` / `?volume=` / `?weight=` from a listing URL. */
export function listingSelectionFromQuery(
  query: {
    variant?: ListingQueryValue;
    size?: ListingQueryValue;
    volume?: ListingQueryValue;
    weight?: ListingQueryValue;
  },
  product: Pick<ProductData, "sizes" | "volumes" | "weights" | "variants">
): ListingVariantSelection | null {
  const variantKey = firstQueryValue(query.variant);
  if (variantKey) {
    const colon = variantKey.indexOf(":");
    if (colon > 0) {
      return selectionFromDimension(
        variantKey.slice(0, colon),
        variantKey.slice(colon + 1),
        product
      );
    }
    return selectionFromBareValue(variantKey, product);
  }

  const volume = matchOption(product.volumes, firstQueryValue(query.volume));
  if (volume) return { volume };
  const weight = matchOption(product.weights, firstQueryValue(query.weight));
  if (weight) return { weight };
  const size = matchOption(product.sizes, firstQueryValue(query.size));
  if (size) return { size };
  return null;
}

export function listingPathWithQuery(path: string, asPath: string): string {
  const queryIndex = asPath.indexOf("?");
  if (queryIndex < 0) return path;
  return `${path}${asPath.slice(queryIndex)}`;
}

export function merchantVariantListingUrl(
  baseUrl: string,
  variantId: string
): string {
  const url = new URL(baseUrl, "https://self-sown.com");
  url.searchParams.set("variant", variantId);
  if (/^https?:\/\//i.test(baseUrl)) return url.toString();
  return `${url.pathname}${url.search}`;
}
