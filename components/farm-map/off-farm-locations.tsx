import type { FarmMapOffFarmLocation } from "@self-sown/domain";
import { FARM_MAP_LOCATION_TYPE_LABELS } from "@self-sown/domain";

export default function OffFarmLocations({
  locations,
  onSelect,
}: {
  locations: FarmMapOffFarmLocation[];
  onSelect?: (location: FarmMapOffFarmLocation) => void;
}) {
  if (locations.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 text-base font-bold text-black">
        Where to find them
      </h3>
      <ul className="divide-y divide-gray-200">
        {locations.map((location) => (
          <li key={location.id}>
            <button
              type="button"
              className="hover:bg-earth-sand flex w-full items-start justify-between gap-3 py-3 text-left"
              onClick={() => onSelect?.(location)}
            >
              <span>
                <span className="block font-semibold text-black">
                  {location.name}
                </span>
                <span className="block text-sm text-gray-700">
                  {FARM_MAP_LOCATION_TYPE_LABELS[location.locationType]}
                </span>
                {location.address || location.city ? (
                  <span className="block text-sm text-gray-700">
                    {[location.address, location.city, location.region]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                ) : null}
                {location.schedule ? (
                  <span className="block text-sm text-gray-700">
                    {location.schedule}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
