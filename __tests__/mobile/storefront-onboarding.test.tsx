/** @jest-environment node */

export {};

const mockPubkey = "a".repeat(64);
const mockSession = { pubkey: mockPubkey, email: "seller@example.com" };
const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockQueryClient = { invalidateQueries: jest.fn(async () => {}) };
const mockProfileQuery = {
  data: null,
  isLoading: false,
  isFetching: false,
  error: null,
  refetch: jest.fn(),
};
const mockNotificationEmailQuery = {
  data: { email: "seller@example.com" },
  isLoading: false,
  isFetching: false,
  error: null,
  refetch: jest.fn(),
};
const mockListingsQuery = { data: [], isLoading: false };
const mockReadDraft = jest.fn(
  async (..._args: unknown[]): Promise<unknown> => null
);
const mockSaveDraft = jest.fn(async (..._args: unknown[]) => {});
const mockClearDraft = jest.fn(async (..._args: unknown[]) => {});
const mockShopProfile = {
  content: {
    name: "Riverbend Farm",
    about: "Seasonal vegetables",
    storefront: { shopSlug: "riverbend-farm" },
  },
  notificationEmail: "seller@example.com",
};

jest.mock(
  "react-native",
  () => ({
    View: "View",
    Text: "Text",
    TextInput: "TextInput",
    Pressable: "Pressable",
    StyleSheet: {
      create: (styles: unknown) => styles,
      flatten: (style: unknown) => style,
    },
  }),
  { virtual: true }
);
jest.mock(
  "expo-router",
  () => ({
    useLocalSearchParams: () => ({ onboarding: "1" }),
    useRouter: () => mockRouter,
  }),
  { virtual: true }
);
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => mockQueryClient,
}));
jest.mock(
  "../../stores/session-store",
  () => ({
    useSessionStore: (
      selector: (state: { session: typeof mockSession }) => unknown
    ) => selector({ session: mockSession }),
  }),
  { virtual: true }
);
jest.mock(
  "../../hooks/use-seller-bootstrap",
  () => ({
    useSellerBootstrap: () => ({
      profileQuery: mockProfileQuery,
      notificationEmailQuery: mockNotificationEmailQuery,
      listingsQuery: mockListingsQuery,
      shopProfile: mockShopProfile,
    }),
  }),
  { virtual: true }
);
jest.mock(
  "../../components/seller-ui",
  () => {
    const React = require("react");
    return {
      ActionButton: ({ label, onPress, disabled }: any) =>
        React.createElement(
          "Pressable",
          {
            accessibilityRole: "button",
            accessibilityLabel: label,
            onPress,
            disabled,
          },
          React.createElement("Text", null, label)
        ),
      ScreenScrollView: ({ children }: any) =>
        React.createElement("View", null, children),
      ScreenTitle: ({ title }: any) => React.createElement("Text", null, title),
      SellerCard: ({ title, children }: any) =>
        React.createElement(
          "View",
          null,
          title ? React.createElement("Text", null, title) : null,
          children
        ),
      SellerField: ({ label, value, onChangeText, editable = true }: any) =>
        React.createElement("TextInput", {
          accessibilityLabel: label,
          value,
          onChangeText,
          editable,
        }),
      StatusPill: ({ label }: any) => React.createElement("Text", null, label),
    };
  },
  { virtual: true }
);
jest.mock(
  "../../components/loading-screen",
  () => {
    const React = require("react");
    return ({ message }: { message: string }) =>
      React.createElement("Text", null, message);
  },
  { virtual: true }
);
jest.mock("../../lib/api-base-url", () => ({ getApiBaseUrl: () => "" }), {
  virtual: true,
});
jest.mock("../../lib/api-client", () => ({ mobileApiClient: {} }), {
  virtual: true,
});
jest.mock(
  "../../lib/error-utils",
  () => ({
    getErrorMessage: (error: Error) => error.message,
  }),
  {
    virtual: true,
  }
);
jest.mock(
  "../../lib/storefront-basics-draft",
  () => ({
    readStorefrontBasicsDraft: (...args: unknown[]) => mockReadDraft(...args),
    saveStorefrontBasicsDraft: (...args: unknown[]) => mockSaveDraft(...args),
    clearStorefrontBasicsDraft: (...args: unknown[]) => mockClearDraft(...args),
  }),
  { virtual: true }
);
jest.mock(
  "@self-sown/nostr",
  () => ({
    createSignedSellerActionAuthEventAsync: jest.fn(),
    createSignedStorefrontSlugAuthEventAsync: jest.fn(),
    publishSellerShopProfile: jest.fn(),
  }),
  { virtual: true }
);
jest.mock("../../theme/tokens", () => ({ sellerThemeTokens: {} }), {
  virtual: true,
});

const { render, fireEvent, waitFor, cleanup } =
  require("@testing-library/react-native") as typeof import("@testing-library/react-native");
const React = require("react");
const StorefrontScreen =
  require("../../apps/mobile/app/(tabs)/storefront/index").default;

afterEach(async () => {
  await cleanup();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockReadDraft.mockResolvedValue(null);
});

it("restores stall basics without showing settings and leads to the first product", async () => {
  mockReadDraft.mockResolvedValueOnce({
    shopName: "Riverbend Farm",
    about: "Seasonal vegetables",
    notificationEmail: "seller@example.com",
    shopSlug: "riverbend-farm",
  });
  const screen = await render(React.createElement(StorefrontScreen));

  await waitFor(() =>
    expect(screen.getByLabelText("Stall name").props.value).toBe(
      "Riverbend Farm"
    )
  );
  expect(screen.getByText("Set up your stall")).toBeTruthy();
  expect(screen.getByText("Stall details")).toBeTruthy();
  expect(screen.queryByText("Stall design")).toBeNull();
  expect(screen.queryByText("Discount codes")).toBeNull();
  expect(screen.queryByText("Marketing")).toBeNull();
  expect(mockReadDraft).toHaveBeenCalledWith(mockPubkey);

  await fireEvent.press(screen.getByLabelText("Add your first product"));
  expect(mockRouter.push).toHaveBeenCalledWith("/listings/new?onboarding=1");
});
