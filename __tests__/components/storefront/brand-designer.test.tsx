/** @jest-environment jsdom */
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Brand from "@/components/storefront/sections/brand-sections";
import Hero from "@/components/storefront/sections/section-hero";
import Marquee from "@/components/storefront/sections/section-marquee";
import { designCss } from "@/components/storefront/design-styles";
import {
  FontPicker,
  ContrastWarning,
  TokenEditor,
  InsertPosition,
} from "@/components/settings/storefront/design-controls";
import {
  readableInk,
  contrastRatio,
  brandSectionError,
} from "@self-sown/domain";
const colors = {
  primary: "#ffcf12",
  secondary: "#152310",
  background: "#ffffff",
  text: "#222222",
  accent: "#408031",
};
test("announcement dismisses without hiding changed copy", () => {
  const props = {
    colors,
    section: {
      type: "announcement" as const,
      id: "top",
      heading: "Market day",
      dismissible: true,
    },
  };
  const { rerender } = render(<Brand {...props} />);
  fireEvent.click(screen.getByLabelText("Dismiss announcement"));
  expect(screen.queryByText("Market day")).toBeNull();
  rerender(
    <Brand {...props} section={{ ...props.section, heading: "New hours" }} />
  );
  expect(screen.getByText("New hours")).toBeVisible();
});
test("editorial CTA and collection links are scoped, ratio preserved", () => {
  const { rerender } = render(
    <Brand
      colors={colors}
      section={{
        id: "1",
        type: "editorial",
        imagePosition: "right",
        image: "https://example.org/a.jpg",
        ctaText: "Explore",
        ctaLink: "javascript:alert(1)",
      }}
    />
  );
  expect(screen.getByText("Explore")).toHaveAttribute("href", "#products");
  expect(screen.getByAltText("").parentElement).toHaveStyle({ order: 2 });
  rerender(
    <Brand
      colors={colors}
      shopPath="/stall/farm/shop"
      section={{
        id: "2",
        type: "collections",
        tileRatio: "4:5",
        tiles: [
          { category: "Fruit & veg", image: "https://example.org/p.jpg" },
        ],
      }}
    />
  );
  expect(screen.getByRole("link")).toHaveAttribute(
    "href",
    "/stall/farm/shop?category=Fruit%20%26%20veg"
  );
  expect(screen.getByAltText("").parentElement?.style.aspectRatio).toBe("4/5");
});
test("empty hero has no stock image or duplicate logo; explicit marquee overrides legacy fields", () => {
  const props = { shopName: "Farm", colors };
  const { rerender, container } = render(
    <Hero
      {...props}
      shopPicture="https://example.org/logo.jpg"
      section={{ type: "hero", id: "a" }}
    />
  );
  expect(container.querySelector("img")).toBeNull();
  const section = { id: "b", type: "marquee" as const, heading: "Old" };
  rerender(<Marquee {...props} section={section} />);
  expect(screen.getByRole("marquee")).toHaveAttribute("aria-label", "Old");
  rerender(
    <Marquee
      {...props}
      section={{ ...section, marqueeText: "New", marqueeTextColor: "#ffff00" }}
    />
  );
  expect(screen.getByRole("marquee")).toHaveAttribute("aria-label", "New");
  expect(screen.getByRole("marquee")).toHaveStyle({ color: "#ffff00" });
});
test("WCAG AA threshold and 1-click repair", () => {
  const fix = jest.fn();
  const { rerender } = render(
    <ContrastWarning bg="#fff" text="#777" fix={fix} />
  );
  fireEvent.click(screen.getByRole("button"));
  expect(fix).toHaveBeenCalledWith("#000000");
  rerender(<ContrastWarning bg="#fff" text="#767676" fix={fix} />);
  expect(screen.queryByRole("button")).toBeNull();
  for (const bg of ["#234", "#fff", "#777", "#facc15"])
    expect(contrastRatio(bg, readableInk(bg))).toBeGreaterThanOrEqual(4.5);
});
test("design overrides are optional, scoped and explicit false survives", () => {
  expect(designCss(undefined, ".shop", "#fff")).toBe("");
  const css = designCss(
    {
      buttonVariant: "neo-offset",
      buttonUppercase: false,
      shadowColor: "red;display:none",
    },
    ".shop",
    "#fff"
  );
  expect(css).toContain("translate(4px,4px)");
  expect(css).toContain("text-transform:none");
  expect(css).not.toContain("display:none");
  const change = jest.fn();
  render(<TokenEditor value={{ buttonShape: "pill" }} onChange={change} />);
  fireEvent.change(screen.getByLabelText(/button Uppercase/i), {
    target: { value: "false" },
  });
  expect(change).toHaveBeenCalledWith({
    buttonShape: "pill",
    buttonUppercase: false,
  });
});
test("seller can choose a position, incomplete claims and collections cannot publish", () => {
  const change = jest.fn();
  render(
    <InsertPosition
      value=""
      onChange={change}
      sections={[{ id: "one", type: "text", heading: "Origins" }]}
    />
  );
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
  expect(change).toHaveBeenCalledWith("1");
  expect(brandSectionError([{ id: "a", type: "claims", claims: [] }])).toMatch(
    /3–5/
  );
  expect(brandSectionError([{ id: "b", type: "collections" }])).toMatch(/2–4/);
});

test("checks only the final typed Google family and rejects unknown names", async () => {
  const original = globalThis.fetch;
  const request = jest
    .fn()
    .mockResolvedValueOnce({ ok: true, text: async () => "@font-face {}" })
    .mockResolvedValue({ ok: false });
  globalThis.fetch = request;
  jest.useFakeTimers();
  try {
    const change = jest.fn();
    render(
      <FontPicker
        label="Heading"
        value="Inter"
        options={["Inter"]}
        onChange={change}
      />
    );
    const input = screen.getByLabelText(/Heading Google Font/);
    fireEvent.change(input, { target: { value: "Fra" } });
    fireEvent.change(input, { target: { value: "Fraunces" } });
    expect(request).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith("Fraunces");
    fireEvent.change(input, { target: { value: "Missing Family" } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Could not verify");
    expect(change).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.fetch = original;
    jest.useRealTimers();
  }
});
