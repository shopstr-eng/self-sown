import { familyPattern } from "@self-sown/domain";
import { designCss, fontWeights } from "@/components/storefront/design-styles";
import Head from "next/head";
import { useMemo } from "react";
import { StorefrontColorScheme } from "@/utils/types/types";
import { joinClassNames } from "./sections/section-elements";

function getFontFormat(url: string): string {
  if (url.includes(".woff2")) return "woff2";
  if (url.includes(".woff")) return "woff";
  if (url.includes(".otf")) return "opentype";
  if (url.includes(".ttf")) return "truetype";
  return "woff2";
}

interface StorefrontPreviewFrameProps {
  colors: StorefrontColorScheme;
  designTokens?: import("@self-sown/domain").DesignTokens;
  fontHeading?: string;
  fontBody?: string;
  customFontHeadingUrl?: string;
  customFontHeadingName?: string;
  customFontBodyUrl?: string;
  customFontBodyName?: string;
  children: React.ReactNode;
  className?: string;
  maxWidth?: number;
}

export default function StorefrontPreviewFrame({
  colors,
  designTokens,
  fontHeading,
  fontBody,
  customFontHeadingUrl,
  customFontHeadingName,
  customFontBodyUrl,
  customFontBodyName,
  children,
  className,
  maxWidth,
}: StorefrontPreviewFrameProps) {
  const googleFontsUrl = useMemo(() => {
    const fonts = new Set<string>();
    if (fontHeading && !customFontHeadingUrl && familyPattern.test(fontHeading))
      fonts.add(fontHeading);
    if (fontBody && !customFontBodyUrl && familyPattern.test(fontBody))
      fonts.add(fontBody);
    if (customFontHeadingUrl || customFontBodyUrl) fonts.add("Poppins");
    if (fonts.size === 0) return null;
    const families = Array.from(fonts)
      .map((f) => `family=${f.replace(/ /g, "+")}${fontWeights}`)
      .join("&");
    return `https://fonts.googleapis.com/css2?${families}&display=swap`;
  }, [fontHeading, fontBody, customFontHeadingUrl, customFontBodyUrl]);

  const customFontFaceCss = useMemo(() => {
    let css = "";
    if (customFontHeadingUrl) {
      const name =
        customFontHeadingName?.replace(/\.[^.]+$/, "") || "CustomHeading";
      const format = getFontFormat(customFontHeadingUrl);
      css += `@font-face { font-family: '${name}'; src: url('${customFontHeadingUrl}') format('${format}'); font-weight: 100 900; font-display: swap; }\n`;
    }
    if (customFontBodyUrl && customFontBodyUrl !== customFontHeadingUrl) {
      const name = customFontBodyName?.replace(/\.[^.]+$/, "") || "CustomBody";
      const format = getFontFormat(customFontBodyUrl);
      css += `@font-face { font-family: '${name}'; src: url('${customFontBodyUrl}') format('${format}'); font-weight: 100 900; font-display: swap; }\n`;
    }
    return css;
  }, [
    customFontHeadingUrl,
    customFontHeadingName,
    customFontBodyUrl,
    customFontBodyName,
  ]);

  const resolvedHeadingFont = customFontHeadingUrl
    ? `'${customFontHeadingName?.replace(/\.[^.]+$/, "") || "CustomHeading"}', 'Poppins', sans-serif`
    : fontHeading
      ? `'${fontHeading}', sans-serif`
      : "";
  const resolvedBodyFont = customFontBodyUrl
    ? `'${customFontBodyName?.replace(/\.[^.]+$/, "") || "CustomBody"}', 'Poppins', sans-serif`
    : fontBody
      ? `'${fontBody}', sans-serif`
      : "";

  const themedCss = `
    .sf-preview-frame .font-heading { font-family: var(--font-heading, inherit); }
    .sf-preview-frame .font-body { font-family: var(--font-body, inherit); }
    .sf-preview-frame, .sf-preview-frame p, .sf-preview-frame span, .sf-preview-frame li, .sf-preview-frame a, .sf-preview-frame label, .sf-preview-frame div, .sf-preview-frame input, .sf-preview-frame textarea, .sf-preview-frame select, .sf-preview-frame button {
      font-family: var(--font-body, inherit);
    }
    .sf-preview-frame h1, .sf-preview-frame h2, .sf-preview-frame h3, .sf-preview-frame h4, .sf-preview-frame h5, .sf-preview-frame h6,
    .sf-preview-frame .font-heading, .sf-preview-frame button.font-heading {
      font-family: var(--font-heading, var(--font-body, inherit));
    }
    .sf-preview-frame .bg-primary-yellow { background-color: var(--sf-primary) !important; }
    .sf-preview-frame .bg-primary-green { background-color: var(--sf-secondary) !important; }
    .sf-preview-frame .text-primary-green { color: var(--sf-secondary) !important; }
    .sf-preview-frame .border-primary-yellow { border-color: var(--sf-primary) !important; }
    .sf-preview-frame .border-black { border-color: var(--sf-secondary) !important; }
    .sf-preview-frame .bg-white { background-color: var(--sf-bg) !important; }
    .sf-preview-frame .text-black { color: var(--sf-text) !important; }
  `;

  const style = {
    "--sf-primary": colors.primary,
    "--sf-secondary": colors.secondary,
    "--sf-accent": colors.accent,
    "--sf-bg": colors.background,
    "--sf-text": colors.text,
    ...(resolvedHeadingFont ? { "--font-heading": resolvedHeadingFont } : {}),
    ...(resolvedBodyFont ? { "--font-body": resolvedBodyFont } : {}),
    backgroundColor: "var(--sf-bg)",
    color: "var(--sf-text)",
  } as React.CSSProperties;

  if (maxWidth) {
    return (
      <>
        <Head>
          {googleFontsUrl && <link href={googleFontsUrl} rel="stylesheet" />}
          {customFontFaceCss && <style>{customFontFaceCss}</style>}
          <style>
            {themedCss +
              designCss(designTokens, ".sf-preview-frame", colors.primary)}
          </style>
        </Head>
        <div className="flex w-full justify-center bg-gray-100 py-4">
          <div
            className={joinClassNames(
              "sf-preview-frame storefront-themed overflow-hidden rounded border border-gray-300 shadow-xs",
              className
            )}
            style={{ ...style, width: "100%", maxWidth }}
          >
            {children}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Head>
        {googleFontsUrl && <link href={googleFontsUrl} rel="stylesheet" />}
        {customFontFaceCss && <style>{customFontFaceCss}</style>}
        <style>
          {themedCss +
            designCss(designTokens, ".sf-preview-frame", colors.primary)}
        </style>
      </Head>
      <div
        className={joinClassNames(
          "sf-preview-frame storefront-themed",
          className
        )}
        style={style}
      >
        {children}
      </div>
    </>
  );
}
