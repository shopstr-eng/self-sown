import {
  FARM_MAP_PRODUCTS,
  type FarmMapProduct,
  isFarmMapProduct,
} from "@self-sown/domain";

const PRODUCT_ALIASES: Record<string, FarmMapProduct> = {
  dairy: "dairy",
  milk: "dairy",
  cheese: "dairy",
  cream: "dairy",
  butter: "dairy",
  yogurt: "dairy",
  "raw milk": "dairy",
  "raw-milk": "dairy",
  egg: "eggs",
  eggs: "eggs",
  beef: "beef",
  cattle: "beef",
  pork: "pork",
  hog: "pork",
  poultry: "poultry",
  chicken: "poultry",
  turkey: "poultry",
  duck: "poultry",
  produce: "produce",
  vegetable: "produce",
  vegetables: "produce",
  fruit: "produce",
  fruits: "produce",
  honey: "honey",
  flower: "flowers",
  flowers: "flowers",
};

export function mapProductTaxonomy(values: string[]): FarmMapProduct[] {
  const mapped = new Set<FarmMapProduct>();
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key) continue;
    if (isFarmMapProduct(key)) {
      mapped.add(key);
      continue;
    }
    const alias = PRODUCT_ALIASES[key];
    if (alias) {
      mapped.add(alias);
      continue;
    }
    for (const [needle, product] of Object.entries(PRODUCT_ALIASES)) {
      if (key.includes(needle)) mapped.add(product);
    }
  }
  if (mapped.size === 0 && values.some((value) => value.trim())) {
    mapped.add("other");
  }
  return FARM_MAP_PRODUCTS.filter((product) => mapped.has(product));
}

export function listingHasRawMilk(
  values: string[],
  flagged?: boolean
): boolean {
  if (flagged) return true;
  return values.some((value) => /raw[\s-]?milk/i.test(value));
}
