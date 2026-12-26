import { Bars3Icon, XMarkIcon } from "@heroicons/react/24/outline";
import { useState } from "react";
import {
  StorefrontColorScheme,
  StorefrontNavColors,
  StorefrontNavLink,
} from "@/utils/types/types";
import { sanitizeUrl } from "@braintree/sanitize-url";
import Link from "next/link";
import FormattedText from "./formatted-text";
import {
  applyCustomDomainHref,
  useIsCustomDomain,
} from "@/utils/storefront/custom-domain-context";

interface StorefrontNavProps {
  shopName: string;
  pictureUrl: string;
  colors: StorefrontColorScheme;
  navColors?: StorefrontNavColors;
  navLinks: StorefrontNavLink[];
  shopSlug: string;
  currentPage?: string;
}

export default function StorefrontNav({
  shopName,
  pictureUrl,
  colors,
  navColors,
  navLinks,
  shopSlug,
  currentPage,
}: StorefrontNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isCustomDomain = useIsCustomDomain();

  const bg = navColors?.background || colors.secondary;
  const text = navColors?.text || colors.background;
  const accent = navColors?.accent || colors.primary;

  const resolveHref = (link: StorefrontNavLink) => {
    let href: string;
    if (link.isPage) href = `/stall/${shopSlug}/${link.href}`;
    else if (link.href.startsWith("/") || link.href.startsWith("http"))
      href = link.href;
    else href = `/stall/${shopSlug}/${link.href}`;
    return applyCustomDomainHref(href, shopSlug, isCustomDomain);
  };

  const homeHref = applyCustomDomainHref(
    `/stall/${shopSlug}`,
    shopSlug,
    isCustomDomain
  );

  return (
    <nav
      className="fixed top-0 right-0 left-0 z-50 border-b"
      style={{
        backgroundColor: bg,
        borderColor: accent + "33",
      }}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 md:px-6">
        <Link href={homeHref} className="flex min-w-0 items-center gap-3">
          {pictureUrl && (
            <img
              src={sanitizeUrl(pictureUrl)}
              alt={shopName}
              className="h-8 w-8 shrink-0 rounded-full object-cover"
              fetchPriority="high"
            />
          )}
          <FormattedText
            as="span"
            className="font-heading min-w-0 truncate text-lg font-bold"
            style={{ color: text }}
            text={shopName}
          />
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {navLinks.map((link, idx) => {
            const href = resolveHref(link);
            const isActive = currentPage
              ? link.href === currentPage
              : link.href === "" || link.href === "/";
            return (
              <Link
                key={idx}
                href={href}
                className="rounded-md px-3 py-2 text-sm font-medium transition-colors"
                style={{
                  color: isActive ? accent : text + "CC",
                }}
              >
                {link.label}
              </Link>
            );
          })}
        </div>

        <button
          className="flex h-8 w-8 items-center justify-center rounded md:hidden"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          style={{ color: text }}
        >
          {mobileOpen ? (
            <span className="text-xl">
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </span>
          ) : (
            <span className="text-xl">
              <Bars3Icon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </span>
          )}
        </button>
      </div>

      {mobileOpen && (
        <div
          className="border-t md:hidden"
          style={{
            backgroundColor: bg,
            borderColor: accent + "22",
          }}
        >
          {navLinks.map((link, idx) => {
            const href = resolveHref(link);
            return (
              <Link
                key={idx}
                href={href}
                className="block px-6 py-3 text-sm font-medium"
                style={{ color: text + "CC" }}
                onClick={() => setMobileOpen(false)}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      )}
    </nav>
  );
}
