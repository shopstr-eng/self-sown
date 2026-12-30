import { ChevronRightIcon, BuildingStorefrontIcon } from "@heroicons/react/24/outline";
import type { FarmMapPin } from "@self-sown/domain";
import Link from "next/link";
import { joinClassNames } from "@/utils/class-names";

export default function FarmListRow({
  listing,
  selected,
  onSelect,
}: {
  listing: FarmMapPin;
  selected: boolean;
  onSelect: (slug: string) => void;
}) {
  const town = [listing.city, listing.region].filter(Boolean).join(", ");
  return (
    <Link
      href={`/farms/${listing.slug}`}
      onClick={(event) => {
        event.preventDefault();
        onSelect(listing.slug);
      }}
      className={joinClassNames(
        "flex min-h-[44px] items-center gap-3 border-b-2 border-black px-4 py-3 hover:bg-earth-sand active:bg-earth-sand",
        selected ? "bg-earth-sand" : "bg-white"
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-black">{listing.name}</span>
          {listing.selfSown ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-primary-yellow px-2 py-0.5 text-xs font-semibold text-black">
              <BuildingStorefrontIcon className="h-3.5 w-3.5" />
              Self-sown
            </span>
          ) : (
            <span className="text-xs text-gray-600">Unclaimed</span>
          )}
        </div>
        {town ? <p className="text-sm text-gray-700">{town}</p> : null}
      </div>
      {listing.distanceMiles != null ? (
        <span className="w-16 text-right text-sm tabular-nums text-black">
          {listing.distanceMiles.toFixed(1)} mi
        </span>
      ) : null}
      <ChevronRightIcon className="h-4 w-4 shrink-0" />
    </Link>
  );
}
