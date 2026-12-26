/** @jest-environment jsdom */
import {
  sellerCreated,
  awaitRole,
  finishRole,
  stallSignupStarted,
  stallSignupCompleted,
} from "@/components/analytics/seller-source";

import "@testing-library/jest-dom";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const mockCallbacks: Record<string, ((url: string) => void)[]> = {};
const mockEvents = {
  on: jest.fn((name: string, callback: (url: string) => void) => {
    mockCallbacks[name] = [...(mockCallbacks[name] ?? []), callback];
  }),
  off: jest.fn((name: string, callback: (url: string) => void) => {
    mockCallbacks[name] = (mockCallbacks[name] ?? []).filter(
      (current) => current !== callback
    );
  }),
};
let mockRouter: {
  isReady: boolean;
  asPath: string;
  events: typeof mockEvents;
};

jest.mock("next/router", () => ({
  useRouter: () => mockRouter,
}));
jest.mock("next/script", () => ({
  __esModule: true,
  default: ({ id, src }: { id: string; src: string }) => (
    <script data-testid={id} src={src} />
  ),
}));

import GoogleAnalytics, {
  getGa4MeasurementId,
  isGa4HostAllowed,
  sanitizeAnalyticsLocation,
} from "@/components/analytics/google-analytics";

const originalMeasurementId = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  delete (window as any).gtag;
  delete (window as any).dataLayer;
  Object.keys(mockCallbacks).forEach((key) => delete mockCallbacks[key]);
  mockEvents.on.mockClear();
  mockEvents.off.mockClear();
  mockRouter = {
    isReady: true,
    asPath: "/best?token=private",
    events: mockEvents,
  };
  process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = "G-TEST123";
  window.history.replaceState({}, "", "/best?token=private");
  Object.defineProperty(document, "referrer", {
    configurable: true,
    value: "https://chatgpt.com/article?private=token",
  });
});

afterAll(() => {
  if (originalMeasurementId === undefined)
    delete process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID;
  else process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = originalMeasurementId;
});

test("uses production default, allows a validated environment override, and disables development by default", () => {
  expect(getGa4MeasurementId("production", "")).toBe("G-NXVH37BVS1");
  expect(getGa4MeasurementId("production", "G-OVERRIDE123")).toBe(
    "G-OVERRIDE123"
  );
  expect(getGa4MeasurementId("development", "")).toBeUndefined();
  expect(
    getGa4MeasurementId("production", "not-a-measurement-id")
  ).toBeUndefined();
  expect(isGa4HostAllowed("self-sown.com", "")).toBe(true);
  expect(isGa4HostAllowed("preview.replit.dev", "")).toBe(false);
  expect(isGa4HostAllowed("preview.replit.dev", "G-OVERRIDE123")).toBe(false);
});

test("waits for consent, then tracks initial and client-side pageviews without query strings", async () => {
  const gtag = jest.fn();
  (window as any).gtag = gtag;
  render(<GoogleAnalytics />);

  expect(
    screen.getByRole("complementary", { name: "Analytics privacy choices" })
  ).toBeInTheDocument();
  expect(screen.queryByTestId("ga4-library")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
  await waitFor(() => {
    expect(gtag).toHaveBeenCalledWith(
      "event",
      "page_view",
      expect.objectContaining({
        page_location: "http://localhost/best",
        page_path: "/best",
        page_referrer: "https://chatgpt.com/",
      })
    );
  });
  expect(screen.getByTestId("ga4-library")).toHaveAttribute(
    "src",
    "https://www.googletagmanager.com/gtag/js?id=G-TEST123"
  );

  act(() =>
    mockCallbacks.routeChangeComplete?.[0]?.("/vs/barn2door?token=secret")
  );
  await waitFor(() => {
    expect(gtag).toHaveBeenCalledWith(
      "event",
      "page_view",
      expect.objectContaining({
        page_location: "http://localhost/vs/barn2door",
        page_path: "/vs/barn2door",
        page_referrer: "http://localhost/best",
      })
    );
  });
  expect(
    gtag.mock.calls.filter(
      ([type, name]) => type === "event" && name === "page_view"
    )
  ).toHaveLength(2);
  expect(
    sanitizeAnalyticsLocation(
      "/wallet?token=private#secret",
      "https://self-sown.com"
    )
  ).toBe("https://self-sown.com/private");
});

test("rejecting analytics keeps the GA library unloaded", () => {
  const gtag = jest.fn();
  (window as any).gtag = gtag;
  render(<GoogleAnalytics />);

  fireEvent.click(screen.getByRole("button", { name: "Reject analytics" }));

  expect(localStorage.getItem("ss_ga4_analytics_consent_v1")).toBe("denied");
  expect(screen.queryByTestId("ga4-library")).not.toBeInTheDocument();
  expect(gtag).not.toHaveBeenCalledWith(
    "event",
    "page_view",
    expect.anything()
  );
});

const commands = () =>
  (window.dataLayer || []).map((args) =>
    Array.from(args as ArrayLike<unknown>)
  );
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
test.each([
  ["www.google.com", "google"],
  ["chatgpt.com", "chatgpt"],
  ["www.perplexity.ai", "perplexity"],
  ["claude.ai", "claude"],
  ["gemini.google.com", "gemini"],
  ["copilot.microsoft.com", "copilot"],
  ["chatgpt.com.evil.example", "unknown"],
])("queues only bounded data from %s", (host, source) => {
  Object.defineProperty(document, "referrer", {
    configurable: true,
    value: `https://${host}/privateToken?secret=1`,
  });
  document.title = "privateToken";
  render(<GoogleAnalytics />);
  expect(window.dataLayer).toBeUndefined();
  click("Accept analytics");
  expect(
    window.dataLayer!.every(
      (c) => Object.prototype.toString.call(c) === "[object Arguments]"
    )
  ).toBe(true);
  expect(commands().map((c) => c[0])).toEqual([
    "consent",
    "consent",
    "js",
    "config",
    "event",
  ]);
  expect(commands()[3]![2]).toMatchObject({ send_page_view: false });
  act(() => {
    for (const p of [
      "/orders/privateToken",
      "/listing/privateToken",
      "/listing/secondToken",
    ])
      mockCallbacks.routeChangeComplete![0]!(p);
  });
  sellerCreated("privateToken" + source, "chatgpt");
  sellerCreated("privateToken" + source, "other");
  const events = commands().filter((c) => c[0] === "event");
  expect(events.map((c) => c[1])).toEqual([
    "page_view",
    "page_view",
    "page_view",
    "page_view",
    "sign_up",
  ]);
  expect(events.at(-1)![2]).toMatchObject({
    role: "seller",
    observed_source: source,
    self_reported_source: "chatgpt",
  });
  expect(JSON.stringify(commands())).not.toMatch(
    /privateToken|secondToken|secret|\?|#|orders/
  );
});
test("withdrawal stops views and conversions, regrant restores consent before events", () => {
  render(<GoogleAnalytics />);
  click("Reject analytics");
  sellerCreated("denied", "other");
  expect(commands()).toEqual([]);
  click("Privacy settings");
  click("Accept analytics");
  click("Privacy settings");
  expect(mockCallbacks.routeChangeComplete).toHaveLength(0);
  sellerCreated("revoked", "other");
  expect(commands().at(-1)).toEqual([
    "consent",
    "update",
    expect.objectContaining({ analytics_storage: "denied" }),
  ]);
  click("Accept analytics");
  expect(commands().slice(-3)[0]).toEqual([
    "consent",
    "update",
    expect.objectContaining({ analytics_storage: "granted" }),
  ]);
  expect(commands().filter((c) => c[1] === "sign_up")).toHaveLength(0);
});
test("role must match a new account, is consumed on either role, and rejects free text", () => {
  render(<GoogleAnalytics />);
  click("Accept analytics");
  finishRole("returning", true, "other");
  awaitRole("buyer");
  finishRole("buyer", false, "");
  finishRole("buyer", true, "other");
  awaitRole("first");
  finishRole("another", true, "");
  awaitRole("fresh");
  finishRole("fresh", true, "something@private.com");
  finishRole("fresh", true, "search");
  const signups = commands().filter((c) => c[1] === "sign_up");
  expect(signups).toHaveLength(1);
  expect(signups[0]![2]).not.toHaveProperty("self_reported_source");
});
test("storage errors do not grant consent or prevent a document-only choice", () => {
  const spies = (["getItem", "removeItem", "setItem"] as const).map((k) =>
    jest.spyOn(Storage.prototype, k).mockImplementation(() => {
      throw Error("blocked");
    })
  );
  try {
    render(<GoogleAnalytics />);
    expect(window.dataLayer).toBeUndefined();
    click("Accept analytics");
    expect(commands().at(-1)?.[1]).toBe("page_view");
    click("Privacy settings");
    click("Reject analytics");
    expect(screen.queryByTestId("ga4-library")).toBeNull();
  } finally {
    spies.forEach((s) => s.mockRestore());
  }
});

test("an OAuth round trip preserves the observed referral independently of the answer", () => {
  localStorage.setItem("ss_ga4_analytics_consent_v1", "granted");
  const start = render(<GoogleAnalytics />);
  start.unmount();
  window.history.replaceState({}, "", "/auth/oauth-success?code=privateCode");
  Object.defineProperty(document, "referrer", {
    configurable: true,
    value: "https://accounts.google.com/",
  });
  delete window.dataLayer;
  delete window.gtag;
  render(<GoogleAnalytics />);
  sellerCreated("new-oauth", "search");
  expect(commands().at(-1)).toEqual([
    "event",
    "sign_up",
    expect.objectContaining({
      observed_source: "chatgpt",
      self_reported_source: "search",
    }),
  ]);
  expect(JSON.stringify(commands())).not.toMatch(
    /oauth-success|privateCode|accounts.google.com/
  );
});

test("stall signup events need consent, survive effect ordering and fire once", () => {
  stallSignupStarted(); // no consent yet: dropped, not queued
  localStorage.setItem("ss_ga4_analytics_consent_v1", "granted");
  stallSignupCompleted(); // tag not subscribed yet: queued
  render(<GoogleAnalytics />);
  stallSignupStarted();
  stallSignupStarted();
  stallSignupCompleted();
  const stall = commands().filter((c) =>
    String(c[1]).startsWith("stall_signup_")
  );
  expect(stall.map((c) => c[1])).toEqual([
    "stall_signup_complete",
    "stall_signup_start",
  ]);
});
