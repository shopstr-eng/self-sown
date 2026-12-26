import { XMarkIcon } from "@heroicons/react/24/outline";
import { useEffect } from "react";
import {
  StorefrontColorScheme,
  StorefrontSection,
  StorefrontPage,
  StorefrontFooter,
  StorefrontNavLink,
  StorefrontNavColors,
  StorefrontNavLayout,
  StorefrontFooterColors,
} from "@/utils/types/types";
import StorefrontPreviewPanel from "./storefront-preview-panel";

interface StorefrontPreviewModalProps extends Pick<
  import("@self-sown/domain").StorefrontConfig,
  | "designTokens"
  | "neoShadows"
  | "customFontHeadingName"
  | "customFontHeadingUrl"
  | "customFontBodyName"
  | "customFontBodyUrl"
> {
  isOpen: boolean;
  onClose: () => void;
  shopName: string;
  shopAbout: string;
  pictureUrl: string;
  bannerUrl: string;
  colors: StorefrontColorScheme;
  productLayout: "grid" | "list" | "featured";
  landingPageStyle: "classic" | "hero" | "minimal";
  fontHeading: string;
  fontBody: string;
  sections: StorefrontSection[];
  pages: StorefrontPage[];
  footer: StorefrontFooter;
  navLinks: StorefrontNavLink[];
  hideShopLink?: boolean;
  navColors?: StorefrontNavColors;
  navLayout?: StorefrontNavLayout;
  footerColors?: StorefrontFooterColors;
  shopSlug: string;
  currentPreviewPage?: string;
}

export default function StorefrontPreviewModal({
  isOpen,
  onClose,
  shopName,
  shopAbout,
  pictureUrl,
  bannerUrl,
  colors,
  productLayout,
  landingPageStyle,
  designTokens,
  neoShadows,
  customFontHeadingUrl,
  customFontHeadingName,
  customFontBodyUrl,
  customFontBodyName,
  fontHeading,
  fontBody,
  sections,
  pages,
  footer,
  navLinks,
  hideShopLink,
  navColors,
  navLayout,
  footerColors,
  shopSlug,
}: StorefrontPreviewModalProps) {
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-black/70">
      <div className="absolute top-3 right-4 z-50">
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-700 text-lg text-white transition-colors hover:bg-gray-600"
        >
          <XMarkIcon
            aria-hidden="true"
            className="inline h-[1em] w-[1em] align-[-0.125em]"
          />
        </button>
      </div>
      <StorefrontPreviewPanel
        shopName={shopName}
        shopAbout={shopAbout}
        pictureUrl={pictureUrl}
        bannerUrl={bannerUrl}
        colors={colors}
        productLayout={productLayout}
        landingPageStyle={landingPageStyle}
        {...{
          designTokens,
          neoShadows,
          customFontHeadingUrl,
          customFontHeadingName,
          customFontBodyUrl,
          customFontBodyName,
        }}
        fontHeading={fontHeading}
        fontBody={fontBody}
        sections={sections}
        pages={pages}
        footer={footer}
        navLinks={navLinks}
        navLayout={navLayout}
        hideShopLink={hideShopLink}
        navColors={navColors}
        footerColors={footerColors}
        shopSlug={shopSlug}
      />
    </div>
  );
}
