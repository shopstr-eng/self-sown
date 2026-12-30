import type { FarmMapPin } from "@self-sown/domain";
import FarmListRow from "./farm-list-row";
import { FarmMapEmpty, FarmMapSkeleton } from "./map-states";

export default function FarmList({
  listings,
  loading,
  selectedSlug,
  onSelect,
  onClear,
  onWiden,
  onShowMore,
}: {
  listings: FarmMapPin[];
  loading: boolean;
  selectedSlug: string;
  onSelect: (slug: string) => void;
  onClear: () => void;
  onWiden?: () => void;
  onShowMore?: () => void;
}) {
  if (loading) return <FarmMapSkeleton />;
  if (listings.length === 0) {
    return <FarmMapEmpty onClear={onClear} onWiden={onWiden} />;
  }
  return (
    <div className="overflow-hidden rounded-md border-2 border-black bg-white">
      {listings.map((listing) => (
        <FarmListRow
          key={listing.id}
          listing={listing}
          selected={listing.slug === selectedSlug}
          onSelect={onSelect}
        />
      ))}
      {onShowMore ? (
        <button
          type="button"
          onClick={onShowMore}
          className="w-full px-4 py-3 text-sm font-semibold text-black"
        >
          Show more
        </button>
      ) : null}
    </div>
  );
}
