/** @jest-environment jsdom */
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
  expect(isGa4HostAllowed("preview.replit.dev", "G-OVERRIDE123")).toBe(true);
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
        page_referrer: "https://chatgpt.com/article",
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
  ).toBe("https://self-sown.com/wallet");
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

test.each([
  ["https://www.google.com/search?q=farm+store", "https://www.google.com/search"],
  ["https://perplexity.ai/search?q=farm+store", "https://perplexity.ai/search"],
  ["https://claude.ai/search?query=farm+store", "https://claude.ai/search"],
])("preserves traffic source paths while removing query data", (referrer, expected) => {
  expect(sanitizeAnalyticsLocation(referrer, "https://self-sown.com")).toBe(
    expected
  );
});
