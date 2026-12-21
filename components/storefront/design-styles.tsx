import { cleanTokens, readableInk, type DesignTokens } from "@self-sown/domain";

// Only emit overrides the seller has actually selected. Never interpolate raw event data.
export function designCss(
  tokens: DesignTokens | undefined,
  scope: string,
  primary: string
) {
  const t = cleanTokens(tokens);
  if (!t) return "";
  const shadow = t.shadowColor || "#151515";
  const radius = {
    sharp: "0",
    sm: "4px",
    md: "10px",
    lg: "24px",
    pill: "999px",
  };
  const shadows = {
    none: "none",
    soft: `0 3px 12px color-mix(in srgb,${shadow} 15%,transparent)`,
    elevated: `0 10px 26px color-mix(in srgb,${shadow} 25%,transparent)`,
    "neo-sm": `3px 3px ${shadow}`,
    "neo-hard": `6px 6px ${shadow}`,
  };
  const rule = (
    selector: string,
    props: Record<string, string | undefined>
  ) => {
    const body = Object.entries(props)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}:${v}!important;`)
      .join("");
    return body ? `${scope}${scope}${scope} ${selector}{${body}}` : "";
  };
  const uppercase = (v?: boolean) =>
    v === undefined ? undefined : v ? "uppercase" : "none";
  const offset = t.buttonVariant === "neo-offset",
    outline = t.buttonVariant === "outline";
  return [
    rule(
      ":is(.sf-surface,.sf-cta,.sf-newsletter input,article.shadow-neo,:where(.overflow-hidden.rounded-xl.border-2))",
      {
        "border-radius": t.cardRadius && radius[t.cardRadius],
        "border-width": t.cardBorderWidth,
        "border-style": t.cardBorderWidth ? "solid" : undefined,
        "border-color": t.cardBorderColor,
        "box-shadow": t.shadowStyle && shadows[t.shadowStyle],
      }
    ),
    rule(".sf-cta.sf-cta", {
      "border-radius":
        t.buttonShape &&
        { sharp: "0", rounded: "10px", pill: "999px" }[t.buttonShape],
      background:
        t.buttonVariant && (outline ? "transparent" : "var(--sf-primary)"),
      color: t.buttonVariant && (outline ? "inherit" : readableInk(primary)),
      border: outline
        ? "2px solid currentColor"
        : offset
          ? `2px solid ${shadow}`
          : undefined,
      "box-shadow": offset ? `4px 4px ${shadow}` : undefined,
      transition: offset ? "transform 120ms,box-shadow 120ms" : undefined,
      "text-transform": uppercase(t.buttonUppercase),
      "font-weight": t.buttonWeight,
    }),
    offset
      ? rule(".sf-cta.sf-cta:active", {
          transform: "translate(4px,4px)",
          translate: "none",
          "box-shadow": "none",
        })
      : "",
    rule(":is(h1,h2,h3,h4,.font-heading)", {
      "font-weight": t.headingWeight,
      "letter-spacing":
        t.headingTracking &&
        { tight: "-.035em", normal: "normal", wide: ".06em" }[
          t.headingTracking
        ],
    }),
    rule(":is(.sf-eyebrow,.tracking-wider)", {
      "text-transform": uppercase(t.eyebrowUppercase),
    }),
    rule(".sf-marquee-track span", {
      "text-transform": uppercase(t.marqueeUppercase),
    }),
    rule(":is(.font-body,p):not(.sf-cta)", {
      "font-size":
        t.typeScale &&
        { compact: ".875rem", default: "1rem", editorial: "1.2rem" }[
          t.typeScale
        ],
      "line-height": t.typeScale ? "1.6" : undefined,
    }),
    rule(":is(.max-w-6xl,.sf-width)", {
      "max-width":
        t.layoutWidth &&
        {
          narrow: "56rem",
          standard: "72rem",
          wide: "90rem",
          "full-bleed": "none",
        }[t.layoutWidth],
    }),
    rule(".sf-rhythm > :is(.py-16,.py-10,.py-7)", {
      "padding-block":
        t.sectionRhythm &&
        { tight: "1.25rem", relaxed: "3rem", airy: "5rem" }[t.sectionRhythm],
    }),
    rule(".sf-rhythm:not(:has(> :is(.py-16,.py-10,.py-7)))", {
      "padding-block":
        t.sectionRhythm &&
        { tight: "0.5rem", relaxed: "1.5rem", airy: "3rem" }[t.sectionRhythm],
    }),
  ].join("\n");
}
export const fontWeights = ":wght@400;500;600;700;800";
