import { listingOptionPrompt } from "@/utils/listing-option-prompt";

describe("listingOptionPrompt", () => {
  it("asks for the first missing required option", () => {
    expect(
      listingOptionPrompt({
        hasSizes: false,
        hasVolumes: true,
        selectedVolume: "",
        hasWeights: false,
        hasVariants: false,
      })
    ).toBe("Choose a volume");
    expect(
      listingOptionPrompt({
        hasSizes: false,
        hasVolumes: false,
        hasWeights: true,
        selectedWeight: "",
        hasVariants: false,
      })
    ).toBe("Choose a weight");
  });

  it("returns null once every required option is chosen", () => {
    expect(
      listingOptionPrompt({
        hasSizes: true,
        selectedSize: "M",
        hasVolumes: true,
        selectedVolume: "1L",
        hasWeights: false,
        hasVariants: true,
        selectedVariant: "Mild",
      })
    ).toBeNull();
  });
});
