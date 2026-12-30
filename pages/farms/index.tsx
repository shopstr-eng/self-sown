import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Head from "next/head";
import type { GetServerSideProps } from "next";
import type {
  FarmMapListingDetail,
  FarmMapListResponse,
  FarmMapPin,
} from "@self-sown/domain";
import FarmFilters from "@/components/farm-map/farm-filters";
import FarmList from "@/components/farm-map/farm-list";
import FarmDetail from "@/components/farm-map/farm-detail";
import MapLegend from "@/components/farm-map/map-legend";
import {
  emptyFarmMapFilters,
  farmMapFiltersToSearchParams,
  parseFarmMapQuery,
  type FarmMapUrlFilters,
} from "@/utils/farm-map/url-filters";
import { replaceSearchParams } from "@/utils/replace-query";
import { getListingBySlug, listPublicListings } from "@/utils/farm-map/queries";

const FarmMapCanvas = dynamic(
  () => import("@/components/farm-map/farm-map-canvas"),
  { ssr: false }
);

export const getServerSideProps: GetServerSideProps = async (context) => {
  const filters = parseFarmMapQuery(context.query);
  const result = await listPublicListings(filters, 50, null);
  const selected = filters.pin ? await getListingBySlug(filters.pin) : null;
  return {
    props: {
      initialFilters: filters,
      initialResult: result,
      initialSelected: selected,
      mapStyleUrl:
        process.env.MAP_STYLE_URL ||
        "https://tiles.openfreemap.org/styles/liberty",
    },
  };
};

export default function FarmMapPage({
  initialFilters,
  initialResult,
  initialSelected,
  mapStyleUrl,
}: {
  initialFilters: FarmMapUrlFilters;
  initialResult: FarmMapListResponse;
  initialSelected: FarmMapListingDetail | null;
  mapStyleUrl: string;
}) {
  const [filters, setFilters] = useState(initialFilters);
  const [listings, setListings] = useState<FarmMapPin[]>(
    initialResult.listings
  );
  const [total, setTotal] = useState(initialResult.total);
  const [selected, setSelected] = useState<FarmMapListingDetail | null>(
    initialSelected
  );
  const [loading, setLoading] = useState(false);
  const [moved, setMoved] = useState(false);
  const [pendingBbox, setPendingBbox] =
    useState<FarmMapUrlFilters["bbox"]>(null);
  const [mobileView, setMobileView] = useState<"map" | "list">(
    initialFilters.view
  );
  const listTone = mobileView === "list" ? "bg-primary-yellow" : "bg-white";
  const mapTone = mobileView === "map" ? "bg-primary-yellow" : "bg-white";
  const listPaneClass = mobileView === "map" ? "hidden md:block" : "";
  const mapPaneClass = mobileView === "list" ? "hidden md:block" : "";

  const applyFilters = useCallback(async (next: FarmMapUrlFilters) => {
    setFilters(next);
    replaceSearchParams(farmMapFiltersToSearchParams(next));
    setLoading(true);
    try {
      const params = new URLSearchParams();
      const serialized = farmMapFiltersToSearchParams(next);
      for (const [key, value] of Object.entries(serialized)) {
        if (value) params.set(key, value);
      }
      const response = await fetch(`/api/map/listings?${params.toString()}`);
      const body = (await response.json()) as FarmMapListResponse;
      setListings(body.listings ?? []);
      setTotal(body.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  const selectPin = async (slug: string) => {
    const next = { ...filters, pin: slug };
    setFilters(next);
    replaceSearchParams(farmMapFiltersToSearchParams(next));
    const response = await fetch(`/api/map/listings/${slug}`);
    if (!response.ok) return;
    const body = await response.json();
    setSelected(body.listing);
  };

  useEffect(() => {
    if (filters.pin && !selected) {
      void selectPin(filters.pin);
    }
    // Initial pin is loaded from SSR.
  }, []);

  const clearFilters = () => {
    void applyFilters({ ...emptyFarmMapFilters(), view: filters.view });
    setSelected(null);
  };

  const list = useMemo(
    () => (
      <FarmList
        listings={listings}
        loading={loading}
        selectedSlug={selected?.slug ?? ""}
        onSelect={(slug) => void selectPin(slug)}
        onClear={clearFilters}
        onWiden={
          filters.dist
            ? () =>
                void applyFilters({
                  ...filters,
                  dist:
                    filters.dist === 100
                      ? 100
                      : (((filters.dist ?? 10) *
                          2) as FarmMapUrlFilters["dist"]),
                })
            : undefined
        }
      />
    ),
    [listings, loading, selected, filters]
  );

  return (
    <>
      <Head>
        <title>Farm map</title>
        <meta
          name="description"
          content="Find farms and food businesses and the products they sell."
        />
      </Head>
      <div className="bg-earth-cream min-h-screen pt-24 pb-10">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h1 className="text-3xl font-bold text-black">Farm map</h1>
            <p className="text-sm text-black tabular-nums">{total} results</p>
          </div>
          <FarmFilters
            filters={filters}
            onChange={(partial) =>
              void applyFilters({ ...filters, ...partial })
            }
          />
          <MapLegend />
          <div className="flex gap-2 md:hidden">
            <button
              type="button"
              className={`rounded-md border-2 border-black px-3 py-2 text-sm font-semibold ${listTone}`}
              onClick={() => {
                setMobileView("list");
                void applyFilters({ ...filters, view: "list" });
              }}
            >
              List
            </button>
            <button
              type="button"
              className={`rounded-md border-2 border-black px-3 py-2 text-sm font-semibold ${mapTone}`}
              onClick={() => {
                setMobileView("map");
                void applyFilters({ ...filters, view: "map" });
              }}
            >
              Map
            </button>
          </div>
          <div className="grid min-h-[640px] gap-4 lg:grid-cols-[420px_1fr]">
            <div className={listPaneClass}>
              {selected ? (
                <FarmDetail
                  listing={selected}
                  heading="h2"
                  onBack={() => {
                    setSelected(null);
                    void applyFilters({ ...filters, pin: "" });
                  }}
                />
              ) : (
                list
              )}
            </div>
            <div
              className={`relative min-h-[420px] overflow-hidden rounded-md border-2 border-black ${mapPaneClass}`}
            >
              {moved ? (
                <button
                  type="button"
                  className="absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-md border-2 border-black bg-white px-3 py-2 text-sm font-semibold"
                  onClick={() => {
                    if (!pendingBbox) return;
                    setMoved(false);
                    void applyFilters({ ...filters, bbox: pendingBbox });
                  }}
                >
                  Search this area
                </button>
              ) : null}
              <button
                type="button"
                className="absolute top-3 left-3 z-20 rounded-md border-2 border-black bg-white px-3 py-2 text-sm font-semibold"
                onClick={() => {
                  if (!navigator.geolocation) return;
                  navigator.geolocation.getCurrentPosition((position) => {
                    void applyFilters({
                      ...filters,
                      near: {
                        lat: position.coords.latitude,
                        lng: position.coords.longitude,
                      },
                      dist: filters.dist ?? 25,
                    });
                  });
                }}
              >
                Near me
              </button>
              <FarmMapCanvas
                listings={listings}
                selected={selected}
                styleUrl={mapStyleUrl}
                onSelect={(slug) => void selectPin(slug)}
                onMoveEnd={(bbox) => {
                  setPendingBbox(bbox);
                  setMoved(true);
                }}
              />
              {selected && mobileView === "map" ? (
                <div className="absolute right-0 bottom-0 left-0 z-20 max-h-[50%] overflow-auto md:hidden">
                  <FarmDetail
                    listing={selected}
                    heading="h2"
                    onBack={() => setSelected(null)}
                  />
                </div>
              ) : null}
            </div>
          </div>
          <p className="text-sm text-gray-700">
            Sources include Raw Milk Institute, getrawmilk.com, Real Milk
            finder, and USDA Local Food Directories.{" "}
            <a href="/farms/request" className="underline">
              Request a listing
            </a>
          </p>
        </div>
      </div>
    </>
  );
}
