import type { NostrEvent } from "@/utils/types/types";
import { nextProductsOffset } from "@/utils/product-pagination";

export type ProductsPage = { events: NostrEvent[]; nextOffset: number | null };

// The app shell can start two product loads at once (initial load plus the
// deferred "full load" effect). Share one request per page while it is in
// flight so the server only does the work once.
const inFlight = new Map<string, Promise<ProductsPage | null>>();

function abortError(): Error {
  return Object.assign(new Error("Aborted"), { name: "AbortError" });
}

/**
 * Fetch one page of marketplace products from the server cache. Results are
 * already content-checked server-side. Returns null on a non-OK response.
 * An abort only stops this caller from waiting; a shared request continues
 * for any other caller.
 */
export function fetchProductsPage(
  offset: number,
  limit: number,
  signal?: AbortSignal
): Promise<ProductsPage | null> {
  if (signal?.aborted) return Promise.reject(abortError());
  const url = `/api/db/fetch-products?limit=${limit}&offset=${offset}`;
  let shared = inFlight.get(url);
  if (!shared) {
    shared = (async () => {
      const response = await fetch(url);
      if (!response.ok) return null;
      const events: NostrEvent[] = await response.json();
      return {
        events,
        nextOffset: nextProductsOffset(response, events.length, limit, offset),
      };
    })();
    const request = shared;
    inFlight.set(url, request);
    const clear = () => {
      if (inFlight.get(url) === request) inFlight.delete(url);
    };
    request.then(clear, clear);
  }
  if (!signal) return shared;
  const pending = shared;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    pending.then(
      (page) => {
        signal.removeEventListener("abort", onAbort);
        resolve(page);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}
