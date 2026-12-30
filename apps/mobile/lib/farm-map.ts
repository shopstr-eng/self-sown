import { createFarmMapApiClient } from "@self-sown/api-client";
import { signSellerEvent } from "@self-sown/nostr";
import type { SellerSession } from "@self-sown/domain";
import { getApiBaseUrl } from "@/lib/api-base-url";

const SIGNED_HTTP_REQUEST_KIND = 27235;
const client = createFarmMapApiClient({ baseUrl: getApiBaseUrl() });

async function sign(
  session: SellerSession,
  action: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string
) {
  const event = await signSellerEvent(session, {
    kind: SIGNED_HTTP_REQUEST_KIND,
    created_at: Math.floor(Date.now() / 1000),
    content: "",
    tags: [
      ["action", action],
      ["method", method],
      ["path", path],
      ["pubkey", session.pubkey],
    ],
  });
  return JSON.stringify(event);
}

export async function loadMyPin(session: SellerSession) {
  return client.getMyPin(
    await sign(session, "farm-map-pin-read", "GET", "/api/map/my-pin"),
    session.pubkey
  );
}

export async function saveMyPin(
  session: SellerSession,
  pin: {
    lat: number;
    lng: number;
    address?: string | null;
    precision?: "exact" | "area" | "town";
    visible?: boolean;
  }
) {
  return client.saveMyPin(
    await sign(session, "farm-map-pin-write", "PUT", "/api/map/my-pin"),
    pin
  );
}

export async function loadClaimSuggestions(session: SellerSession) {
  return client.getSuggestions(
    await sign(session, "farm-map-claim", "GET", "/api/map/claim/suggestions"),
    session.pubkey
  );
}

export async function startClaim(
  session: SellerSession,
  listingId: string,
  method: string,
  extra?: Record<string, unknown>
) {
  return client.startClaim(
    await sign(session, "farm-map-claim", "POST", "/api/map/claims"),
    listingId,
    method,
    extra
  );
}

export async function verifyClaim(
  session: SellerSession,
  claimId: string,
  code?: string
) {
  return client.verifyClaim(
    await sign(
      session,
      "farm-map-claim",
      "POST",
      `/api/map/claims/${claimId}/verify`
    ),
    claimId,
    code
  );
}
