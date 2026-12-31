import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import CheckoutCard from "@/components/utility-components/checkout-card";
import { ProfileMapContext } from "@/utils/context/context";
import type { ProductData } from "@/utils/parsers/product-parser-functions";

const mockRouter = {
  isReady: true,
  query: { variant: "volume:Half-gallon" } as Record<string, string>,
  push: jest.fn(),
};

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
  useRouter: () => mockRouter,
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
  DisplayCheckoutCost: ({
    monetaryInfo,
  }: {
    monetaryInfo: { price: number; currency: string };
  }) => (
    <div data-testid="checkout-cost">
      {monetaryInfo.price} {monetaryInfo.currency}
    </div>
  ),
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
  default: ({ selectedVolume }: { selectedVolume: string }) => (
    <div data-testid="selected-volume">{selectedVolume}</div>
  ),
}));
jest.mock("@/components/utility-components/weight-selector", () => ({
  __esModule: true,
  default: ({ selectedWeight }: { selectedWeight: string }) => (
    <div data-testid="selected-weight">{selectedWeight}</div>
  ),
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

const product: ProductData = {
  id: "listing-milk",
  pubkey: "a".repeat(64),
  createdAt: 1710000000,
  title: "Raw Goat Milk - St. John Creamery",
  summary: "Grassfed goat milk",
  publishedAt: "1710000000",
  images: ["https://example.com/milk.png"],
  categories: ["Milk"],
  location: "Washington",
  price: 6,
  currency: "USD",
  totalCost: 6,
  volumes: ["Half-gallon", "Pint"],
  volumePrices: new Map([
    ["Half-gallon", 15],
    ["Pint", 6],
  ]),
};

function renderCard() {
  return render(
    <ProfileMapContext.Provider
      value={{
        profileData: new Map(),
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
      />
    </ProfileMapContext.Provider>
  );
}

describe("CheckoutCard variant query preselection", () => {
  it("selects the volume from ?variant= and shows that variant price", async () => {
    mockRouter.query = { variant: "volume:Half-gallon" };
    renderCard();
    await waitFor(() =>
      expect(screen.getByTestId("selected-volume")).toHaveTextContent(
        "Half-gallon"
      )
    );
    expect(screen.getAllByTestId("checkout-cost")[0]).toHaveTextContent(
      "15 USD"
    );
  });
});
