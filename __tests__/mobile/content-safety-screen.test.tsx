/** @jest-environment node */
import React from "react";

const owner = "a".repeat(64);
const target = "b".repeat(64);
let mockBlocked: string[] = [];
const mockFetch = jest.fn(async () => [] as unknown[]);
jest.mock(
  "react-native",
  () => ({
    View: "View",
    Text: "Text",
    Alert: { alert: jest.fn() },
    StyleSheet: { create: (v: unknown) => v, flatten: (v: unknown) => v },
  }),
  { virtual: true }
);
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ cancelQueries: jest.fn(), setQueryData: jest.fn() }),
}));
jest.mock("nostr-tools", () => ({
  verifyEvent: (event: { sig: string }) => event.sig === "valid",
}));
jest.mock("../../apps/mobile/stores/session-store", () => ({
  useSessionStore: (select: (state: unknown) => unknown) =>
    select({ session: { pubkey: "a".repeat(64) } }),
}));
jest.mock("../../apps/mobile/hooks/use-content-safety", () => ({
  useContentSafety: () => ({ data: mockBlocked }),
}));
jest.mock("../../apps/mobile/lib/content-safety-runtime", () => ({
  decodeSafetyPubkey: (value: string) => value,
  safetyQueryKey: (value: string) => ["content-safety", value],
}));
jest.mock("../../apps/mobile/lib/api-client", () => ({
  mobileApiClient: {
    fetchProducts: (...args: unknown[]) => mockFetch(...(args as [])),
  },
}));
jest.mock("../../apps/mobile/components/content-safety-actions", () => ({
  ContentSafetyActions: (props: object) =>
    React.createElement("SafetyActions", props),
}));
jest.mock("../../apps/mobile/components/seller-ui", () => ({
  ActionButton: (props: object) => React.createElement("ActionButton", props),
  SellerField: (props: object) => React.createElement("SellerField", props),
  ScreenTitle: (props: object) => React.createElement("ScreenTitle", props),
  ScreenScrollView: ({ children }: React.PropsWithChildren) =>
    React.createElement("View", null, children),
  SellerCard: ({
    children,
    title,
    description,
  }: React.PropsWithChildren<{ title: string; description: string }>) =>
    React.createElement(
      "View",
      null,
      React.createElement("Text", null, title),
      React.createElement("Text", null, description),
      children
    ),
}));
const { render, fireEvent } =
  require("@testing-library/react-native") as typeof import("@testing-library/react-native");
const { default: SafetyScreen } =
  require("../../apps/mobile/app/(tabs)/settings/safety") as {
    default: React.ComponentType;
  };

async function lookup() {
  const app = await render(<SafetyScreen />);
  const field = app.container.queryAll((n) => n.type === "SellerField")[0]!;
  await fireEvent(field, "changeText", target);
  const button = app.container.queryAll(
    (n) => n.type === "ActionButton" && n.props.label === "Look up account"
  )[0]!;
  await fireEvent.press(button);
  return app;
}
beforeEach(() => {
  jest.clearAllMocks();
  mockBlocked = [];
});
describe("public-content safety screen", () => {
  it("shows only verified public listings belonging to the requested account", async () => {
    mockFetch.mockResolvedValueOnce([
      {
        kind: 30402,
        pubkey: target,
        id: "c".repeat(64),
        sig: "valid",
        tags: [["title", "Carrots"]],
      },
      {
        kind: 30402,
        pubkey: owner,
        id: "d".repeat(64),
        sig: "valid",
        tags: [["title", "Other seller"]],
      },
      {
        kind: 30402,
        pubkey: target,
        id: "e".repeat(64),
        sig: "forged",
        tags: [["title", "Forged"]],
      },
      {
        kind: 1059,
        pubkey: target,
        id: "f".repeat(64),
        sig: "valid",
        tags: [["title", "Private message"]],
      },
    ]);
    const app = await lookup();
    expect(app.getByText("Carrots")).toBeDefined();
    expect(app.queryByText("Other seller")).toBeNull();
    expect(app.queryByText("Forged")).toBeNull();
    expect(app.queryByText("Private message")).toBeNull();
    const actions = app.container.queryAll((n) => n.type === "SafetyActions");
    expect(actions.map((n) => n.props.eventId).filter(Boolean)).toEqual([
      "c".repeat(64),
    ]);
  });
  it("does not display sensitive titles or media, but keeps reporting available", async () => {
    mockFetch.mockResolvedValueOnce([
      {
        kind: 30402,
        pubkey: target,
        id: "c".repeat(64),
        sig: "valid",
        tags: [
          ["title", "Sensitive title"],
          ["image", "https://unsafe.example/image"],
          ["content-warning"],
        ],
      },
    ]);
    const app = await lookup();
    expect(app.getByText("Sensitive content hidden")).toBeDefined();
    expect(app.queryByText("Sensitive title")).toBeNull();
    expect(app.container.queryAll((n) => n.type === "Image")).toHaveLength(0);
    expect(
      app.container.queryAll(
        (n) => n.type === "SafetyActions" && !!n.props.eventId
      )
    ).toHaveLength(1);
  });
  it("hides blocked public listings without affecting other saved accounts", async () => {
    mockBlocked = [target];
    mockFetch.mockResolvedValueOnce([
      {
        kind: 30402,
        pubkey: target,
        id: "c".repeat(64),
        sig: "valid",
        tags: [["title", "Hidden carrots"]],
      },
    ]);
    const app = await lookup();
    expect(app.getByText("Public content hidden")).toBeDefined();
    expect(app.queryByText("Hidden carrots")).toBeNull();
    expect(mockBlocked).toEqual([target]);
  });
});
