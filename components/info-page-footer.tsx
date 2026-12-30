import Link from "next/link";

// Plain server-rendered links for the platform info pages (FAQ, manifesto,
// vendor guide, terms, privacy, about). Those pages hide the app's top nav,
// so without this a crawler reading their HTML finds no way to the rest of
// the site.
const LINKS: Array<{ href: string; label: string }> = [
  { href: "/", label: "Home" },
  { href: "/marketplace", label: "Marketplace" },
  { href: "/map", label: "Producer map" },
  { href: "/vendor-guide", label: "Vendor Guide" },
  { href: "/faq", label: "FAQ" },
  { href: "/about", label: "About" },
  { href: "/manifesto", label: "Manifesto" },
  { href: "/vs", label: "Comparisons" },
  { href: "/tools/farm-fee-calculator", label: "Fee calculator" },
  { href: "/alternatives", label: "Alternatives" },
  { href: "/best", label: "Guides" },
  { href: "/contact", label: "Contact" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
];

export default function InfoPageFooter() {
  return (
    <footer className="border-t-2 border-black bg-white px-4 py-8 font-sans text-black">
      <nav
        aria-label="Site links"
        className="mx-auto flex max-w-4xl flex-wrap justify-center gap-x-6 gap-y-2"
      >
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="text-sm hover:underline"
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </footer>
  );
}
