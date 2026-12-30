import {
  FARM_MAP_PRODUCTS,
  FARM_MAP_PRODUCT_LABELS,
  type FarmMapProduct,
} from "@self-sown/domain";
import type { FarmMapUrlFilters } from "@/utils/farm-map/url-filters";
import { joinClassNames } from "@/utils/class-names";

export default function FarmFilters({
  filters,
  onChange,
}: {
  filters: FarmMapUrlFilters;
  onChange: (next: Partial<FarmMapUrlFilters>) => void;
}) {
  const toggleProduct = (product: FarmMapProduct) => {
    const next = filters.product.includes(product)
      ? filters.product.filter((item) => item !== product)
      : [...filters.product, product];
    onChange({ product: next });
  };

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="sr-only">Search farms or products</span>
        <input
          value={filters.q}
          onChange={(event) => onChange({ q: event.target.value })}
          placeholder="Search farms or products"
          className="w-full rounded-md border-2 border-black bg-white px-3 py-2 text-black"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {FARM_MAP_PRODUCTS.map((product) => {
          const active = filters.product.includes(product);
          return (
            <button
              key={product}
              type="button"
              onClick={() => toggleProduct(product)}
              className={joinClassNames(
                "rounded-md border-2 border-black px-3 py-1.5 text-sm font-semibold",
                active ? "bg-primary-yellow text-black" : "bg-white text-black"
              )}
            >
              {FARM_MAP_PRODUCT_LABELS[product]}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onChange({ raw: !filters.raw })}
          className={joinClassNames(
            "rounded-md border-2 border-black px-3 py-1.5 text-sm font-semibold",
            filters.raw ? "bg-primary-yellow text-black" : "bg-white text-black"
          )}
        >
          Raw milk
        </button>
        <button
          type="button"
          onClick={() => onChange({ regen: !filters.regen })}
          className={joinClassNames(
            "rounded-md border-2 border-black px-3 py-1.5 text-sm font-semibold",
            filters.regen
              ? "bg-primary-yellow text-black"
              : "bg-white text-black"
          )}
        >
          Regenerative
        </button>
        <button
          type="button"
          onClick={() => onChange({ selfsown: !filters.selfsown })}
          className={joinClassNames(
            "rounded-md border-2 border-black px-3 py-1.5 text-sm font-semibold",
            filters.selfsown
              ? "bg-primary-yellow text-black"
              : "bg-white text-black"
          )}
        >
          Self-sown sellers
        </button>
      </div>
    </div>
  );
}
