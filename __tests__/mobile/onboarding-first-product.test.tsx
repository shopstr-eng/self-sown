/** @jest-environment node */

export {};

const mockPubkey = "a".repeat(64);
const mockSession = { pubkey: mockPubkey, email: "seller@example.com" };
const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockQueryClient = { invalidateQueries: jest.fn(async () => {}) };
const mockReadDraft = jest.fn(
  async (..._args: unknown[]): Promise<unknown> => null
);
const mockSaveDraft = jest.fn(async (..._args: unknown[]) => {});
const mockClearDraft = jest.fn(async (..._args: unknown[]) => {});
const mockSaveListing = jest.fn(async (..._args: unknown[]) => {});

jest.mock(
  "react-native",
  () => ({
    View: "View",
    Text: "Text",
    TextInput: "TextInput",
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
  "../../hooks/use-listing-editor-navigation",
  () => ({
    useListingEditorNavigation: () => (navigate: () => void) => navigate(),
  }),
  { virtual: true }
);
jest.mock(
  "../../lib/listing-editor-state",
  () => ({ listingHasUnsavedChanges: () => false }),
  { virtual: true }
);
jest.mock(
  "../../lib/onboarding-listing-draft",
  () => ({
    readOnboardingListingDraft: (...args: unknown[]) => mockReadDraft(...args),
    saveOnboardingListingDraft: (...args: unknown[]) => mockSaveDraft(...args),
    clearOnboardingListingDraft: (...args: unknown[]) =>
      mockClearDraft(...args),
  }),
  { virtual: true }
);
jest.mock(
  "../../lib/listing-images",
  () => ({
    pickAndUploadSellerListingImages: jest.fn(),
  }),
  {
    virtual: true,
  }
);
jest.mock(
  "../../lib/seller-listing-actions",
  () => ({
    saveSellerListing: (...args: unknown[]) => mockSaveListing(...args),
  }),
  {
    virtual: true,
  }
);
jest.mock(
  "../../components/seller-ui",
  () => {
    const React = require("react");
    return {
      ScreenScrollView: ({ children }: any) =>
        React.createElement("View", null, children),
      ScreenTitle: ({ title }: any) => React.createElement("Text", null, title),
    };
  },
  { virtual: true }
);
jest.mock(
  "../../components/listing-editor",
  () => {
    const React = require("react");
    return {
      ListingEditor: ({ draft, onChange }: any) =>
        React.createElement("TextInput", {
          accessibilityLabel: "Product title",
          value: draft.title,
          onChangeText: (title: string) => onChange({ ...draft, title }),
        }),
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
jest.mock(
  "@self-sown/nostr",
  () => ({ createSellerListingDTag: () => "listing-d-tag" }),
  { virtual: true }
);

const { render, fireEvent, waitFor, cleanup } =
  require("@testing-library/react-native") as typeof import("@testing-library/react-native");
const React = require("react");
const NewListingScreen =
  require("../../apps/mobile/app/(tabs)/listings/new").default;
const { createEmptySellerListingDraft } =
  require("@self-sown/domain") as typeof import("@self-sown/domain");
const savedDraft = {
  ...createEmptySellerListingDraft(),
  title: "Seasonal vegetable box",
};

afterEach(async () => {
  await cleanup();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockReadDraft.mockResolvedValue(savedDraft);
});

it("restores and persists the first-product draft for the signed-in seller", async () => {
  const screen = await render(React.createElement(NewListingScreen));

  await waitFor(() =>
    expect(screen.getByLabelText("Product title").props.value).toBe(
      "Seasonal vegetable box"
    )
  );
  expect(screen.getByText("Create your first product")).toBeTruthy();
  expect(mockReadDraft).toHaveBeenCalledWith(mockPubkey);

  await fireEvent.changeText(
    screen.getByLabelText("Product title"),
    "Updated vegetable box"
  );
  await waitFor(() =>
    expect(mockSaveDraft).toHaveBeenLastCalledWith(
      mockPubkey,
      expect.objectContaining({ title: "Updated vegetable box" })
    )
  );
});
