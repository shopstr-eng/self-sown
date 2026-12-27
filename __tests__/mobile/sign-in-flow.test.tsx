/** @jest-environment node */

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockBackRemove = jest.fn();
jest.mock(
  "expo-router",
  () => ({
    useRouter: () => mockRouter,
    useFocusEffect: (effect: () => unknown) =>
      require("react").useEffect(effect, [effect]),
    Redirect: () => null,
  }),
  { virtual: true }
);
jest.mock(
  "react-native",
  () => ({
    View: "View",
    Text: "Text",
    StyleSheet: {
      create: (styles: unknown) => styles,
      flatten: (styles: unknown) => styles,
    },
    Image: "Image",
    BackHandler: {
      addEventListener: jest.fn(() => ({ remove: mockBackRemove })),
    },
  }),
  { virtual: true }
);
jest.mock("react-native-svg", () => ({ SvgXml: "SvgXml" }), {
  virtual: true,
});
const mockSaveSession = jest.fn();
const mockSetLastUsed = jest.fn();
jest.mock(
  "../../stores/session-store",
  () => ({
    useSessionStore: (selector: any) =>
      selector({ session: null, saveSession: mockSaveSession }),
  }),
  { virtual: true }
);
jest.mock(
  "../../stores/session-ui-store",
  () => ({
    useSessionUiStore: (selector: any) =>
      selector({
        lastUsedAuthMethod: null,
        setLastUsedAuthMethod: mockSetLastUsed,
      }),
  }),
  { virtual: true }
);
jest.mock("../../theme/tokens", () => ({ sellerThemeTokens: {} }), {
  virtual: true,
});
const mockOAuth = jest.fn();
jest.mock(
  "../../lib/oauth",
  () => ({
    signInWithOAuth: (...args: unknown[]) => mockOAuth(...args),
  }),
  { virtual: true }
);
jest.mock(
  "../../components/seller-ui",
  () => {
    const React = require("react");
    return {
      ScreenScrollView: ({ children }: any) =>
        React.createElement("View", null, children),
      SellerCard: ({ children }: any) =>
        React.createElement("View", null, children),
      ScreenTitle: ({ title }: any) => React.createElement("Text", null, title),
      ActionButton: ({
        label,
        onPress,
        disabled,
        variant = "primary",
        leadingIcon,
      }: any) =>
        React.createElement(
          "View",
          {
            accessibilityRole: "button",
            accessibilityLabel: label,
            onPress,
            disabled,
            variant,
          },
          leadingIcon,
          React.createElement("Text", null, label)
        ),
    };
  },
  { virtual: true }
);

const { render, fireEvent, cleanup } = require("@testing-library/react-native");
const SignIn = require("../../apps/mobile/app/sign-in").default;
afterEach(cleanup);
beforeEach(() => jest.clearAllMocks());

it("keeps Nostr methods inside their submenu and returns to the main menu", async () => {
  const screen = await render(<SignIn />);
  expect(screen.queryByText("Import nsec or encrypted key")).toBeNull();
  expect(screen.getByText("Sign in with Email")).toBeTruthy();
  expect(screen.getByText("Sign in with Google")).toBeTruthy();
  expect(screen.getByText("Sign in with Apple")).toBeTruthy();
  await fireEvent.press(screen.getByText("Sign in with Nostr"));
  expect(screen.getByText("Nostr Bunker")).toBeTruthy();
  expect(screen.getByText("Import nsec or encrypted key")).toBeTruthy();
  expect(screen.queryByText("Sign in with Google")).toBeNull();
  await fireEvent.press(screen.getByText("Back to sign in options"));
  expect(screen.getByText("Sign in with Google")).toBeTruthy();
  expect(screen.queryByText("Import nsec or encrypted key")).toBeNull();
});

it("uses one primary sign-in method and keeps other providers secondary", async () => {
  const screen = await render(<SignIn />);
  expect(screen.getByLabelText("Sign in with Email").props.variant).toBe(
    "primary"
  );
  expect(screen.getByLabelText("Sign in with Google").props.variant).toBe(
    "secondary"
  );
  expect(screen.getByLabelText("Sign in with Apple").props.variant).toBe(
    "secondary"
  );
});

it("uses the web brand marks on the shared sign-in and sign-up buttons", async () => {
  const screen = await render(<SignIn />);
  expect(screen.getByTestId("google-logo")).toBeTruthy();
  expect(screen.getByTestId("apple-logo")).toBeTruthy();

  await fireEvent.press(screen.getByText("New here? Sign up"));
  expect(screen.getByTestId("google-logo")).toBeTruthy();
  expect(screen.getByTestId("apple-logo")).toBeTruthy();
});

it("preserves sign-up mode through the Nostr submenu and email navigation", async () => {
  const screen = await render(<SignIn />);
  await fireEvent.press(screen.getByText("New here? Sign up"));
  await fireEvent.press(screen.getByText("Sign up with Nostr"));
  await fireEvent.press(screen.getByText("Back to sign up options"));
  await fireEvent.press(screen.getByText("Sign up with Email"));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: "/email-auth",
    params: { mode: "sign-up" },
  });
});

it("does not create a session when OAuth is cancelled", async () => {
  mockOAuth.mockResolvedValue(null);
  const screen = await render(<SignIn />);
  await fireEvent.press(screen.getByText("Sign in with Google"));
  expect(mockOAuth).toHaveBeenCalledWith("google");
  expect(mockSaveSession).not.toHaveBeenCalled();
});

it.each([
  ["sign-in", "/"],
  ["sign-up", "/storefront?onboarding=1"],
])("sends an OAuth %s to %s", async (mode, destination) => {
  mockOAuth.mockResolvedValue({ pubkey: "pk" });
  const screen = await render(<SignIn />);
  if (mode === "sign-up") {
    await fireEvent.press(screen.getByText("New here? Sign up"));
  }
  const action = mode === "sign-up" ? "Sign up" : "Sign in";
  await fireEvent.press(screen.getByText(`${action} with Google`));
  expect(mockRouter.replace).toHaveBeenCalledWith(destination);
});
