import { useEffect, useMemo, useRef, useState } from "react";
import MapView, {
  Marker,
  NavigationControl,
  type MapRef,
} from "react-map-gl/maplibre";
import { setWorkerUrl } from "maplibre-gl";
import type { FarmMapListingDetail, FarmMapPin } from "@self-sown/domain";
import { FarmPinMarker, OffFarmPinMarker } from "./pin-markers";
import { FarmMapLoadError } from "./map-states";
import "maplibre-gl/dist/maplibre-gl.css";

if (typeof window !== "undefined") {
  setWorkerUrl("/maplibre-gl-worker.mjs");
}

const DEFAULT_STYLE = "https://tiles.openfreemap.org/styles/liberty";

function clusterPins(listings: FarmMapPin[], zoom: number) {
  const cell = zoom < 5 ? 2 : zoom < 7 ? 0.6 : zoom < 10 ? 0.12 : 0.03;
  const buckets = new Map<string, FarmMapPin[]>();
  for (const listing of listings) {
    const key = `${Math.round(listing.lat / cell)}:${Math.round(listing.lng / cell)}`;
    const group = buckets.get(key) ?? [];
    group.push(listing);
    buckets.set(key, group);
  }
  const items: Array<
    | { type: "pin"; listing: FarmMapPin }
    | { type: "cluster"; id: string; lat: number; lng: number; count: number }
  > = [];
  for (const [key, group] of buckets) {
    if (group.length >= 3) {
      items.push({
        type: "cluster",
        id: `cluster-${key}`,
        lat: group.reduce((sum, member) => sum + member.lat, 0) / group.length,
        lng: group.reduce((sum, member) => sum + member.lng, 0) / group.length,
        count: group.length,
      });
    } else {
      for (const listing of group) items.push({ type: "pin", listing });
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
  const [zoom, setZoom] = useState(listings.length ? 4 : 3);
  const center = useMemo(() => {
    if (selected) return { latitude: selected.lat, longitude: selected.lng };
    if (listings[0])
      return { latitude: listings[0].lat, longitude: listings[0].lng };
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
            .map(
              (location) => [location.lng!, location.lat!] as [number, number]
            ),
        ]
      : listings.map((listing) => [listing.lng, listing.lat]);
    if (points.length === 0) return;
    let west = points[0]![0];
    let east = points[0]![0];
    let south = points[0]![1];
    let north = points[0]![1];
    for (const [lng, lat] of points) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    mapRef.current.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 48, maxZoom: 11, duration: 0 }
    );
  }, [ready, listings, selected]);

  if (failed) {
    return <FarmMapLoadError onRetry={() => setFailed(false)} />;
  }

  return (
    <div className="bg-earth-sand relative h-full min-h-[320px]">
      {!ready ? (
        <p className="absolute inset-0 z-10 flex items-center justify-center text-sm font-semibold text-black">
          Loading map
        </p>
      ) : null}
      <MapView
        ref={mapRef}
        initialViewState={{ ...center, zoom: listings.length ? 4 : 3 }}
        mapStyle={styleUrl || DEFAULT_STYLE}
        style={{ width: "100%", height: "100%" }}
        attributionControl={{ compact: true }}
        onLoad={() => setReady(true)}
        onError={() => setFailed(true)}
        onMoveEnd={(event) => {
          setZoom(event.viewState.zoom);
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
        {clusterPins(listings, zoom).map((item) =>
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
      </MapView>
      <p className="absolute bottom-1 left-2 text-[12px] text-black">
        © OpenStreetMap contributors
      </p>
    </div>
  );
}
