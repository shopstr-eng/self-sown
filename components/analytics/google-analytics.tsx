import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from "next/router";

const DEFAULT_MEASUREMENT_ID = "G-NXVH37BVS1";
const CONSENT_KEY = "ss_ga4_analytics_consent_v1";
const DENIED_CONSENT = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};
const GRANTED_CONSENT = {
  analytics_storage: "granted",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};

type ConsentChoice = "unknown" | "granted" | "denied";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function getGa4MeasurementId(
  environment = process.env.NODE_ENV,
  override = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID
): string | undefined {
  const value =
    override?.trim() ||
    (environment === "production" ? DEFAULT_MEASUREMENT_ID : "");
  return /^G-[A-Z0-9]+$/.test(value) ? value : undefined;
}

export function isGa4HostAllowed(
  hostname: string,
  override = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID
): boolean {
  if (override?.trim()) return true;
  return ["self-sown.com", "www.self-sown.com"].includes(
    hostname.toLowerCase()
  );
}

/** Keep query strings and fragments (which may contain private tokens) out of GA. */
export function sanitizeAnalyticsLocation(
  value: string,
  origin: string
): string {
  try {
    const url = new URL(value, origin);
    return `${url.origin}${url.pathname}`;
  } catch {
    return origin;
  }
}

function installGtagQueue(): void {
  window.dataLayer = window.dataLayer || [];
  window.gtag =
    window.gtag ||
    ((...args: unknown[]) => {
      window.dataLayer!.push(args);
    });
}

function AnalyticsConsentBanner({
  onChoose,
}: {
  onChoose: (choice: Exclude<ConsentChoice, "unknown">) => void;
}) {
  return (
    <aside
      aria-label="Analytics privacy choices"
      className="fixed inset-x-0 bottom-0 z-[100] border-t-2 border-black bg-white p-4 shadow-[0_-4px_0_0_rgba(0,0,0,0.12)]"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-zinc-800">
          Optional Google Analytics helps us understand page visits and referral
          sources. We do not send URL query strings or fragments.
        </p>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onChoose("denied")}
            className="rounded border-2 border-black px-3 py-2 text-sm font-semibold"
          >
            Reject analytics
          </button>
          <button
            type="button"
            onClick={() => onChoose("granted")}
            className="rounded border-2 border-black bg-black px-3 py-2 text-sm font-semibold text-white"
          >
            Accept analytics
          </button>
          <a
            href="/privacy"
            className="self-center px-2 text-sm font-semibold underline"
          >
            Privacy
          </a>
        </div>
      </div>
    </aside>
  );
}

export default function GoogleAnalytics() {
  const router = useRouter();
  const measurementId = getGa4MeasurementId();
  const [consent, setConsent] = useState<ConsentChoice>("unknown");
  const [hostAllowed, setHostAllowed] = useState(false);
  const previousPage = useRef<string | null>(null);
  const configuredId = useRef<string | null>(null);

  useEffect(() => {
    setHostAllowed(
      isGa4HostAllowed(
        window.location.hostname,
        process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID
      )
    );
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem(CONSENT_KEY);
    if (saved === "granted" || saved === "denied") setConsent(saved);
  }, []);

  useEffect(() => {
    if (
      !measurementId ||
      !hostAllowed ||
      consent !== "granted" ||
      !router.isReady
    )
      return;

    installGtagQueue();
    if (configuredId.current !== measurementId) {
      window.gtag!("consent", "default", DENIED_CONSENT);
      window.gtag!("consent", "update", GRANTED_CONSENT);
      window.gtag!("js", new Date());
      // Page views are sent manually on initial load and Next.js transitions.
      // Disable automatic load views here; also disable history-based page
      // views in this GA4 stream's Enhanced Measurement settings to prevent
      // duplicate route-transition events.
      window.gtag!("config", measurementId, {
        send_page_view: false,
        page_location: sanitizeAnalyticsLocation(
          window.location.href,
          window.location.origin
        ),
        page_referrer: document.referrer
          ? sanitizeAnalyticsLocation(document.referrer, window.location.origin)
          : "",
      });
      configuredId.current = measurementId;
    }

    const sendPageView = (path: string, referrer: string) => {
      const pageLocation = sanitizeAnalyticsLocation(
        path,
        window.location.origin
      );
      const pageReferrer = referrer
        ? sanitizeAnalyticsLocation(referrer, window.location.origin)
        : "";
      if (previousPage.current === pageLocation) return;
      window.gtag!("event", "page_view", {
        page_location: pageLocation,
        page_path: new URL(pageLocation).pathname,
        page_title: document.title,
        ...(pageReferrer ? { page_referrer: pageReferrer } : {}),
      });
      previousPage.current = pageLocation;
    };

    if (!previousPage.current) {
      sendPageView(window.location.href, document.referrer);
    }
    const handleRouteChange = (url: string) => {
      sendPageView(url, previousPage.current || document.referrer);
    };
    router.events.on("routeChangeComplete", handleRouteChange);
    return () => router.events.off("routeChangeComplete", handleRouteChange);
  }, [consent, hostAllowed, measurementId, router]);

  useEffect(() => {
    if (consent !== "denied" || !window.gtag) return;
    window.gtag("consent", "update", DENIED_CONSENT);
  }, [consent]);

  const chooseConsent = (choice: Exclude<ConsentChoice, "unknown">) => {
    window.localStorage.setItem(CONSENT_KEY, choice);
    if (choice === "granted") installGtagQueue();
    setConsent(choice);
  };

  const openPreferences = () => {
    window.localStorage.removeItem(CONSENT_KEY);
    window.gtag?.("consent", "update", DENIED_CONSENT);
    previousPage.current = null;
    setConsent("unknown");
  };

  if (!measurementId || !hostAllowed) return null;

  return (
    <>
      {consent === "granted" && (
        <Script
          id="ga4-library"
          src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
          strategy="afterInteractive"
        />
      )}
      {consent === "unknown" ? (
        <AnalyticsConsentBanner onChoose={chooseConsent} />
      ) : (
        <button
          type="button"
          onClick={openPreferences}
          className="fixed right-3 bottom-3 z-[99] rounded border border-zinc-400 bg-white px-2 py-1 text-xs text-zinc-700 shadow-sm hover:bg-zinc-50"
        >
          Privacy settings
        </button>
      )}
    </>
  );
}
