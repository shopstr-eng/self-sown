import Head from "next/head";
import { SITE_HOST, SITE_URL } from "@/utils/site-url";

export type OgMetaProps = {
  title: string;
  /** HTML <title> when it must differ from the social preview title. */
  documentTitle?: string;
  description: string;
  image: string;
  url: string;
  keywords?: string;
  locale?: string;
  locationRegion?: string;
  locationCity?: string;
  siteName?: string;
  type?: string;
  favicon?: string;
  /**
   * schema.org JSON-LD nodes (Product/Offer/ItemList) built server-side from the
   * canonical UCP product mapper. Rendered as <script type="application/ld+json">
   * by DynamicHead so crawlers/AI shopping agents see structured data in the
   * initial HTML. See utils/geo/product-jsonld.ts.
   */
  jsonLd?: Record<string, unknown>[];
};

const BASE_URL = SITE_URL;

function ensureAbsoluteUrl(url: string, base: string): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
}

export default function OgHead({
  title,
  description,
  image,
  url,
  keywords,
  locale,
  locationRegion,
  locationCity,
  siteName,
  type,
}: OgMetaProps) {
  const absoluteImage = ensureAbsoluteUrl(image, BASE_URL);
  const absoluteUrl = ensureAbsoluteUrl(url, BASE_URL);
  const ogType = type || "website";
  const ogSiteName = siteName || "Self-sown";
  const ogLocale = locale || "en_US";

  const geoPlaceName = [locationCity, locationRegion]
    .filter(Boolean)
    .join(", ");

  return (
    <Head>
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={absoluteUrl} />
      {keywords && <meta name="keywords" content={keywords} />}
      <meta name="robots" content="index, follow" />

      <meta property="og:url" content={absoluteUrl} />
      <meta property="og:type" content={ogType} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={absoluteImage} />
      <meta property="og:site_name" content={ogSiteName} />
      <meta property="og:locale" content={ogLocale} />

      <meta name="twitter:card" content="summary_large_image" />
      <meta property="twitter:domain" content={SITE_HOST} />
      <meta property="twitter:url" content={absoluteUrl} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={absoluteImage} />

      {locationRegion && <meta name="geo.region" content={locationRegion} />}
      {locationCity && <meta name="geo.placename" content={locationCity} />}
      {geoPlaceName && <meta property="og:locality" content={geoPlaceName} />}
    </Head>
  );
}

export const DEFAULT_OG: OgMetaProps = {
  title: "Free Stall to Sell Milk, Eggs & Farm Food | Self-sown",
  description:
    "Open a free stall in your farm's own style. Sell milk, eggs and local food online with no platform fees from Self-sown. Keep your customer list.",
  image: "/og-preview.png",
  url: "/",
};
