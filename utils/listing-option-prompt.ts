export function listingOptionPrompt({
  hasSizes,
  selectedSize,
  hasVolumes,
  selectedVolume,
  hasWeights,
  selectedWeight,
  hasVariants,
  selectedVariant,
}: {
  hasSizes: boolean;
  selectedSize?: string;
  hasVolumes: boolean;
  selectedVolume?: string;
  hasWeights: boolean;
  selectedWeight?: string;
  hasVariants: boolean;
  selectedVariant?: string;
}): string | null {
  if (hasSizes && !selectedSize) return "Choose a size";
  if (hasVolumes && !selectedVolume) return "Choose a volume";
  if (hasWeights && !selectedWeight) return "Choose a weight";
  if (hasVariants && !selectedVariant) return "Choose an option";
  return null;
}
