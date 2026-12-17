import {
  duplicateStallSection,
  applyStallTemplate,
  STALL_TEMPLATES,
} from "../stall-templates";
import { parseSellerShopProfileEvent } from "../seller";
import { sanitizeStorefrontConfigLinks } from "../storefront-links";
import type { StorefrontConfig } from "../storefront";
const brand = {
  name: "Birch",
  about: "Our farm",
  banner: "https://example.com/banner.jpg",
  picture: "https://example.com/logo.png",
};
function roundTrip(config: StorefrontConfig) {
  const storefront = sanitizeStorefrontConfigLinks(config);
  return parseSellerShopProfileEvent({
    kind: 30019,
    id: "id",
    pubkey: "a".repeat(64),
    created_at: 1,
    tags: [],
    content: JSON.stringify({
      name: brand.name,
      about: brand.about,
      ui: {},
      merchants: [],
      storefront,
    }),
  })!.content.storefront!;
}
const original: StorefrontConfig = {
  shopSlug: "birch",
  sections: [
    { type: "hero", id: "custom", heading: "Own heading", enabled: false },
  ],
  landingPageMode: "product",
  landingProductDTag: "jam",
  pages: [
    {
      id: "1",
      slug: "events",
      title: "Events",
      sections: [{ type: "text", id: "visit", body: "Saturday" }],
    },
  ],
  acceptBitcoin: false,
  acceptsEscrow: true,
  productPageDefaults: [{ type: "product_gallery", id: "gallery" }],
};
test("legacy profile keeps its exact design without any defaults injected", () => {
  expect(roundTrip(original)).toEqual(original);
});
test.each(STALL_TEMPLATES)(
  "$name expands into portable editable sections",
  (theme) => {
    const config = applyStallTemplate(original, brand, theme, theme, "home");
    expect(config.landingPageMode).toBeUndefined();
    expect(config.landingProductDTag).toBeUndefined();
    expect(config.sections![0]).toMatchObject({
      type: "hero",
      image: brand.banner,
      heading: brand.name,
    });
    expect(config.sections!.filter((s) => s.type === "products")).toHaveLength(
      1
    );
    expect(new Set(config.sections!.map((s) => s.id)).size).toBe(
      config.sections!.length
    );
    expect(config).toMatchObject({
      pages: original.pages,
      productPageDefaults: original.productPageDefaults,
      acceptBitcoin: false,
      acceptsEscrow: true,
      shopSlug: "birch",
    });
    expect(roundTrip(config)).toEqual(config);
    expect(roundTrip(roundTrip(config))).toEqual(config);
    const fallback = {
      ...config,
      sections: config.sections!.map(
        ({
          gridDensity: _density,
          sectionFrame: _frame,
          heroAlign: _align,
          heroHeight: _height,
          sectionSpacing: _spacing,
          productSort: _sort,
          ...section
        }) => section
      ),
    };
    expect(roundTrip(fallback).sections?.map((s) => s.type)).toEqual(
      config.sections!.map((s) => s.type)
    );
  }
);
test("style and palette never replace content or uploaded fonts", () => {
  const old = {
    ...original,
    customFontHeadingUrl: "https://example.com/custom.woff2",
    fontBody: "Lato",
  };
  const theme = STALL_TEMPLATES[0]!;
  const palette = STALL_TEMPLATES[1]!;
  const changed = applyStallTemplate(old, brand, theme, palette, "palette");
  expect(changed).toMatchObject(old);
  expect(changed.colorScheme?.primary).toBe(palette.palette[0]);
  const styled = applyStallTemplate(old, brand, theme, palette, "style");
  expect(styled).toMatchObject(original);
  expect(styled.customFontHeadingUrl).toBe(old.customFontHeadingUrl);
  expect(styled.fontHeading).toBeUndefined();
  expect(old.fontBody).toBe("Lato");
});
test("new controls survive homepage, custom and journal saves, invalid values do not", () => {
  const sections = [
    {
      id: "a",
      type: "products",
      deviceVisibility: "desktop",
      sectionFrame: "elevated",
      sectionSpacing: "tight",
      gridDensity: "compact",
      productSort: "alphabetical",
      productCategory: "Produce",
    },
    { id: "b", type: "hero", heroHeight: "tall", heroAlign: "right" },
  ] as const;
  const config = {
    sections: [...sections],
    pages: [
      {
        id: "custom",
        title: "Custom",
        slug: "custom",
        sections: [...sections],
      },
    ],
    blogPage: { sections: [...sections] },
    showBlogPage: true,
  };
  expect(roundTrip(config)).toEqual(config);
  expect(
    roundTrip({
      sections: [
        {
          id: "a",
          type: "products",
          deviceVisibility: "never",
          sectionFrame: "xyz",
          productCategory: "a".repeat(121),
        },
      ],
    } as unknown as StorefrontConfig).sections
  ).toEqual([{ id: "a", type: "products" }]);
});
test("duplicate keeps manual pins and nested settings independent", () => {
  const sections = duplicateStallSection(
    [
      {
        id: "design-copy-1",
        type: "products",
        productIds: ["a", "b"],
        heroProductId: "b",
        productCategory: "fruit",
      },
    ],
    0
  );
  expect(sections[1]!.id).not.toBe(sections[0]!.id);
  expect(sections[1]!.productIds).not.toBe(sections[0]!.productIds);
  expect(roundTrip({ sections }).sections).toEqual(sections);
});
