import Link from "next/link";
import { BuildingStorefrontIcon, PhotoIcon } from "@heroicons/react/24/outline";
import {
  FARM_MAP_PRODUCT_LABELS,
  type FarmMapListingDetail,
  type FarmMapOffFarmLocation,
} from "@self-sown/domain";
import OffFarmLocations from "./off-farm-locations";

export default function FarmDetail({
  listing,
  heading = "h1",
  onBack,
  onSelectLocation,
}: {
  listing: FarmMapListingDetail;
  heading?: "h1" | "h2";
  onBack?: () => void;
  onSelectLocation?: (location: FarmMapOffFarmLocation) => void;
}) {
  const Heading = heading;
  const town = [listing.city, listing.region].filter(Boolean).join(", ");
  return (
    <article className="shadow-neo rounded-md border-2 border-black bg-white p-4">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="mb-3 text-sm font-semibold underline"
        >
          Back to results
        </button>
      ) : null}
      <div className="bg-earth-sand mb-4 aspect-video overflow-hidden rounded-md border-2 border-black">
        {listing.imageUrl ? (
          // Directory and stall images are not on the next/image allow-list.

          <img
            src={listing.imageUrl}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <PhotoIcon className="h-10 w-10 text-gray-500" aria-hidden="true" />
          </div>
        )}
      </div>
      <Heading className="text-2xl font-bold text-black">
        {listing.name}
      </Heading>
      {town ? <p className="mt-1 text-sm text-gray-700">{town}</p> : null}
      {listing.selfSown ? (
        <p className="bg-primary-yellow mt-2 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-semibold text-black">
          <BuildingStorefrontIcon className="h-4 w-4" />
          Self-sown seller
        </p>
      ) : (
        <p className="mt-2 text-sm text-gray-700">Unclaimed</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {listing.products.map((product) => (
          <span
            key={product}
            className="rounded-md border-2 border-black bg-white px-2 py-1 text-sm"
          >
            {FARM_MAP_PRODUCT_LABELS[product]}
          </span>
        ))}
        {listing.rawMilk ? (
          <span className="rounded-md border-2 border-black bg-white px-2 py-1 text-sm">
            Raw milk
          </span>
        ) : null}
        {listing.regenerative ? (
          <span className="rounded-md border-2 border-black bg-white px-2 py-1 text-sm">
            Regenerative
          </span>
        ) : null}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        {listing.stallSlug ? (
          <Link
            href={`/stall/${listing.stallSlug}`}
            className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
          >
            Visit stall
          </Link>
        ) : listing.claimStatus === "claimed" ? (
          <p className="text-sm text-black">
            This listing is managed by its owner
          </p>
        ) : (
          <>
            <Link
              href={`/farms/${listing.slug}/claim`}
              className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
            >
              Claim this listing
            </Link>
            <Link
              href={`/farms/${listing.slug}/remove`}
              className="self-center text-sm font-semibold underline"
            >
              Request removal
            </Link>
          </>
        )}
      </div>
      {listing.claimStatus === "claimed" && !listing.selfSown ? (
        <p className="mt-3">
          <Link
            href={`/farms/${listing.slug}/claim`}
            className="text-sm underline"
          >
            Report a problem with this listing
          </Link>
        </p>
      ) : null}
      <div className="mt-6 space-y-1 text-sm text-black">
        {listing.phone ? (
          <p>
            <a href={`tel:${listing.phone}`} className="underline">
              {listing.phone}
            </a>
          </p>
        ) : null}
        {listing.email ? (
          <p>
            <a href={`mailto:${listing.email}`} className="underline">
              {listing.email}
            </a>
          </p>
        ) : null}
        {listing.website ? (
          <p>
            <a
              href={listing.website}
              className="underline"
              target="_blank"
              rel="noreferrer"
            >
              {listing.website.replace(/^https?:\/\//, "")}
            </a>
          </p>
        ) : null}
      </div>
      <div className="mt-6">
        <OffFarmLocations
          locations={listing.locations}
          onSelect={onSelectLocation}
        />
      </div>
      <div className="mt-6 space-y-1 text-sm text-gray-700">
        {listing.sources[0] ? (
          <p>
            Listed from{" "}
            {listing.sources[0].sourceUrl ? (
              <a href={listing.sources[0].sourceUrl} className="underline">
                {listing.sources[0].sourceName}
              </a>
            ) : (
              listing.sources[0].sourceName
            )}
          </p>
        ) : null}
        {listing.precision !== "exact" ? <p>Approximate area shown</p> : null}
      </div>
    </article>
  );
}
