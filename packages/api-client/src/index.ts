import type { NostrEventRecord, StripeConnectStatus } from "@self-sown/domain";

export * from "./orders";
export * from "./shipping";
export * from "./farm-map";

export const API_CLIENT_PACKAGE_READY = true as const;

export class SelfSownApiError extends Error {
  public readonly status: number;
  public readonly payload?: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = "SelfSownApiError";
    this.status = status;
    this.payload = payload;
  }
}

export interface CreateSelfSownApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface EmailAuthInput {
  email: string;
  password: string;
}

export interface EmailAuthResponse {
  success: boolean;
  nsec: string;
  pubkey: string;
}

export interface AccountRecoveryRequestInput {
  email: string;
}

export interface AccountRecoveryRequestResponse {
  success: boolean;
  message: string;
}

export interface VerifyRecoveryTokenInput {
  token: string;
}

export interface VerifyRecoveryTokenResponse {
  success: boolean;
  email: string;
  authType: string;
}

export interface ResetRecoveryPasswordInput {
  token: string;
  recoveryKey: string;
  newPassword: string;
}

export interface ResetRecoveryPasswordResponse {
  success: boolean;
  nsec: string;
  pubkey: string;
  authType: string;
}

export interface NotificationEmailPayload {
  email: string;
  role: "seller";
  pubkey: string;
}

export interface RegisterStorefrontSlugPayload {
  pubkey: string;
  slug: string;
}

export interface DeleteStorefrontSlugPayload {
  pubkey: string;
}

export interface RegisterStorefrontSlugResponse {
  slug: string;
}

export interface StripeAuthPayload {
  pubkey: string;
  signedEvent: unknown;
  /** Seller's Stripe account country (ISO 3166-1 alpha-2). Required by
   *  create-account: an Express account's country can't be changed later. */
  country?: string;
}

/** Countries sellers can pick for their Stripe Connect account. Mirrors
 *  utils/stripe/connect-countries.ts in the web app (kept separate so this
 *  package stays free of web-app imports). */
export const STRIPE_CONNECT_COUNTRIES: { code: string; name: string }[] = [
  { code: "US", name: "United States" },
  { code: "GB", name: "United Kingdom" },
  { code: "IE", name: "Ireland" },
  { code: "AT", name: "Austria" },
  { code: "BE", name: "Belgium" },
  { code: "BG", name: "Bulgaria" },
  { code: "HR", name: "Croatia" },
  { code: "CY", name: "Cyprus" },
  { code: "CZ", name: "Czechia" },
  { code: "DK", name: "Denmark" },
  { code: "EE", name: "Estonia" },
  { code: "FI", name: "Finland" },
  { code: "FR", name: "France" },
  { code: "DE", name: "Germany" },
  { code: "GR", name: "Greece" },
  { code: "HU", name: "Hungary" },
  { code: "IT", name: "Italy" },
  { code: "LV", name: "Latvia" },
  { code: "LT", name: "Lithuania" },
  { code: "LU", name: "Luxembourg" },
  { code: "MT", name: "Malta" },
  { code: "NL", name: "Netherlands" },
  { code: "PL", name: "Poland" },
  { code: "PT", name: "Portugal" },
  { code: "RO", name: "Romania" },
  { code: "SK", name: "Slovakia" },
  { code: "SI", name: "Slovenia" },
  { code: "ES", name: "Spain" },
  { code: "SE", name: "Sweden" },
  { code: "NO", name: "Norway" },
  { code: "CH", name: "Switzerland" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "NZ", name: "New Zealand" },
  { code: "JP", name: "Japan" },
  { code: "SG", name: "Singapore" },
  { code: "HK", name: "Hong Kong" },
  { code: "MX", name: "Mexico" },
];

export interface CreateStripeConnectAccountResponse {
  accountId: string;
  alreadyExists: boolean;
}

export interface CreateStripeConnectLinkPayload extends StripeAuthPayload {
  accountId: string;
  returnPath?: string;
  refreshPath?: string;
  returnUrl?: string;
  refreshUrl?: string;
}

export interface CreateStripeConnectLinkResponse {
  url: string;
}

export interface StartStripeStandardConnectPayload extends StripeAuthPayload {
  /** Mobile flows pass app: true so the OAuth callback 302s back into the
   *  app scheme instead of a web page. */
  app?: boolean;
}

export interface StartStripeStandardConnectResponse {
  url: string;
}

/** Mirrors the /api/square/oauth/status response (web copy lives in
 *  utils/square/client-api.ts; kept separate so this package stays free of
 *  web-app imports). */
export interface SquareConnectionStatus {
  configured: boolean;
  connected: boolean;
  environment?: "sandbox" | "production";
  merchantId?: string | null;
  locationId?: string | null;
  currency?: string | null;
  connectedAt?: string | null;
}

export interface SquareAuthPayload {
  pubkey: string;
  signedEvent: unknown;
}

export interface StartSquareOAuthPayload extends SquareAuthPayload {
  /** Mobile flows pass app: true so the OAuth redirect page bounces back
   *  into the app scheme instead of the web settings page. */
  app?: boolean;
}

export interface StartSquareOAuthResponse {
  success: boolean;
  authorizeUrl: string;
}

export interface SaveNotificationEmailResponse {
  success: boolean;
}

export interface FetchNotificationEmailResponse {
  email?: string | null;
}

type RequestInitWithJson = Omit<RequestInit, "body"> & {
  body?: unknown;
};

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function joinUrl(baseUrl: string, path: string): string {
  if (!baseUrl) {
    return path;
  }

  return `${trimTrailingSlash(baseUrl)}${path}`;
}

export function createSelfSownApiClient(
  options: CreateSelfSownApiClientOptions = {}
) {
  const baseUrl = options.baseUrl ?? "";
  const fetchImpl = options.fetchImpl ?? fetch;

  async function requestJson<T>(
    path: string,
    init: RequestInitWithJson = {}
  ): Promise<T> {
    const headers = new Headers(init.headers ?? {});
    let body: string | undefined;

    if (typeof init.body !== "undefined") {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(init.body);
    }

    const response = await fetchImpl(joinUrl(baseUrl, path), {
      ...init,
      headers,
      body,
    });

    const text = await response.text();
    const payload = text ? (JSON.parse(text) as unknown) : undefined;

    if (!response.ok) {
      const message =
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof (payload as { error?: unknown }).error === "string"
          ? ((payload as { error: string }).error as string)
          : `Request failed with status ${response.status}`;
      throw new SelfSownApiError(message, response.status, payload);
    }

    return payload as T;
  }

  return {
    emailSignIn(input: EmailAuthInput) {
      return requestJson<EmailAuthResponse>("/api/auth/email-signin", {
        method: "POST",
        body: input,
      });
    },
    emailSignUp(input: EmailAuthInput) {
      return requestJson<EmailAuthResponse>("/api/auth/email-signup", {
        method: "POST",
        body: input,
      });
    },
    // Account recovery: these endpoints are unauthenticated by design — the
    // emailed token + recovery key are the credentials.
    requestAccountRecovery(input: AccountRecoveryRequestInput) {
      return requestJson<AccountRecoveryRequestResponse>(
        "/api/auth/request-recovery",
        {
          method: "POST",
          body: input,
        }
      );
    },
    verifyAccountRecoveryToken(input: VerifyRecoveryTokenInput) {
      return requestJson<VerifyRecoveryTokenResponse>(
        "/api/auth/verify-recovery-token",
        {
          method: "POST",
          body: input,
        }
      );
    },
    resetAccountRecoveryPassword(input: ResetRecoveryPasswordInput) {
      return requestJson<ResetRecoveryPasswordResponse>(
        "/api/auth/reset-password",
        {
          method: "POST",
          body: input,
        }
      );
    },
    fetchProfiles() {
      return requestJson<NostrEventRecord[]>("/api/db/fetch-profiles");
    },
    fetchProducts(pubkey?: string) {
      const query = pubkey ? `?pubkey=${encodeURIComponent(pubkey)}` : "";
      return requestJson<NostrEventRecord[]>(`/api/db/fetch-products${query}`);
    },
    fetchSellerNotificationEmail(pubkey: string, signedEvent: unknown) {
      return requestJson<FetchNotificationEmailResponse>(
        "/api/email/notification-email/read",
        {
          method: "POST",
          body: {
            pubkey,
            role: "seller",
            signedEvent,
          },
        }
      );
    },
    saveSellerNotificationEmail(
      payload: NotificationEmailPayload,
      signedEvent: unknown
    ) {
      return requestJson<SaveNotificationEmailResponse>(
        "/api/email/notification-email",
        {
          method: "POST",
          body: {
            ...payload,
            signedEvent,
          },
        }
      );
    },
    registerStorefrontSlug(
      payload: RegisterStorefrontSlugPayload,
      signedEvent: unknown
    ) {
      return requestJson<RegisterStorefrontSlugResponse>(
        "/api/storefront/register-slug",
        {
          method: "POST",
          body: {
            ...payload,
            signedEvent,
          },
        }
      );
    },
    deleteStorefrontSlug(
      payload: DeleteStorefrontSlugPayload,
      signedEvent: unknown
    ) {
      return requestJson<{ success: boolean }>(
        "/api/storefront/register-slug",
        {
          method: "DELETE",
          body: {
            ...payload,
            signedEvent,
          },
        }
      );
    },
    getStripeConnectStatus(payload: StripeAuthPayload) {
      return requestJson<StripeConnectStatus>(
        "/api/stripe/connect/account-status",
        {
          method: "POST",
          body: payload,
        }
      );
    },
    createStripeConnectAccount(payload: StripeAuthPayload) {
      return requestJson<CreateStripeConnectAccountResponse>(
        "/api/stripe/connect/create-account",
        {
          method: "POST",
          body: payload,
        }
      );
    },
    createStripeConnectAccountLink(payload: CreateStripeConnectLinkPayload) {
      return requestJson<CreateStripeConnectLinkResponse>(
        "/api/stripe/connect/create-account-link",
        {
          method: "POST",
          body: payload,
        }
      );
    },
    startStripeStandardConnect(payload: StartStripeStandardConnectPayload) {
      return requestJson<StartStripeStandardConnectResponse>(
        "/api/stripe/connect/standard/start",
        {
          method: "POST",
          body: payload,
        }
      );
    },
    // The status endpoint authenticates via the signed event in the
    // x-mcp-signed-event header (a GET has no body).
    getSquareConnectionStatus(payload: SquareAuthPayload) {
      return requestJson<SquareConnectionStatus>(
        `/api/square/oauth/status?pubkey=${encodeURIComponent(payload.pubkey)}`,
        {
          method: "GET",
          headers: {
            "x-mcp-signed-event": JSON.stringify(payload.signedEvent),
          },
        }
      );
    },
    startSquareOAuth(payload: StartSquareOAuthPayload) {
      return requestJson<StartSquareOAuthResponse>("/api/square/oauth/start", {
        method: "POST",
        body: payload,
      });
    },
  };
}

export type SelfSownApiClient = ReturnType<typeof createSelfSownApiClient>;

export * from "./notifications";
