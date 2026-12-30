import type { FarmMapSuggestion } from "@self-sown/domain";
import Link from "next/link";

export default function ClaimSuggestions({
  suggestions,
  heading = "Pins that may be your farm",
}: {
  suggestions: FarmMapSuggestion[];
  heading?: string;
}) {
  if (suggestions.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold text-black">{heading}</h2>
      <ul className="overflow-hidden rounded-md border-2 border-black bg-white">
        {suggestions.map((suggestion) => (
          <li
            key={suggestion.id}
            className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-black px-4 py-3 last:border-b-0"
          >
            <div>
              <p className="font-semibold text-black">{suggestion.name}</p>
              <p className="text-sm text-gray-700">
                {[suggestion.city, suggestion.region]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              {suggestion.source ? (
                <p className="text-sm text-gray-700">{suggestion.source}</p>
              ) : null}
              <p className="text-sm text-gray-700">
                {suggestion.reasons.join(" ")}
              </p>
            </div>
            <Link
              href={`/farms/${suggestion.slug}/claim`}
              className="rounded-md border-2 border-black bg-black px-3 py-2 text-sm font-semibold text-white"
            >
              Claim this pin
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
