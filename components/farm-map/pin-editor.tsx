import { useState } from "react";
import dynamic from "next/dynamic";
import type { FarmMapMyPin } from "@self-sown/domain";

const FarmMapCanvas = dynamic(() => import("./farm-map-canvas"), {
  ssr: false,
});

export default function PinEditor({
  pin,
  onChange,
}: {
  pin: FarmMapMyPin;
  onChange: (next: Partial<FarmMapMyPin>) => void;
}) {
  const [query, setQuery] = useState(pin.address ?? "");
  const [error, setError] = useState<string | null>(null);

  const findOnMap = async () => {
    setError(null);
    const response = await fetch(
      `/api/map/geocode?q=${encodeURIComponent(query)}`
    );
    const body = await response.json();
    if (!response.ok) {
      setError(
        body.error ||
          "We couldn't find that address. Check the spelling or drag the pin to your farm."
      );
      return;
    }
    onChange({
      address: query,
      lat: body.result.lat,
      lng: body.result.lng,
    });
  };

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-sm font-semibold">
          Farm address or town
        </span>
        <div className="flex flex-wrap gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 rounded-md border-2 border-black px-3 py-2"
          />
          <button
            type="button"
            onClick={() => void findOnMap()}
            className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
          >
            Find on map
          </button>
        </div>
      </label>
      {error ? (
        <p className="text-sm font-semibold text-red-700">{error}</p>
      ) : null}
      <div className="h-64 overflow-hidden rounded-md border-2 border-black">
        {pin.lat != null && pin.lng != null ? (
          <FarmMapCanvas
            listings={[
              {
                id: pin.id ?? "draft",
                slug: pin.slug ?? "draft",
                name: pin.name,
                lat: pin.lat,
                lng: pin.lng,
                kind: "self_sown",
                listingKind: "farm",
                claimStatus: "claimed",
                selfSown: true,
                rawMilk: false,
                regenerative: false,
                products: [],
                city: pin.city,
                region: pin.region,
                precision: pin.precision,
                stallSlug: pin.stallSlug,
                distanceMiles: null,
              },
            ]}
            selected={null}
            onSelect={() => undefined}
          />
        ) : (
          <div className="bg-earth-sand flex h-full items-center justify-center text-sm">
            Find an address to place the pin
          </div>
        )}
      </div>
    </div>
  );
}
