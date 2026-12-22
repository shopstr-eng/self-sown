import {
  buildStallMetaDescription,
  correctKnownStallCopy,
  resolveStallBranding,
} from "@/utils/storefront/stall-branding";

test("corrects the known stall tagline typo in page copy and metadata", () => {
  const typo = "Rearchitecing the food system. Freeing the food.";
  const corrected = "Rearchitecting the food system. Freeing the food.";

  expect(correctKnownStallCopy(typo)).toBe(corrected);
  expect(buildStallMetaDescription({ about: typo })).toBe(corrected);
  expect(buildStallMetaDescription({ metaDescription: typo })).toBe(corrected);
  expect(resolveStallBranding({ about: typo }, null).about).toBe(corrected);
});
