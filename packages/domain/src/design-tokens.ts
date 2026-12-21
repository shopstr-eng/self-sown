export const TOKEN_CHOICES = {
  cardRadius: ["sharp", "sm", "md", "lg", "pill"],
  cardBorderWidth: ["0px", "1px", "2px", "3px"],
  shadowStyle: ["none", "soft", "elevated", "neo-sm", "neo-hard"],
  layoutWidth: ["narrow", "standard", "wide", "full-bleed"],
  sectionRhythm: ["tight", "relaxed", "airy"],
  buttonShape: ["sharp", "rounded", "pill"],
  buttonVariant: ["solid", "outline", "neo-offset"],
  buttonWeight: ["400", "500", "600", "700", "800"],
  headingWeight: ["500", "600", "700", "800"],
  headingTracking: ["tight", "normal", "wide"],
  typeScale: ["compact", "default", "editorial"],
} as const;
export const TOKEN_FLAGS = [
  "buttonUppercase",
  "eyebrowUppercase",
  "marqueeUppercase",
] as const;
export const TOKEN_COLORS = ["cardBorderColor", "shadowColor"] as const;
export type DesignTokens = {
  [K in keyof typeof TOKEN_CHOICES]?: (typeof TOKEN_CHOICES)[K][number];
} & Partial<Record<(typeof TOKEN_FLAGS)[number], boolean>> &
  Partial<Record<(typeof TOKEN_COLORS)[number], string>>;
export const familyPattern = /^[a-zA-Z][a-zA-Z0-9 ]{0,69}$/;
export const hexPattern = /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i;
export function cleanTokens(value: unknown): DesignTokens | undefined {
  if (!value || typeof value !== "object") return;
  const raw = value as Record<string, unknown>,
    result: Record<string, string | boolean> = {};
  for (const [k, options] of Object.entries(TOKEN_CHOICES)) {
    const v = raw[k];
    if (typeof v === "string" && (options as readonly string[]).includes(v))
      result[k] = v;
  }
  for (const k of TOKEN_FLAGS)
    if (typeof raw[k] === "boolean") result[k] = raw[k];
  for (const k of TOKEN_COLORS)
    if (typeof raw[k] === "string" && hexPattern.test(raw[k]))
      result[k] = raw[k];
  return Object.keys(result).length ? result : undefined;
}
export function contrastRatio(a: string, b: string) {
  function light(hex: string) {
    if (!hexPattern.test(hex)) return NaN;
    const digits =
      hex.length === 4
        ? hex
            .slice(1)
            .split("")
            .map((x) => x + x)
            .join("")
        : hex.slice(1);
    return [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => {
      const v = parseInt(digits.slice(i * 2, i * 2 + 2), 16) / 255;
      return (
        sum + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  }
  const x = light(a),
    y = light(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function readableInk(bg: string) {
  return contrastRatio(bg, "#ffffff") > contrastRatio(bg, "#000000")
    ? "#ffffff"
    : "#000000";
}
export const brandSections = [
  {
    type: "announcement",
    label: "Announcement bar",
    desc: "Pin a message above navigation",
  },
  {
    type: "claims",
    label: "Trust strip",
    desc: "Show three to five product claims",
  },
  {
    type: "editorial",
    label: "Split editorial",
    desc: "Pair a photo and story",
  },
  { type: "collections", label: "Collection tiles", desc: "Shop by category" },
] as const;

// Apply the same authoring limits to web, mobile and tool writes. Reading
// historical events is intentionally tolerant of partial sections.
export function brandSectionError(
  sections: import("./storefront").StorefrontSection[] = []
) {
  for (const section of sections) {
    if (section.enabled === false) continue;
    if (
      section.type === "claims" &&
      (!section.claims ||
        section.claims.length < 3 ||
        section.claims.length > 5 ||
        section.claims.some(
          (c) =>
            !c.label?.trim() ||
            c.label.length > 64 ||
            !c.icon?.trim() ||
            c.icon.length > 16
        ))
    )
      return "Add 3–5 claims, each with an icon and a label of up to 64 characters.";
    if (
      section.type === "collections" &&
      (!section.tiles ||
        section.tiles.length < 2 ||
        section.tiles.length > 4 ||
        section.tiles.some(
          (t) =>
            !t.category?.trim() ||
            t.category.length > 120 ||
            !/^https?:\/\/[^\s/]+/i.test(t.image)
        ))
    )
      return "Add 2–4 collections, each with a category and an HTTP or HTTPS image URL.";
    if (section.type === "announcement" && !section.heading?.trim())
      return "Enter your announcement before saving.";
    if (section.type === "marquee" && (section.marqueeText?.length ?? 0) > 500)
      return "Keep marquee text under 501 characters.";
  }
  return undefined;
}
