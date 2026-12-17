/** @jest-environment jsdom */
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import TemplateGallery from "@/components/settings/storefront/template-gallery";
import { collectionProducts } from "@/components/storefront/sections/section-products";
import type { ProductData } from "@/utils/parsers/product-parser-functions";
import type { StorefrontConfig } from "@self-sown/domain";
import SectionHero from "@/components/storefront/sections/section-hero";
jest.mock("@/components/storefront/storefront-product-grid", () => () => null);
const brand = { name: "Spring", about: "Farm", banner: "", picture: "" };
const initial: StorefrontConfig = {
  sections: [{ id: "personal", type: "hero", heading: "Legacy" }],
  landingPageMode: "product",
  landingProductDTag: "berry",
};
function Harness() {
  const [draft, set] = useState(initial);
  return (
    <>
      <TemplateGallery
        draft={draft}
        brand={brand}
        onChange={(next) =>
          set({
            ...next,
            landingPageMode: next.landingPageMode ?? "default",
            landingProductDTag: next.landingProductDTag ?? "",
          })
        }
      />
      <output data-testid="draft">{JSON.stringify(draft)}</output>
    </>
  );
}
const draft = () => JSON.parse(screen.getByTestId("draft").textContent!);
const press = (text: string) => fireEvent.click(screen.getByText(text));
test("browsing, canceling, applying and undoing a new homepage", () => {
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
  render(<Harness />);
  press("Template gallery · 12 designs");
  press("Studio");
  press("Kiln");
  press("New homepage");
  press("Apply to draft");
  expect(draft()).toEqual(initial);
  confirm.mockReturnValue(true);
  press("Apply to draft");
  expect(draft().sections[0].heroAlign).toBe("right");
  expect(draft().landingPageMode).toBe("default");
  press("Undo template");
  expect(draft()).toEqual(initial);
  confirm.mockRestore();
});
test("default application keeps existing sections and product landing", () => {
  render(<Harness />);
  press("Template gallery · 12 designs");
  press("Apply to draft");
  expect(draft()).toMatchObject(initial);
  expect(draft().fontHeading).toBe("Merriweather");
});
test("collection filter tracks listing events without mutating the old order", () => {
  const products = [
    { title: "Pear", categories: ["Fruit"], createdAt: 1 },
    { title: "Jam", categories: ["Pantry"], createdAt: 3 },
    { title: "Apple", categories: ["fruit"], createdAt: 2 },
  ] as ProductData[];
  const section = { id: "shop", type: "products" } as const;
  expect(collectionProducts(products, section)).toBe(products);
  expect(
    collectionProducts(products, {
      ...section,
      productCategory: " FRUIT ",
      productSort: "newest",
    }).map((p) => p.title)
  ).toEqual(["Apple", "Pear"]);
  expect(products[0]!.title).toBe("Pear");
});
test("legacy hero remains centered and has no new inline layout", () => {
  const props = {
    colors: {
      primary: "#eee",
      secondary: "#333",
      accent: "#777",
      background: "#fff",
      text: "#000",
    },
    shopName: "Test",
    section: initial.sections![0]!,
  };
  const { container, rerender } = render(<SectionHero {...props} />);
  const box = () => container.querySelector(".items-center")!;
  expect(box().getAttribute("style")).toBeNull();
  rerender(
    <SectionHero
      {...props}
      section={{ ...props.section, heroHeight: "screen", heroAlign: "right" }}
    />
  );
  expect(box().getAttribute("style")).toContain("text-align: right");
});
