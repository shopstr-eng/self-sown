import { StorefrontSection, StorefrontColorScheme } from "@/utils/types/types";
import StorefrontProductGrid from "../storefront-product-grid";
import { ProductData } from "@/utils/parsers/product-parser-functions";
import FormattedText from "../formatted-text";
import SectionElementFlow, {
  headingClassName,
  bodyClassName,
  needsHiddenSectionHeading,
} from "./section-elements";

interface SectionProductsProps {
  section: StorefrontSection;
  colors: StorefrontColorScheme;
  products: ProductData[];
  isPreview?: boolean;
  previewDevice?: "desktop" | "tablet" | "mobile";
  shopSlug?: string;
}

export function collectionProducts(
  products: ProductData[],
  section: StorefrontSection
) {
  const category =
    typeof section.productCategory === "string"
      ? section.productCategory.trim().toLowerCase()
      : "";
  const matches = category
    ? products.filter((p) =>
        p.categories?.some(
          (c) => typeof c === "string" && c.trim().toLowerCase() === category
        )
      )
    : products;
  switch (section.productSort) {
    case "newest":
      return [...matches].sort((a, b) => b.createdAt - a.createdAt);
    case "oldest":
      return [...matches].sort((a, b) => a.createdAt - b.createdAt);
    case "alphabetical":
      return [...matches].sort((a, b) =>
        String(a.title).localeCompare(String(b.title), "en")
      );
    default:
      return matches;
  }
}
function applyProductOrder(
  products: ProductData[],
  productIds?: string[],
  heroProductId?: string,
  layout?: string
): ProductData[] {
  let ordered = products;
  if (productIds && productIds.length > 0) {
    const idMap = new Map(products.map((p) => [p.id, p]));
    const result: ProductData[] = [];
    for (const id of productIds) {
      const p = idMap.get(id);
      if (p) result.push(p);
    }
    for (const p of products) {
      if (!productIds.includes(p.id)) result.push(p);
    }
    ordered = result;
  }
  if (layout === "featured" && heroProductId) {
    const heroIdx = ordered.findIndex((p) => p.id === heroProductId);
    if (heroIdx > 0) {
      const copy = [...ordered];
      const [hero] = copy.splice(heroIdx, 1);
      copy.unshift(hero!);
      return copy;
    }
  }
  return ordered;
}

export default function SectionProducts({
  section,
  colors,
  products,
  isPreview,
  previewDevice,
  shopSlug,
}: SectionProductsProps) {
  const layout = section.productLayout || "grid";
  const limit = section.productLimit;
  const orderedProducts = applyProductOrder(
    collectionProducts(products, section),
    section.productIds,
    section.heroProductId,
    layout
  );
  const displayProducts = limit
    ? orderedProducts.slice(0, limit)
    : orderedProducts;

  return (
    <div
      className="mx-auto box-border w-full max-w-6xl min-w-0 px-3 py-16 sm:px-4 md:px-6"
      style={{ maxWidth: "100vw" }}
    >
      <SectionElementFlow
        section={section}
        colors={colors}
        slots={{
          heading: section.heading && (
            <h2
              className={`font-heading mb-4 max-w-full min-w-0 ${headingClassName(
                section,
                "text-2xl",
                "sm:text-3xl"
              )} break-words`}
              style={{
                color: "var(--sf-text)",
                overflowWrap: "anywhere",
                wordBreak: "break-word",
              }}
            >
              {section.heading}
            </h2>
          ),
          subheading: section.subheading && (
            <p
              className={`font-body mb-8 max-w-full min-w-0 ${bodyClassName(
                section,
                "text-base",
                "sm:text-lg"
              )} break-words opacity-70`}
              style={{
                overflowWrap: "anywhere",
                wordBreak: "break-word",
              }}
            >
              {section.subheading}
            </p>
          ),
          content: (
            <>
              {/* Product cards render h3 titles; keep an h2 ahead of them
                  when the visible heading is blank or ordered after the
                  items. Lives in the content slot so a seller's saved
                  elementOrder can't place it after the items. */}
              {needsHiddenSectionHeading(section) && (
                <h2 className="sr-only">Products</h2>
              )}
              {isPreview ? (
                <PreviewProductGridInline
                  previewDevice={previewDevice}
                  gridDensity={section.gridDensity}
                  products={displayProducts}
                  layout={layout}
                  colors={colors}
                />
              ) : (
                <StorefrontProductGrid
                  gridDensity={section.gridDensity}
                  products={displayProducts}
                  layout={layout}
                  colors={colors}
                  shopSlug={shopSlug}
                />
              )}
            </>
          ),
        }}
      />
    </div>
  );
}

function PreviewProductGridInline({
  previewDevice,
  gridDensity,
  products,
  layout,
  colors,
}: {
  previewDevice?: SectionProductsProps["previewDevice"];
  gridDensity?: StorefrontSection["gridDensity"];
  products: ProductData[];
  layout: "grid" | "list" | "featured";
  colors: StorefrontColorScheme;
}) {
  const featuredProduct =
    layout === "featured" && products.length > 0 ? products[0] : null;
  const remaining = layout === "featured" ? products.slice(1) : products;

  return (
    <div id="products">
      {layout === "featured" && featuredProduct && (
        <div
          className="mb-8 overflow-hidden rounded-xl border-2"
          style={{ borderColor: colors.primary + "33" }}
        >
          <div className="md:flex">
            {featuredProduct.images?.[0] && (
              <div className="md:w-1/2">
                <img
                  src={featuredProduct.images[0]}
                  alt={featuredProduct.title}
                  className="h-64 w-full object-cover md:h-full"
                  fetchPriority="high"
                />
              </div>
            )}
            <div className="flex flex-col justify-center p-8 md:w-1/2">
              <span
                className="mb-2 text-sm font-semibold tracking-wider uppercase"
                style={{ color: colors.accent }}
              >
                Featured
              </span>
              <h2 className="font-heading text-2xl font-bold md:text-3xl">
                {featuredProduct.title}
              </h2>
              <FormattedText
                as="p"
                text={featuredProduct.summary || ""}
                className="font-body mt-3 whitespace-pre-line opacity-70"
              />
              <div className="mt-4">
                <span
                  className="text-2xl font-bold"
                  style={{ color: colors.accent }}
                >
                  ${featuredProduct.price}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
      {remaining.length > 0 && (
        <div
          className={
            layout === "list"
              ? "mx-auto max-w-3xl space-y-4"
              : gridDensity === "roomy"
                ? previewDevice
                  ? previewDevice === "mobile"
                    ? "grid grid-cols-1 gap-8"
                    : "grid grid-cols-2 gap-8"
                  : "grid grid-cols-1 gap-8 md:grid-cols-2"
                : gridDensity === "compact"
                  ? previewDevice
                    ? previewDevice === "mobile"
                      ? "grid grid-cols-2 gap-3"
                      : previewDevice === "tablet"
                        ? "grid grid-cols-3 gap-3"
                        : "grid grid-cols-4 gap-3"
                    : "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4"
                  : remaining.length === 1
                    ? "mx-auto grid max-w-xs grid-cols-1 gap-6"
                    : remaining.length === 2
                      ? "mx-auto grid max-w-2xl grid-cols-1 gap-6 sm:grid-cols-2"
                      : "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          }
        >
          {remaining.map((product) =>
            layout === "list" ? (
              <div
                key={product.id}
                className="flex gap-4 overflow-hidden rounded-xl border-2 p-4"
                style={{ borderColor: colors.primary + "22" }}
              >
                {product.images?.[0] && (
                  <img
                    src={product.images[0]}
                    alt={product.title}
                    className="h-24 w-24 shrink-0 rounded-lg object-cover"
                  />
                )}
                <div className="flex flex-1 flex-col justify-center">
                  <h3 className="font-heading text-base font-bold">
                    {product.title}
                  </h3>
                  <FormattedText
                    as="p"
                    text={product.summary || ""}
                    className="font-body mt-1 line-clamp-2 text-sm whitespace-pre-line opacity-60"
                  />
                  <span
                    className="mt-2 text-base font-bold"
                    style={{ color: colors.accent }}
                  >
                    ${product.price}
                  </span>
                </div>
              </div>
            ) : (
              <div
                key={product.id}
                className="overflow-hidden rounded-xl border-2 transition-shadow hover:shadow-lg"
                style={{ borderColor: colors.primary + "22" }}
              >
                {product.images?.[0] && (
                  <div className="aspect-square overflow-hidden">
                    <img
                      src={product.images[0]}
                      alt={product.title}
                      className="h-full w-full object-cover transition-transform hover:scale-105"
                    />
                  </div>
                )}
                <div className="p-4">
                  <h3 className="font-heading line-clamp-3 min-h-18 text-base font-bold">
                    {product.title}
                  </h3>
                  <FormattedText
                    as="p"
                    text={product.summary || ""}
                    className="font-body mt-1 line-clamp-2 min-h-10 text-sm whitespace-pre-line opacity-60"
                  />
                  <div className="mt-3 flex items-center justify-between">
                    <span
                      className="text-lg font-bold"
                      style={{ color: colors.accent }}
                    >
                      ${product.price}
                    </span>
                    {product.categories?.[0] && (
                      <span
                        className="rounded-full px-3 py-1 text-xs font-bold"
                        style={{
                          backgroundColor: colors.primary + "22",
                          color: colors.primary,
                        }}
                      >
                        {product.categories[0]}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
