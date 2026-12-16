import {
  clipMetaDescription,
  META_DESCRIPTION_MAX,
} from "@/utils/og/product-og";

describe("clipMetaDescription", () => {
  it("leaves short descriptions alone, collapsing whitespace", () => {
    expect(clipMetaDescription("Fresh  eggs\n from our hens.")).toBe(
      "Fresh eggs from our hens."
    );
  });

  it("clips long seller descriptions at a word boundary with an ellipsis", () => {
    const long = "Untreated raw whole milk from our Jersey cows. ".repeat(40);
    const out = clipMetaDescription(long);
    expect(out.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
    expect(long.replace(/\s+/g, " ")).toContain(out.slice(0, -1));
  });
});
