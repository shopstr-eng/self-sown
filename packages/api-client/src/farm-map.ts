import type {
  FarmMapMyPin,
  FarmMapOffFarmLocation,
  FarmMapSuggestion,
} from "@self-sown/domain";

export interface FarmMapApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function createFarmMapApiClient(options: FarmMapApiClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(
    path: string,
    init: RequestInit & { signedEvent?: string }
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.signedEvent) headers.set("x-signed-event", init.signedEvent);
    const response = await fetchImpl(`${baseUrl}${path}`, { ...init, headers });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        (body as { error?: string }).error || "Farm map request failed."
      );
    }
    return body as T;
  }

  return {
    getMyPin(signedEvent: string, pubkey: string) {
      return request<{ pin: FarmMapMyPin }>(
        `/api/map/my-pin?pubkey=${encodeURIComponent(pubkey)}`,
        { method: "GET", signedEvent }
      );
    },
    saveMyPin(
      signedEvent: string,
      pin: Partial<FarmMapMyPin> & { lat: number; lng: number }
    ) {
      return request<{ pin: FarmMapMyPin }>("/api/map/my-pin", {
        method: "PUT",
        signedEvent,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pin),
      });
    },
    getSuggestions(signedEvent: string, pubkey: string) {
      return request<{ suggestions: FarmMapSuggestion[] }>(
        `/api/map/claim/suggestions?pubkey=${encodeURIComponent(pubkey)}`,
        { method: "GET", signedEvent }
      );
    },
    startClaim(
      signedEvent: string,
      listingId: string,
      method: string,
      extra?: Record<string, unknown>
    ) {
      return request<{ claimId: string; token?: string; status: string }>(
        "/api/map/claims",
        {
          method: "POST",
          signedEvent,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ listingId, method, ...extra }),
        }
      );
    },
    verifyClaim(signedEvent: string, claimId: string, code?: string) {
      return request<{ status: string }>(`/api/map/claims/${claimId}/verify`, {
        method: "POST",
        signedEvent,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
    },
    saveLocation(
      signedEvent: string,
      location: Partial<FarmMapOffFarmLocation> & {
        name: string;
        locationType: string;
      }
    ) {
      return request<{ location: FarmMapOffFarmLocation }>(
        "/api/map/my-pin/locations",
        {
          method: "POST",
          signedEvent,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(location),
        }
      );
    },
  };
}
