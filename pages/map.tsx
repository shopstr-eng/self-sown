import Head from "next/head";
import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/router";
import type { GetServerSideProps } from "next";
import InfoPageFooter from "@/components/info-page-footer";
import { CATEGORIES } from "@/utils/STATIC-VARIABLES";
import { SITE_URL } from "@/utils/site-url";
import { setPublicCatalogCacheHeaders } from "@/utils/seo/public-cache-headers";
import type { MapSearchResult } from "@/utils/map/producer-map";

const TITLE = "Producer Map: Find Local Farms | Self-sown";
const DESCRIPTION =
  "Find Self-sown producers by public location, category, pickup and delivery. Locations stay at the same coarse labels the marketplace shows.";
const MAP_PATH = "/map";

type MapPageProps = {
  initial: MapSearchResult | null;
  error: string | null;
};

export const getServerSideProps: GetServerSideProps<MapPageProps> = async (
  context
) => {
  setPublicCatalogCacheHeaders(context.req, context.res);
  try {
    const { parseMapSearchInput, searchMap } =
      await import("@/utils/map/producer-map");
    const initial = await searchMap(
      parseMapSearchInput(context.query as Record<string, unknown>)
    );
    return { props: { initial, error: null } };
  } catch (error) {
    return {
      props: {
        initial: null,
        error: error instanceof Error ? error.message : "Map search failed",
      },
    };
  }
};

export default function ProducerMapPage({ initial, error }: MapPageProps) {
  const router = useRouter();
  const [location, setLocation] = useState(initial?.query.location ?? "");
  const [lat, setLat] = useState(
    initial?.query.lat !== undefined ? String(initial.query.lat) : ""
  );
  const [lng, setLng] = useState(
    initial?.query.lng !== undefined ? String(initial.query.lng) : ""
  );
  const [radiusMiles, setRadiusMiles] = useState(
    initial?.query.radiusMiles !== undefined
      ? String(initial.query.radiusMiles)
      : ""
  );
  const [category, setCategory] = useState(initial?.query.category ?? "");
  const [query, setQuery] = useState(initial?.query.query ?? "");
  const [pickup, setPickup] = useState(Boolean(initial?.query.pickup));
  const [delivery, setDelivery] = useState(Boolean(initial?.query.delivery));

  const producers = initial?.producers ?? [];
  const summary = useMemo(() => {
    if (!initial) return "";
    const noun = initial.total === 1 ? "producer" : "producers";
    return `${initial.total} ${noun}`;
  }, [initial]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (location.trim()) params.set("location", location.trim());
    if (lat.trim()) params.set("lat", lat.trim());
    if (lng.trim()) params.set("lng", lng.trim());
    if (radiusMiles.trim()) params.set("radiusMiles", radiusMiles.trim());
    if (category) params.set("category", category);
    if (query.trim()) params.set("q", query.trim());
    if (pickup) params.set("pickup", "1");
    if (delivery) params.set("delivery", "1");
    const qs = params.toString();
    void router.push(qs ? `${MAP_PATH}?${qs}` : MAP_PATH);
  }

  return (
    <>
      <Head>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={`${SITE_URL}${MAP_PATH}`} />
      </Head>
      <div className="min-h-screen bg-white font-sans text-black">
        <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
          <h1 className="text-4xl font-black md:text-5xl">Producer map</h1>
          <p className="mt-4 max-w-3xl text-lg leading-relaxed text-zinc-800">
            Search farms and makers by the same public location labels the
            marketplace shows. Pickup street addresses stay private.
          </p>

          <form
            className="shadow-neo mt-8 grid gap-4 rounded-lg border-2 border-black bg-white p-6 md:grid-cols-2"
            onSubmit={onSubmit}
          >
            <label className="block">
              <span className="font-bold">Place name</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Washington or Port Angeles, WA"
              />
            </label>
            <label className="block">
              <span className="font-bold">Category</span>
              <select
                className="mt-2 w-full rounded-md border-2 border-black bg-white px-3 py-2"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">All categories</option>
                {CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-bold">Latitude</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={lat}
                onChange={(event) => setLat(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="font-bold">Longitude</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={lng}
                onChange={(event) => setLng(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="font-bold">Radius (miles)</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                inputMode="decimal"
                value={radiusMiles}
                onChange={(event) => setRadiusMiles(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="font-bold">Keyword</span>
              <input
                className="mt-2 w-full rounded-md border-2 border-black px-3 py-2"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={pickup}
                onChange={(event) => setPickup(event.target.checked)}
              />
              Pickup
            </label>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={delivery}
                onChange={(event) => setDelivery(event.target.checked)}
              />
              Delivery
            </label>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="bg-primary-yellow rounded-md border-2 border-black px-4 py-2 font-bold"
              >
                Search producers
              </button>
            </div>
          </form>

          {error ? (
            <p className="mt-6 font-bold text-red-800" role="alert">
              {error}
            </p>
          ) : (
            <section className="mt-8">
              <h2 className="text-2xl font-black">{summary}</h2>
              {producers.length === 0 ? (
                <p className="mt-4 text-zinc-700">No producers found.</p>
              ) : null}
              <ul className="mt-4 space-y-4">
                {producers.map((producer) => (
                  <li
                    key={producer.pubkey}
                    className="shadow-neo rounded-lg border-2 border-black bg-white p-4"
                  >
                    <Link
                      href={producer.stallUrl}
                      className="text-xl font-black hover:underline"
                    >
                      {producer.name}
                    </Link>
                    <p className="mt-1 text-zinc-700">
                      {producer.location || "Location not listed"}
                      {producer.distanceMiles !== null
                        ? ` · ${producer.distanceMiles} miles`
                        : ""}
                    </p>
                    <p className="mt-1 text-sm text-zinc-600">
                      {producer.categories.join(", ") || "No categories"}
                      {producer.pickup ? " · Pickup" : ""}
                      {producer.delivery ? " · Delivery" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <InfoPageFooter />
      </div>
    </>
  );
}
