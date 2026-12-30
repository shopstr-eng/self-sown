import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";

import CheckoutCard from "@/components/utility-components/checkout-card";
import { ProfileMapContext } from "@/utils/context/context";
import type { ProductData } from "@/utils/parsers/product-parser-functions";

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }),
  });
});

jest.mock("next/router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("@heroui/react", () => {
  const passthrough =
    (tag: string) =>
    ({ children }: { children?: ReactNode }) => (
      <div data-hero={tag}>{children}</div>
    );
  return {
    __esModule: true,
    Button: ({
      children,
      onClick,
      disabled,
    }: {
      children?: ReactNode;
      onClick?: () => void;
      disabled?: boolean;
    }) => (
      <button type="button" onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    Chip: passthrough("chip"),
    Input: passthrough("input"),
    Dropdown: passthrough("dropdown"),
    DropdownTrigger: passthrough("dropdown-trigger"),
    DropdownMenu: passthrough("dropdown-menu"),
    DropdownItem: passthrough("dropdown-item"),
    Select: passthrough("select"),
    SelectItem: passthrough("select-item"),
    useDisclosure: () => ({
      isOpen: false,
      onOpen: jest.fn(),
      onClose: jest.fn(),
    }),
  };
});

jest.mock("@/components/utility-components/profile/profile-dropdown", () => ({
  ProfileWithDropdown: () => <div data-testid="profile" />,
}));
jest.mock("@/components/utility-components/display-monetary-info", () => ({
  DisplayCheckoutCost: () => <div data-testid="checkout-cost" />,
  formatWithCommas: (amount: number, currency: string) =>
    `${amount} ${currency}`,
}));
jest.mock("@/components/product-invoice-card", () => ({
  __esModule: true,
  default: () => <div data-testid="product-invoice-card" />,
}));
jest.mock("@/components/ZapsnagButton", () => ({
  __esModule: true,
  default: () => <button type="button">Zap</button>,
}));
jest.mock("@/components/free-shipping-notification", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/failure-modal", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/success-modal", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/sign-in/SignInModal", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/modals/event-modals", () => ({
  RawEventModal: () => null,
  EventIdModal: () => null,
}));
jest.mock("@/components/utility-components/use-report-event-flow", () => ({
  __esModule: true,
  default: () => ({ openReportFlow: jest.fn(), reportFlowUi: null }),
}));
jest.mock("@/components/utility-components/lab-report-chip", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/subscription-pricing-cards", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/seller-review-reply", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/beef-initiative-badge", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/volume-selector", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/weight-selector", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/utility-components/bulk-selector", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/utils/storefront/seller-share-url", () => ({
  getCachedSellerCustomDomainBaseUrl: () => null,
  prefetchSellerCustomDomainBaseUrl: jest.fn(),
  shareProductUrl: jest.fn(),
}));
jest.mock("@getalby/lightning-tools", () => ({
  getSatoshiValue: jest.fn(async () => 1000),
}));

const SELLER_PUBKEY = "a".repeat(64);

function makeProduct(overrides: Partial<ProductData> = {}): ProductData {
  return {
    id: "listing-ghee",
    pubkey: SELLER_PUBKEY,
    createdAt: 1710000000,
    title: "Pasture Ghee",
    summary: "Small-batch ghee",
    publishedAt: "1710000000",
    images: ["https://example.com/ghee.png"],
    categories: ["dairy"],
    location: "Vermont",
    price: 12,
    currency: "USD",
    totalCost: 12,
    ...overrides,
  };
}

function renderCard({
  product = makeProduct(),
  sellerAccountDeleted,
  profileContent,
}: {
  product?: ProductData;
  sellerAccountDeleted?: boolean;
  profileContent?: unknown;
} = {}) {
  const profileData = new Map();
  if (profileContent !== undefined) {
    profileData.set(product.pubkey, { content: profileContent });
  }
  return render(
    <ProfileMapContext.Provider
      value={{
        profileData,
        isLoading: false,
        updateProfileData: jest.fn(),
      }}
    >
      <CheckoutCard
        productData={product}
        setFiatOrderIsPlaced={jest.fn()}
        setFiatOrderFailed={jest.fn()}
        setInvoiceIsPaid={jest.fn()}
        setInvoiceGenerationFailed={jest.fn()}
        setCashuPaymentSent={jest.fn()}
        setCashuPaymentFailed={jest.fn()}
        sellerAccountDeleted={sellerAccountDeleted}
      />
    </ProfileMapContext.Provider>
  );
}

describe("CheckoutCard deleted-seller purchase blocking", () => {
  it("lets a live seller start checkout from Buy Now", async () => {
    const user = userEvent.setup();
    renderCard();

    const buyButtons = screen.getAllByRole("button", { name: "Buy Now" });
    expect(buyButtons.length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Add To Cart" })
    ).toBeInTheDocument();

    await user.click(buyButtons[0]!);
    expect(screen.getByTestId("product-invoice-card")).toBeInTheDocument();
  });

  it("shows a disabled Seller unavailable button on the card and the small-screen bar", async () => {
    const user = userEvent.setup();
    renderCard({ sellerAccountDeleted: true });

    const unavailable = screen.getAllByRole("button", {
      name: "Seller unavailable",
    });
    expect(unavailable).toHaveLength(2);
    for (const button of unavailable) {
      expect(button).toBeDisabled();
      await user.click(button);
    }

    expect(
      screen.queryByRole("button", { name: "Buy Now" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add To Cart" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("product-invoice-card")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("contact seller")).not.toBeInTheDocument();
  });

  it("treats a deleted profile in context as unavailable even without the SSR flag", () => {
    renderCard({
      profileContent: {
        name: "Deleted Account",
        display_name: "Deleted Account",
        about: "Deleted Account",
        deleted: true,
      },
    });

    expect(
      screen.getAllByRole("button", { name: "Seller unavailable" })
    ).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Buy Now" })
    ).not.toBeInTheDocument();
  });

  it("does not offer a zapsnag payment when the seller account is deleted", () => {
    renderCard({
      sellerAccountDeleted: true,
      product: makeProduct({
        d: "zapsnag",
        categories: ["zapsnag"],
      }),
    });

    expect(
      screen.queryByRole("button", { name: "Zap" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Buy Now" })
    ).not.toBeInTheDocument();
  });
});
