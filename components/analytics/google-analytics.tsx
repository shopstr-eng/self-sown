import {
  enableSignupMeasurement,
  signupEvent,
  subscribeStallSignup,
  validSource,
} from "./seller-source";
import { useEffect, useRef, useState } from "react";
import {
  CONSENT_BANNER_HEIGHT_VAR,
  clearRootCssVar,
  setRootCssPx,
} from "@/utils/bottom-inset";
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
  if (override?.trim() && ["localhost", "127.0.0.1"].includes(hostname))
    return true;
  return ["self-sown.com", "www.self-sown.com"].includes(
    hostname.toLowerCase()
  );
}

const referrals: Record<string, string> = {
  "chatgpt.com": "chatgpt",
  "chat.openai.com": "chatgpt",
  "perplexity.ai": "perplexity",
  "claude.ai": "claude",
  "gemini.google.com": "gemini",
  "copilot.microsoft.com": "copilot",
  "copilot.com": "copilot",
  "google.com": "google",
  "bing.com": "bing",
  "duckduckgo.com": "duckduckgo",
};
function referringHost(value: string) {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol)) return "";
    const host = url.hostname.replace(/^www\./, "");
    return Object.hasOwn(referrals, host) ? host : "";
  } catch {
    return "";
  }
}
const referralKey = "ss:referral";
function observedHost() {
  const host = referringHost(document.referrer);
  try {
    const saved = JSON.parse(sessionStorage.getItem(referralKey) || "null");
    if (
      (!host || location.pathname === "/auth/oauth-success") &&
      saved &&
      (location.pathname === "/auth/oauth-success" ||
        document.referrer.startsWith(location.origin + "/") ||
        !document.referrer) &&
      Date.now() - saved.at < 1800000 &&
      typeof saved.host === "string" &&
      Object.hasOwn(referrals, saved.host)
    )
      return String(saved.host);
    if (host)
      sessionStorage.setItem(
        referralKey,
        JSON.stringify({ host, at: Date.now() })
      );
    else sessionStorage.removeItem(referralKey);
  } catch {
    /* no cross-document attribution when storage is blocked */
  }
  return host;
}
// Never forward dynamic paths, arbitrary titles or external URL paths.
export function sanitizeAnalyticsLocation(value: string, origin: string) {
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) {
      const host = referringHost(value);
      return host ? `https://${host}/` : "";
    }
    const path = url.pathname;
    if (
      /^\/(?:about|privacy|terms|faq|marketplace|pricing|contact|vendor-guide|developers|tap-to-pay|best|vs|alternatives|convert|(?:vs|alternatives)\/(?:barn2door|local-line|shopify|grownby|locally-grown))?$/.test(
        path
      )
    )
      return origin + path;
    const group = path.split("/")[1];
    if (
      [
        "best",
        "alternatives",
        "vs",
        "stall",
        "listing",
        "onboarding",
        "communities",
        "blog",
        "guides",
      ].includes(group ?? "")
    )
      return origin + "/" + group;
  } catch {
    /* redact */
  }
  return origin + "/private";
}
function installGtagQueue() {
  window.dataLayer ??= [];
  window.gtag ??= function () {
    // Google consumes the array-like Arguments object, not an Array.
    window.dataLayer!.push(arguments);
  };
}
function AnalyticsConsentBanner({
  onChoose,
}: {
  onChoose: (choice: Exclude<ConsentChoice, "unknown">) => void;
}) {
  const bannerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;
    const sync = () => {
      setRootCssPx(
        CONSENT_BANNER_HEIGHT_VAR,
        banner.getBoundingClientRect().height
      );
    };
    sync();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    observer?.observe(banner);
    window.addEventListener("resize", sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
      clearRootCssVar(CONSENT_BANNER_HEIGHT_VAR);
    };
  }, []);

  return (
    <aside
      ref={bannerRef}
      aria-label="Analytics privacy choices"
      className="fixed inset-x-0 bottom-0 z-[100] border-t-2 border-black bg-white p-4 shadow-[0_-4px_0_0_rgba(0,0,0,0.12)]"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-zinc-800">
          Optional Google Analytics helps us understand visits, referrals and
          seller signups, including optional discovery answers. We do not send
          URL query strings or fragments.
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
  const previousPage = useRef("");
  const configured = useRef(false);
  const [queueReady, setQueueReady] = useState(false);
  const active = useRef(false);
  const referral = useRef("");
  useEffect(() => {
    if (!measurementId || !isGa4HostAllowed(location.hostname)) return;
    setHostAllowed(true);
    const sync = () => {
      try {
        const value = localStorage.getItem(CONSENT_KEY);
        setConsent(
          value === "granted" || value === "denied" ? value : "unknown"
        );
      } catch {
        setConsent("unknown");
      }
    };
    sync();
    const listener = (e: StorageEvent) => {
      if (e.key === null || e.key === CONSENT_KEY) sync();
    };
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  }, [measurementId]);
  useEffect(() => {
    if (!hostAllowed || !measurementId || !router.isReady) return;
    const flag = `ga-disable-${measurementId}`;
    if (consent !== "granted") {
      if (active.current) {
        Reflect.set(window, flag, true);
        window.gtag?.("consent", "update", DENIED_CONSENT);
        enableSignupMeasurement(false);
        active.current = false;
        setQueueReady(false);
        previousPage.current = "";
        referral.current = "";
      }
      if (consent === "denied" || configured.current)
        try {
          sessionStorage.removeItem(referralKey);
        } catch {
          /* optional */
        }
      return;
    }
    installGtagQueue();
    const tag = window.gtag!;
    const params = (path: string, ref: string) => {
      const page_location =
        sanitizeAnalyticsLocation(path, location.origin) ||
        location.origin + "/private";
      const page_path = new URL(page_location).pathname;
      return {
        page_location,
        page_path,
        page_title: "Self-sown " + page_path,
        page_referrer: ref,
        observed_source: referrals[referral.current] || "unknown",
      };
    };
    const view = (path: string) => {
      const fields = params(
        path,
        previousPage.current ||
          (referral.current ? `https://${referral.current}/` : "")
      );
      tag("event", "page_view", fields);
      previousPage.current = fields.page_location;
    };
    if (!active.current) {
      Reflect.set(window, flag, false);
      referral.current = observedHost();
      if (!configured.current) tag("consent", "default", DENIED_CONSENT);
      tag("consent", "update", GRANTED_CONSENT);
      if (!configured.current) {
        tag("js", new Date());
        configured.current = true;
      }
      tag("config", measurementId, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        ...params(
          location.href,
          referral.current ? `https://${referral.current}/` : ""
        ),
      });
      enableSignupMeasurement(true);
      active.current = true;
      view(location.href);
      setQueueReady(true);
    }
    const signup = (event: Event) => {
      const source = validSource((event as CustomEvent).detail);
      tag("event", "sign_up", {
        ...params(previousPage.current, ""),
        role: "seller",
        ...(source ? { self_reported_source: source } : {}),
      });
    };
    window.addEventListener(signupEvent, signup);
    const unsubscribeStall = subscribeStallSignup((step) => {
      window.gtag?.("event", step, params(previousPage.current, ""));
    });
    router.events.on("routeChangeComplete", view);
    return () => {
      router.events.off("routeChangeComplete", view);
      window.removeEventListener(signupEvent, signup);
      unsubscribeStall();
    };
  }, [consent, hostAllowed, measurementId, router.events, router.isReady]);
  const chooseConsent = (choice: ConsentChoice) => {
    try {
      if (choice === "unknown") localStorage.removeItem(CONSENT_KEY);
      else localStorage.setItem(CONSENT_KEY, choice);
    } catch {
      /* current document only */
    }
    setConsent(choice);
  };
  const openPreferences = () => chooseConsent("unknown");

  if (!measurementId || !hostAllowed) return null;

  return (
    <>
      {consent === "granted" && router.isReady && queueReady && (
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
          className="fixed right-3 bottom-3 z-[99] rounded border border-zinc-400 bg-white px-2 py-1 text-xs text-zinc-700 shadow-xs hover:bg-zinc-50"
        >
          Privacy settings
        </button>
      )}
    </>
  );
}
