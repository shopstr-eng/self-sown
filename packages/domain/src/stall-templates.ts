import type { StorefrontConfig, StorefrontSection } from "./storefront";

// Editor recipes only. Never store a catalog key or consult a recipe at render time.
type Theme = {
  name: string;
  group: string;
  description: string;
  palette: [string, string, string, string, string];
  fonts: [string, string];
  layout: NonNullable<StorefrontConfig["productLayout"]>;
  logo: "above" | "left" | "center";
  sections: string[];
};
export const STALL_TEMPLATES: readonly Theme[] = [
  {
    name: "Orchard",
    group: "Farm",
    description:
      "Seasonal produce, with a wide harvest photo and fresh arrivals.",
    palette: ["#FFCA56", "#193E32", "#995123", "#FFF9EA", "#172D24"],
    fonts: ["Merriweather", "Inter"],
    layout: "grid",
    logo: "above",
    sections: ["hero", "marquee", "latest", "about", "reviews", "signup"],
  },
  {
    name: "Range",
    group: "Farm",
    description: "A featured cut, ranch story and direct inquiries.",
    palette: ["#FFC181", "#412419", "#A33921", "#FFF5E9", "#342015"],
    fonts: ["Oswald", "Lato"],
    layout: "featured",
    logo: "left",
    sections: ["heroLeft", "featured", "story", "contact_form"],
  },
  {
    name: "Meadow",
    group: "Farm",
    description: "A flower grower’s journal with a portrait and airy catalog.",
    palette: ["#FAD5D7", "#47324A", "#943654", "#FFF8F9", "#402336"],
    fonts: ["Playfair Display", "Nunito"],
    layout: "grid",
    logo: "center",
    sections: ["hero", "portrait", "pairs", "blog", "signup"],
  },
  {
    name: "Market Day",
    group: "Farm",
    description: "Compact market board for browsing a large inventory.",
    palette: ["#FFE159", "#203C52", "#AD380B", "#FFFCF2", "#192F40"],
    fonts: ["Bitter", "Open Sans"],
    layout: "grid",
    logo: "left",
    sections: ["heroRight", "dense", "marquee", "reviews", "contact_form"],
  },
  {
    name: "Crumb",
    group: "Food",
    description: "A bakery menu with a personal introduction and updates.",
    palette: ["#FFD684", "#4E2821", "#9C3A1B", "#FFF8E9", "#41261B"],
    fonts: ["Crimson Text", "Lato"],
    layout: "list",
    logo: "above",
    sections: ["heroLeft", "about", "menu", "signup"],
  },
  {
    name: "Cellar",
    group: "Food",
    description: "An editorial release page with a spotlight and journal.",
    palette: ["#FFD7A7", "#45192E", "#852249", "#FFF8EF", "#301A25"],
    fonts: ["PT Serif", "Source Sans 3"],
    layout: "featured",
    logo: "center",
    sections: ["hero", "featured", "blog", "story", "reviews"],
  },
  {
    name: "Pantry",
    group: "Food",
    description: "A colorful grocery grid and producer notes.",
    palette: ["#FFF087", "#163D36", "#A72A20", "#FFFBE5", "#133930"],
    fonts: ["Poppins", "Inter"],
    layout: "grid",
    logo: "left",
    sections: [
      "heroLeft",
      "marquee",
      "dense",
      "about",
      "signup",
      "contact_form",
    ],
  },
  {
    name: "Tide",
    group: "Food",
    description: "A simple daily catch list, reviews and an inquiry form.",
    palette: ["#A4EBED", "#123B56", "#175778", "#F1FBFC", "#102C3B"],
    fonts: ["Montserrat", "Roboto"],
    layout: "list",
    logo: "center",
    sections: ["heroRight", "menu", "reviews", "portrait", "contact_form"],
  },
  {
    name: "Kiln",
    group: "Studio",
    description: "A ceramics gallery with large pairs and a maker portrait.",
    palette: ["#FFC9A8", "#512E27", "#A14025", "#FAF2EA", "#392924"],
    fonts: ["Playfair Display", "Lato"],
    layout: "grid",
    logo: "above",
    sections: ["heroRight", "pairs", "portrait", "contact_form"],
  },
  {
    name: "Loom",
    group: "Studio",
    description: "A maker story followed by a collection and studio news.",
    palette: ["#E4CCFF", "#322B52", "#593784", "#F8F5FF", "#251E3A"],
    fonts: ["Raleway", "Merriweather"],
    layout: "featured",
    logo: "left",
    sections: ["hero", "story", "featured", "marquee", "blog", "signup"],
  },
  {
    name: "Workshop",
    group: "Studio",
    description: "A bold catalog for limited releases and made-to-order work.",
    palette: ["#D3F36F", "#202421", "#365619", "#F7F9F3", "#17231D"],
    fonts: ["Oswald", "Inter"],
    layout: "grid",
    logo: "left",
    sections: ["heroLeft", "latest", "reviews", "story", "contact_form"],
  },
  {
    name: "Still Life",
    group: "Studio",
    description:
      "Minimal, image-led collections with a quiet newsletter footer.",
    palette: ["#F1EDE5", "#242424", "#544937", "#FFFFFF", "#202020"],
    fonts: ["Crimson Text", "Inter"],
    layout: "grid",
    logo: "center",
    sections: ["hero", "pairs", "about", "signup"],
  },
];

export const TEMPLATE_MODES = [
  { value: "palette", label: "Colors only" },
  { value: "style", label: "Keep my layout" },
  { value: "home", label: "New homepage" },
] as const;
export type TemplateMode = (typeof TEMPLATE_MODES)[number]["value"];
export type StallBrand = {
  name: string;
  about: string;
  banner: string;
  picture: string;
};

function block(key: string, brand: StallBrand): Omit<StorefrontSection, "id"> {
  switch (key) {
    case "hero":
    case "heroLeft":
    case "heroRight":
      return {
        type: "hero",
        heading: brand.name,
        ...(brand.banner ? { image: brand.banner } : {}),
        heroAlign:
          key === "hero" ? "center" : key === "heroRight" ? "right" : "left",
        headingSize: "xl",
        overlayOpacity: 0.4,
        ctaText: "Shop now",
        ctaLink: "#products",
      };
    case "about":
    case "portrait":
      return {
        type: "about",
        heading: "About us",
        body: brand.about,
        ...(brand.picture ? { image: brand.picture } : {}),
        imagePlacement: key === "portrait" ? "left" : "right",
        imageWidth: key === "portrait" ? 50 : 33,
        bodySize: "lg",
      };
    case "story":
      return {
        type: "text",
        heading: "Our story",
        body: brand.about,
        contentWidth: "narrow",
        textAlign: "center",
        bodySize: "lg",
        sectionFrame: "outline",
      };
    case "marquee":
      return { type: "marquee", heading: brand.name, marqueeSpeed: 32 };
    case "latest":
      return {
        type: "products",
        heading: "New arrivals",
        productSort: "newest",
        productLayout: "grid",
        productLimit: 9,
      };
    case "pairs":
      return {
        type: "products",
        heading: "The collection",
        productLayout: "grid",
        gridDensity: "roomy",
      };
    case "dense":
      return {
        type: "products",
        heading: "Shop all",
        productLayout: "grid",
        gridDensity: "compact",
      };
    case "featured":
      return {
        type: "products",
        heading: "In the spotlight",
        productLayout: "featured",
      };
    case "menu":
      return {
        type: "products",
        heading: "On the menu",
        productLayout: "list",
      };
    case "signup":
      return {
        type: "contact_form",
        contactFormMode: "subscription",
        heading: "Get updates",
        showNameField: false,
        showPhoneField: false,
        showMessageField: false,
        sectionFrame: "rounded",
      };
    case "contact_form":
      return { type: "contact_form", heading: "Get in touch" };
    case "blog":
      return {
        type: "blog",
        heading: "Journal",
        blogLayout: "featured",
        blogPostLimit: 3,
      };
    case "reviews":
      return { type: "reviews", heading: "Customer reviews" };
    default:
      throw new Error("Unknown template block");
  }
}

export function applyStallTemplate(
  current: StorefrontConfig,
  brand: StallBrand,
  theme: Theme,
  palette: Theme,
  mode: TemplateMode
): StorefrontConfig {
  const [primary, secondary, accent, background, text] = palette.palette;
  const next: StorefrontConfig = {
    ...current,
    colorScheme: { primary, secondary, accent, background, text },
    navColors: { background, text, accent },
    footerColors: { background: secondary, text: background, accent: primary },
  };
  if (mode === "palette") return next;
  // Leave uploaded fonts in place; they override the preset pair.
  if (!current.customFontHeadingUrl) next.fontHeading = theme.fonts[0];
  if (!current.customFontBodyUrl) next.fontBody = theme.fonts[1];
  next.neoShadows = theme.name === "Market Day" || theme.name === "Workshop";
  if (mode === "style") return next;
  next.navLayout = {
    logoPosition: theme.logo,
    linkAlignment: theme.logo === "above" ? "center" : "right",
    linkSpacing: theme.layout === "list" ? "compact" : "spacious",
  };
  next.productLayout = theme.layout;
  next.landingPageStyle = "hero";
  delete next.landingPageMode;
  delete next.landingProductDTag;
  next.sections = theme.sections
    .filter(
      (key) =>
        !["portrait", "about", "story"].includes(key) || brand.about.trim()
    )
    .map((key, index) => ({
      id: `design-${index}-${key}`,
      ...block(key, brand),
    }));
  return next;
}

export const TEMPLATE_GROUPS = [
  "All",
  ...new Set(STALL_TEMPLATES.map((t) => t.group)),
];
export const TEMPLATE_WARNING =
  "Replace the homepage sections, landing mode and navigation layout in this draft? Custom pages, links, products and checkout settings stay in place. Save to publish.";
export const MODE_DETAILS: Record<TemplateMode, string> = {
  palette: "Change the stall, navigation and footer colors only.",
  style:
    "Apply colors, fonts and shadows without changing sections. Uploaded fonts take priority.",
  home: "Replace the homepage and navigation layout. Sections use your stall profile and live listings. Edit each block before saving.",
};

/** Insert an independent copy; use a bounded ID even for a copy of a copy. */
export function duplicateStallSection(
  sections: StorefrontSection[],
  index: number
) {
  const source = sections[index];
  if (!source) return sections;
  const ids = new Set(sections.map((s) => s.id));
  let n = sections.length;
  while (ids.has(`design-copy-${n}`)) n++;
  const copy: StorefrontSection = JSON.parse(JSON.stringify(source));
  copy.id = `design-copy-${n}`;
  return [...sections.slice(0, index + 1), copy, ...sections.slice(index + 1)];
}
