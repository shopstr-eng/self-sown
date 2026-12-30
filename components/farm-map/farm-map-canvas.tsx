import { useEffect, useMemo, useRef, useState } from "react";
import Map, { Marker, NavigationControl, type MapRef } from "react-map-gl/maplibre";
import { setWorkerUrl } from "maplibre-gl";
import type { FarmMapListingDetail, FarmMapPin } from "@self-sown/domain";
import { FarmPinMarker, OffFarmPinMarker } from "./pin-markers";
import { FarmMapLoadError } from "./map-states";
import "maplibre-gl/dist/maplibre-gl.css";

if (typeof window !== "undefined") {
  setWorkerUrl("/maplibre-gl-worker.mjs");
}

const DEFAULT_STYLE = "https://tiles.openfreemap.org/styles/liberty";

function clusterPins(listings: FarmMapPin[]) {
  const used = new Set<string>();
  const items: Array<
    | { type: "pin"; listing: FarmMapPin }
    | { type: "cluster"; id: string; lat: number; lng: number; count: number }
  > = [];
  for (const listing of listings) {
    if (used.has(listing.id)) continue;
    const group = listings.filter(
      (other) =>
        !used.has(other.id) &&
        Math.abs(other.lat - listing.lat) < 0.012 &&
        Math.abs(other.lng - listing.lng) < 0.012
    );
    if (group.length >= 3) {
      for (const member of group) used.add(member.id);
      items.push({
        type: "cluster",
        id: `cluster-${listing.id}`,
        lat: group.reduce((sum, member) => sum + member.lat, 0) / group.length,
        lng: group.reduce((sum, member) => sum + member.lng, 0) / group.length,
        count: group.length,
      });
    } else {
      used.add(listing.id);
      items.push({ type: "pin", listing });
    }
  }
  return items;
}

export default function FarmMapCanvas({
  listings,
  selected,
  styleUrl,
  onSelect,
  onMoveEnd,
}: {
  listings: FarmMapPin[];
  selected: FarmMapListingDetail | null;
  styleUrl?: string;
  onSelect: (slug: string) => void;
  onMoveEnd?: (bbox: {
    west: number;
    south: number;
    east: number;
    north: number;
  }) => void;
}) {
  const mapRef = useRef<MapRef>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const center = useMemo(() => {
    if (selected) return { latitude: selected.lat, longitude: selected.lng };
    if (listings[0]) return { latitude: listings[0].lat, longitude: listings[0].lng };
    return { latitude: 39.8283, longitude: -98.5795 };
  }, [listings, selected]);

  useEffect(() => {
    setFailed(false);
  }, [styleUrl]);

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const points: Array<[number, number]> = selected
      ? [
          [selected.lng, selected.lat],
          ...selected.locations
            .filter((location) => location.lat != null && location.lng != null)
            .map((location) => [location.lng!, location.lat!] as [number, number]),
        ]
      : listings.map((listing) => [listing.lng, listing.lat]);
    if (points.length === 0) return;
    const lngs = points.map((point) => point[0]);
    const lats = points.map((point) => point[1]);
    mapRef.current.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 48, maxZoom: 11, duration: 0 }
    );
  }, [ready, listings, selected]);

  if (failed) {
    return <FarmMapLoadError onRetry={() => setFailed(false)} />;
  }

  return (
    <div className="relative h-full min-h-[320px] bg-earth-sand">
      {!ready ? (
        <p className="absolute inset-0 z-10 flex items-center justify-center text-sm font-semibold text-black">
          Loading map
        </p>
      ) : null}
      <Map
        ref={mapRef}
        initialViewState={{ ...center, zoom: listings.length ? 6 : 3 }}
        mapStyle={styleUrl || DEFAULT_STYLE}
        style={{ width: "100%", height: "100%" }}
        attributionControl={{ compact: true }}
        onLoad={() => setReady(true)}
        onError={() => setFailed(true)}
        onMoveEnd={(event) => {
          const bounds = event.target.getBounds();
          onMoveEnd?.({
            west: bounds.getWest(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            north: bounds.getNorth(),
          });
        }}
      >
        <NavigationControl position="top-right" />
        {clusterPins(listings).map((item) =>
          item.type === "cluster" ? (
            <Marker
              key={item.id}
              latitude={item.lat}
              longitude={item.lng}
              anchor="center"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-black bg-white text-sm font-bold text-black">
                {item.count}
              </span>
            </Marker>
          ) : (
            <Marker
              key={item.listing.id}
              latitude={item.listing.lat}
              longitude={item.listing.lng}
              anchor="bottom"
              onClick={(event) => {
                event.originalEvent.stopPropagation();
                onSelect(item.listing.slug);
              }}
            >
              <FarmPinMarker
                listing={item.listing}
                selected={selected?.slug === item.listing.slug}
              />
            </Marker>
          )
        )}
        {selected?.locations.map((location) =>
          location.lat != null && location.lng != null ? (
            <Marker
              key={location.id}
              latitude={location.lat}
              longitude={location.lng}
              anchor="center"
            >
              <OffFarmPinMarker name={location.name} />
            </Marker>
          ) : null
        )}
      </Map>
      <p className="absolute bottom-1 left-2 text-[12px] text-black">
        © OpenStreetMap contributors
      </p>
    </div>
  );
}
