import {
  buildStallDocumentTitle,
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

test("stall document titles name the stall, never a platform-generic title", () => {
  expect(buildStallDocumentTitle("Free Milk Farm")).toBe(
    "Free Milk Farm | Self-sown"
  );
  expect(buildStallDocumentTitle("Free Milk Farm", "shop")).toBe(
    "Free Milk Farm: Shop | Self-sown"
  );
  expect(buildStallDocumentTitle("  ")).toBe("Self-sown Stall");
  expect(buildStallDocumentTitle(undefined, "shop")).toBe("Self-sown Stall");
});
