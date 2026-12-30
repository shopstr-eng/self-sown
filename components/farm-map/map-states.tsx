export function FarmMapSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="h-20 rounded-md border-2 border-black bg-white"
        />
      ))}
    </div>
  );
}

export function FarmMapEmpty({
  onClear,
  onWiden,
}: {
  onClear: () => void;
  onWiden?: () => void;
}) {
  return (
    <div className="rounded-md border-2 border-black bg-white p-6">
      <p className="font-semibold text-black">No farms match these filters.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
          onClick={onClear}
        >
          Clear filters
        </button>
        {onWiden ? (
          <button
            type="button"
            className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold text-black"
            onClick={onWiden}
          >
            Search a wider area
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function FarmMapLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-full min-h-[280px] items-center justify-center bg-earth-sand p-6">
      <div className="max-w-sm text-center">
        <p className="font-semibold text-black">
          The map couldn&apos;t load. The list below still works.
        </p>
        <button
          type="button"
          className="mt-4 rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
          onClick={onRetry}
        >
          Try the map again
        </button>
      </div>
    </div>
  );
}
