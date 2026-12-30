import { BuildingStorefrontIcon, ShoppingBagIcon } from "@heroicons/react/24/outline";
import type { FarmMapPin } from "@self-sown/domain";
import { joinClassNames } from "@/utils/class-names";

export function FarmPinMarker({
  listing,
  selected,
}: {
  listing: FarmMapPin;
  selected: boolean;
}) {
  const selfSown = listing.selfSown;
  const size = selfSown ? 36 : 30;
  return (
    <div
      aria-label={
        selfSown ? listing.name + ", Self-sown seller" : listing.name
      }
      className="relative"
      style={{ width: size, height: size + 8 }}
    >
      {listing.precision !== "exact" ? (
        <span className="absolute -inset-3 rounded-full border-2 border-dashed border-primary-green bg-earth-sand/60" />
      ) : null}
      <span
        className={joinClassNames(
          "relative flex items-center justify-center rounded-t-full border-black",
          selfSown ? "bg-primary-yellow" : "bg-white"
        )}
        style={{
          width: size,
          height: size,
          borderWidth: selected ? 3 : 2,
          transform: selected ? "translateY(-2px)" : undefined,
          borderBottomLeftRadius: 2,
          borderBottomRightRadius: 2,
        }}
      >
        {selfSown ? (
          <BuildingStorefrontIcon className="h-4 w-4 text-primary-green" />
        ) : (
          <span className="h-2 w-2 rounded-full bg-black" />
        )}
      </span>
    </div>
  );
}

export function OffFarmPinMarker({ name }: { name: string }) {
  return (
    <span
      aria-label={`${name}, Off-farm location`}
      className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-black bg-white"
    >
      <ShoppingBagIcon className="h-3.5 w-3.5 text-black" />
    </span>
  );
}
