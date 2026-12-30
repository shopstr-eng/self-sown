import Link from "next/link";

export const COMPARISON_LINKS = [
  {
    href: "/tools/farm-fee-calculator",
    label: "Farm fee calculator",
    description:
      "Enter monthly sales and order size to compare Self-sown with sourced platform fees.",
  },
  {
    href: "/vs/barn2door",
    label: "Self-sown vs. Barn2Door",
    description:
      "Compare pricing, setup costs, fees, and tradeoffs for farm stores.",
  },
  {
    href: "/alternatives/barn2door",
    label: "Barn2Door alternatives",
    description:
      "See other options for farms looking beyond a full-service platform.",
  },
  {
    href: "/alternatives/local-line",
    label: "Local Line alternatives",
    description:
      "Compare options for farm food sales, fulfillment, and subscriptions.",
  },
  {
    href: "/vs/homegrown",
    label: "Self-sown vs. Homegrown",
    description: "Compare seasonal pickup and year-round subscriptions.",
  },
  {
    href: "/vs/castiron",
    label: "Self-sown vs. Castiron",
    description: "Check account availability before moving your bakery.",
  },
  {
    href: "/alternatives/castiron",
    label: "Castiron alternatives",
    description: "Compare four options for your next bake.",
  },
] as const;

export default function ComparisonLinks() {
  return (
    <section
      aria-labelledby="comparison-links-heading"
      className="mt-8 border-t-2 border-black pt-8"
    >
      <h2
        id="comparison-links-heading"
        className="mb-4 text-center text-xl font-bold text-black"
      >
        Compare farm-store platforms
      </h2>
      <ul className="grid gap-4 md:grid-cols-3">
        {COMPARISON_LINKS.map((item) => (
          <li
            key={item.href}
            className="shadow-neo rounded-lg border-2 border-black bg-white p-4"
          >
            <Link
              href={item.href}
              className="text-primary-green font-bold underline underline-offset-2"
            >
              {item.label}
            </Link>
            <p className="mt-2 text-sm leading-relaxed text-zinc-700">
              {item.description}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
