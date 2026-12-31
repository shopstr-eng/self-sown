import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import { useRouter } from "next/router";
import { nip19 } from "nostr-tools";
import type { ReactNode } from "react";

import ListingPage from "@/pages/listing/[[...productId]]";
import { ProductContext } from "@/utils/context/context";
import { NostrEvent } from "@/utils/types/types";

jest.mock("next/router", () => ({
  useRouter: jest.fn(),
}));

jest.mock(
  "@heroui/react",
  () => ({
    Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    ModalContent: ({ children }: { children: ReactNode }) => (
      <div>{children}</div>
    ),
    ModalHeader: ({ children }: { children: ReactNode }) => (
      <div>{children}</div>
    ),
    ModalBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Dropdown: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownTrigger: ({ children }: { children: ReactNode }) => (
      <div>{children}</div>
    ),
    DropdownMenu: ({ children }: { children: ReactNode }) => (
      <div>{children}</div>
    ),
    DropdownItem: ({ children }: { children: ReactNode }) => (
      <div>{children}</div>
    ),
    Button: ({
      children,
      onPress,
    }: {
      children: ReactNode;
      onPress?: () => void;
    }) => <button onClick={onPress}>{children}</button>,
    Spinner: () => <div data-testid="ss-spinner" />,
    useDisclosure: () => ({
      isOpen: false,
      onOpen: () => undefined,
      onClose: () => undefined,
    }),
  }),
  { virtual: true }
);

jest.mock("@heroicons/react/24/outline", () => ({
  XCircleIcon: () => <svg data-testid="x-circle-icon" />,
  EllipsisVerticalIcon: () => <svg data-testid="ellipsis-vertical-icon" />,
}));

jest.mock("@/utils/parsers/product-parser-functions", () => ({
  __esModule: true,
  default: jest.fn((event: NostrEvent) => {
    const title = event.tags.find((tag: string[]) => tag[0] === "title")?.[1];
    if (!title) {
      return undefined;
    }

    return {
      id: event.id,
      pubkey: event.pubkey,
      title,
      summary:
        event.tags.find((tag: string[]) => tag[0] === "summary")?.[1] || "",
      images: [
        event.tags.find((tag: string[]) => tag[0] === "image")?.[1] ||
          "https://example.com/listing.png",
      ],
    };
  }),
}));

jest.mock("@/utils/parsers/zapsnag-parser", () => ({
  parseZapsnagNote: jest.fn(() => undefined),
}));

jest.mock(
  "../../../components/utility-components/checkout-card",
  () =>
    function MockCheckoutCard({
      productData,
      sellerAccountDeleted,
    }: {
      productData: { title: string; summary?: string };
      sellerAccountDeleted?: boolean;
    }) {
      return (
        <div data-testid="checkout-card">
          <div>{productData.title}</div>
          <div>{productData.summary}</div>
          {sellerAccountDeleted ? <div>Seller unavailable</div> : null}
        </div>
      );
    }
);

jest.mock("@/components/storefront/storefront-theme-wrapper", () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="storefront-theme-wrapper">{children}</div>
  ),
}));

jest.mock("@/components/storefront/product-page-renderer", () => ({
  __esModule: true,
  default: () => <div data-testid="product-page-renderer" />,
}));

jest.mock("@/components/storefront/formatted-text", () => ({
  __esModule: true,
  default: () => <div data-testid="formatted-text" />,
}));

jest.mock("@/utils/db/db-service", () => ({
  fetchProductByIdFromDb: jest.fn(),
  fetchProductByDTagAndPubkey: jest.fn(),
  fetchProductByListingSlug: jest.fn(),
  fetchShopProfileByPubkeyFromDb: jest.fn(),
  fetchProfileByPubkeyFromDb: jest.fn(),
  fetchProductsByPubkeyFromDb: jest.fn(),
}));

// The page's GSSP imports these for the platform → custom-domain redirect
// check. This suite only renders the component, but the real modules pull DB
// pools / Stripe / email chains at import time, so stub them out.
jest.mock("@/utils/db/custom-domains", () => ({
  resolveLiveSellerCustomDomainUrl: jest.fn(async () => null),
}));
jest.mock("@/utils/pro/membership", () => ({
  getMembershipView: jest.fn(async () => ({ isPro: false, isHidden: false })),
}));

jest.mock("@/components/utility-components/affiliate-ref-tracker", () => ({
  bindAffiliateRefToSeller: jest.fn(),
}));

jest.mock("@/components/utility-components/modals/event-modals", () => ({
  RawEventModal: () => null,
  EventIdModal: () => null,
}));

jest.mock("../../../components/ZapsnagButton", () => () => (
  <div data-testid="zapsnag-button" />
));

// Downstream uses the SelfSownSpinner (ss-spinner) instead of the upstream
// shopstr-spinner. Mock it with a stable testid for not-found/loading states.
jest.mock("@/components/utility-components/ss-spinner", () => ({
  __esModule: true,
  default: () => <div data-testid="ss-spinner" />,
}));

const mockUseRouter = useRouter as jest.Mock;

const relayHintedIdentifier = nip19.naddrEncode({
  identifier: "listing-d-tag",
  pubkey: "a".repeat(64),
  kind: 30402,
  relays: ["wss://relay.shopstr.example", "wss://relay-2.shopstr.example"],
});

function createEvent({
  id,
  title,
  summary = "",
  pubkey = "a".repeat(64),
  dTag = "listing-d-tag",
}: {
  id: string;
  title: string;
  summary?: string;
  pubkey?: string;
  dTag?: string;
}): NostrEvent {
  return {
    id,
    pubkey,
    created_at: 1710000000,
    kind: 30402,
    tags: [
      ["d", dTag],
      ["title", title],
      ["summary", summary],
      ["image", "https://example.com/listing.png"],
    ],
    content: "",
    sig: "f".repeat(128),
  };
}

const defaultOgMeta = {
  title: "Self-sown Listing",
  description: "Check out this listing on Self-sown!",
  image: "/self-sown-black.png",
  url: `/listing/${relayHintedIdentifier}`,
};

function renderListingPage({
  initialProductEvent,
  productEvents,
  isLoading,
  sellerAccountDeleted,
}: {
  initialProductEvent: NostrEvent | null;
  productEvents: NostrEvent[];
  isLoading: boolean;
  sellerAccountDeleted?: boolean;
}) {
  return render(
    <ProductContext.Provider
      value={{
        productEvents,
        isLoading,
        addNewlyCreatedProductEvent: jest.fn(),
        removeDeletedProductEvent: jest.fn(),
      }}
    >
      <ListingPage
        ogMeta={defaultOgMeta}
        initialProductEvent={initialProductEvent}
        sellerAccountDeleted={sellerAccountDeleted}
      />
    </ProductContext.Provider>
  );
}

describe("Listing page direct-load reconciliation", () => {
  let routerState: {
    isReady: boolean;
    push: jest.Mock;
    replace: jest.Mock;
    back: jest.Mock;
    asPath: string;
    query: { productId: string[] };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    routerState = {
      isReady: true,
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      asPath: `/listing/${relayHintedIdentifier}`,
      query: { productId: [relayHintedIdentifier] },
    };
    mockUseRouter.mockImplementation(() => routerState);
  });

  test("keeps the SSR-seeded listing visible for relay-hinted naddr routes after hydration", async () => {
    const seededEvent = createEvent({
      id: "seeded-event-id",
      title: "SSR Relay Listing",
      summary: "Rendered before product hydration",
    });

    const { rerender } = renderListingPage({
      initialProductEvent: seededEvent,
      productEvents: [],
      isLoading: true,
    });

    expect(screen.getByTestId("checkout-card")).toHaveTextContent(
      "SSR Relay Listing"
    );

    rerender(
      <ProductContext.Provider
        value={{
          productEvents: [
            createEvent({
              id: "hydrated-event-id",
              title: "SSR Relay Listing",
              summary: "Hydrated relay listing",
            }),
          ],
          isLoading: false,
          addNewlyCreatedProductEvent: jest.fn(),
          removeDeletedProductEvent: jest.fn(),
        }}
      >
        <ListingPage ogMeta={defaultOgMeta} initialProductEvent={seededEvent} />
      </ProductContext.Provider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("checkout-card")).toHaveTextContent(
        "SSR Relay Listing"
      )
    );
  });

  test("prefers the matching hydrated context event once it becomes available", async () => {
    const seededEvent = createEvent({
      id: "seeded-event-id",
      title: "SSR Relay Listing",
      summary: "Seeded summary",
    });
    const hydratedEvent = createEvent({
      id: "hydrated-event-id",
      title: "Hydrated Relay Listing",
      summary: "Fresh context summary",
    });

    const { rerender } = renderListingPage({
      initialProductEvent: seededEvent,
      productEvents: [],
      isLoading: true,
    });

    expect(screen.getByTestId("checkout-card")).toHaveTextContent(
      "SSR Relay Listing"
    );

    rerender(
      <ProductContext.Provider
        value={{
          productEvents: [hydratedEvent],
          isLoading: false,
          addNewlyCreatedProductEvent: jest.fn(),
          removeDeletedProductEvent: jest.fn(),
        }}
      >
        <ListingPage ogMeta={defaultOgMeta} initialProductEvent={seededEvent} />
      </ProductContext.Provider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("checkout-card")).toHaveTextContent(
        "Hydrated Relay Listing"
      )
    );
    expect(screen.getByTestId("checkout-card")).toHaveTextContent(
      "Fresh context summary"
    );
  });

  test("clears stale listing state when the route changes to a different listing", async () => {
    const seededEvent = createEvent({
      id: "seeded-event-id",
      title: "Cold Load Listing",
      summary: "Initial route listing",
    });

    const { rerender } = renderListingPage({
      initialProductEvent: seededEvent,
      productEvents: [],
      isLoading: false,
    });

    expect(screen.getByTestId("checkout-card")).toHaveTextContent(
      "Cold Load Listing"
    );

    routerState = {
      ...routerState,
      asPath: "/listing/different-listing-route",
      query: { productId: ["different-listing-route"] },
    };

    rerender(
      <ProductContext.Provider
        value={{
          productEvents: [],
          isLoading: false,
          addNewlyCreatedProductEvent: jest.fn(),
          removeDeletedProductEvent: jest.fn(),
        }}
      >
        <ListingPage
          ogMeta={{
            ...defaultOgMeta,
            url: "/listing/different-listing-route",
          }}
          initialProductEvent={null}
        />
      </ProductContext.Provider>
    );

    await waitFor(() =>
      expect(screen.queryByTestId("checkout-card")).not.toBeInTheDocument()
    );
    expect(screen.getByTestId("ss-spinner")).toBeInTheDocument();
    expect(screen.queryByText("Cold Load Listing")).not.toBeInTheDocument();
  });

  test("keeps the variant query when redirecting to the canonical listing slug", async () => {
    const seededEvent = createEvent({
      id: "goat-milk-event",
      title: "Raw Goat Milk",
      summary: "Half-gallon listing",
    });
    routerState = {
      ...routerState,
      asPath: `/listing/${relayHintedIdentifier}?variant=volume%3AHalf-gallon`,
      query: {
        productId: [relayHintedIdentifier],
        variant: "volume:Half-gallon",
      } as { productId: string[] },
    };

    renderListingPage({
      initialProductEvent: seededEvent,
      productEvents: [seededEvent],
      isLoading: false,
    });

    await waitFor(() =>
      expect(routerState.replace).toHaveBeenCalledWith(
        "/listing/Raw-Goat-Milk?variant=volume%3AHalf-gallon",
        undefined,
        { shallow: true }
      )
    );
  });

  test("passes a deleted seller through to checkout and hides Follow Seller", async () => {
    const seededEvent = createEvent({
      id: "deleted-seller-event",
      title: "Pasture Ghee",
      summary: "Leftover listing",
    });

    renderListingPage({
      initialProductEvent: seededEvent,
      productEvents: [],
      isLoading: false,
      sellerAccountDeleted: true,
    });

    expect(screen.getByTestId("checkout-card")).toHaveTextContent(
      "Seller unavailable"
    );
    expect(
      screen.getByText("This seller's account is no longer available.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /follow seller/i })
    ).not.toBeInTheDocument();
  });
});
