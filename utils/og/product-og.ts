import parseTags from "@/utils/parsers/product-parser-functions";
import { OgMetaProps, DEFAULT_OG } from "@/components/og-head";
import { NostrEvent } from "@/utils/types/types";
import { eventToUcpProduct } from "@/utils/ucp/catalog";
import { buildProductJsonLd } from "@/utils/geo/product-jsonld";

// Build OpenGraph meta for a single product event. Shared by the standalone
// listing page and by stall/custom-domain roots that serve a product as their
// landing page, so social/crawler previews stay identical (no drift).
//
// Also attaches schema.org Product/Offer JSON-LD (built from the SAME canonical
// UCP mapper the catalog/MCP surfaces use) so crawlers + AI shopping agents see
// structured data in the SSR HTML. Failure to build it never breaks OG meta.
//
// `canonicalUrl` (when provided) is the exact absolute URL the visitor's page
// canonicalizes to — friendly slug + custom-domain origin — so the JSON-LD
// Product/Offer `url` matches the page's canonical link tag instead of the raw
// `/listing/{dTag|id}` identifier URL. Omitting it preserves the default
// platform `https://self-sown.com/listing/{dTag|id}` link.
// Search engines show roughly 155 characters of a meta description; a seller's
// full product description (often 1,000+ characters) gets cut mid-sentence and
// reads as spam to auditors. Collapse whitespace and clip at a word boundary.
// The visible listing page and Product JSON-LD keep the full text.
export const META_DESCRIPTION_MAX = 160;

export function clipMetaDescription(
  text: string,
  max = META_DESCRIPTION_MAX
): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,;:.\-–—]+$/u, "")}…`;
}

export function eventToProductOgMeta(
  event: NostrEvent,
  urlPath: string,
  canonicalUrl?: string,
  sellerName?: string,
  options?: { sellerUnavailable?: boolean }
): OgMetaProps {
  const productData = parseTags(event);
  if (productData) {
    const cfg = productData.pageConfig;
    const galleryImage = cfg?.sections?.find(
      (s) => s.type === "product_gallery" && s.galleryImages?.length
    )?.galleryImages?.[0];
    let jsonLd: Record<string, unknown>[] | undefined;
    try {
      const resolvedName = sellerName?.trim();
      const product = eventToUcpProduct(event, {
        ...(canonicalUrl ? { canonicalUrl } : {}),
        ...(resolvedName ? { sellerName: resolvedName } : {}),
      });
      jsonLd = [
        buildProductJsonLd(
          options?.sellerUnavailable
            ? { ...product, availability: "out_of_stock" }
            : product
        ),
      ];
    } catch {
      jsonLd = undefined;
    }
    return {
      title: cfg?.metaTitle || productData.title || "Self-sown Listing",
      description: clipMetaDescription(
        cfg?.metaDescription ||
          productData.summary ||
          "Check out this product on Self-sown!"
      ),
      image:
        cfg?.ogImage ||
        productData.images?.[0] ||
        galleryImage ||
        "/self-sown-black.png",
      url: urlPath,
      ...(jsonLd ? { jsonLd } : {}),
    };
  }
  return {
    ...DEFAULT_OG,
    title: "Self-sown Listing",
    description: "Check out this listing on Self-sown!",
    url: urlPath,
  };
}
