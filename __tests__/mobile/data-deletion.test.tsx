/** @jest-environment node */
import React from "react";
import type { DeletionReceipt } from "@self-sown/domain";

jest.mock(
  "react-native",
  () => ({
    View: "View",
    Text: "Text",
    Pressable: "Pressable",
    StyleSheet: {
      create: (styles: unknown) => styles,
      flatten: (style: unknown) => style,
    },
    Alert: { alert: jest.fn() },
    Share: { share: jest.fn(), sharedAction: "sharedAction" },
  }),
  { virtual: true }
);
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
  multiRemove: jest.fn(async () => {}),
}));
const mockState = {
  session: {
    pubkey: "a".repeat(64),
    relays: ["wss://relay.example"],
    writeRelays: ["wss://relay.example"],
  },
  clearSession: jest.fn(),
  saveSession: jest.fn(),
};
const mockClient = {
  prepare: jest.fn(),
  execute: jest.fn(),
  status: jest.fn(),
  retryRelays: jest.fn(),
};
jest.mock("@self-sown/nostr", () => ({
  createDeletionClient: () => mockClient,
  signSellerEvent: jest.fn(),
}));
jest.mock(
  "../../stores/session-store",
  () => ({
    useSessionStore: (selector: (state: typeof mockState) => unknown) =>
      selector(mockState),
  }),
  { virtual: true }
);
jest.mock(
  "../../lib/api-base-url",
  () => ({ getApiBaseUrl: () => "https://example.invalid" }),
  { virtual: true }
);
jest.mock(
  "../../lib/error-utils",
  () => ({ getErrorMessage: (error: Error) => error.message }),
  { virtual: true }
);
jest.mock(
  "../../lib/deletion-cleanup",
  () => ({ clearScopedDeletionCaches: jest.fn() }),
  { virtual: true }
);
jest.mock("../../theme/tokens", () => ({ sellerThemeTokens: {} }), {
  virtual: true,
});
jest.mock(
  "../../components/seller-ui",
  () => ({
    ScreenScrollView: ({ children }: { children: React.ReactNode }) =>
      React.createElement("View", null, children),
    ScreenTitle: ({ title }: { title: string }) =>
      React.createElement("Text", null, title),
    SellerCard: ({
      title,
      children,
    }: {
      title: string;
      children: React.ReactNode;
    }) =>
      React.createElement(
        "View",
        null,
        React.createElement("Text", null, title),
        children
      ),
    StatusPill: ({ label }: { label: string }) =>
      React.createElement("Text", null, label),
    ActionButton: ({
      label,
      onPress,
      disabled,
    }: {
      label: string;
      onPress: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        "Pressable",
        {
          accessible: true,
          accessibilityRole: "button",
          accessibilityLabel: label,
          accessibilityState: { disabled: !!disabled },
          disabled,
          onPress,
        },
        React.createElement("Text", null, label)
      ),
  }),
  { virtual: true }
);

const { render, fireEvent, waitFor, cleanup } =
  require("@testing-library/react-native") as typeof import("@testing-library/react-native");
// Require after virtual mocks: see mobile-component-render-tests memory.
const Screen = require("../../apps/mobile/app/(tabs)/settings/privacy").default;
const prepared: DeletionReceipt = {
  id: "9d6c3284-8344-4bdc-98ce-ff27681edb59",
  mode: "data",
  categories: ["content"],
  status: "prepared",
  eventCount: 1,
  counts: { cachedEvents: 1 },
  blockers: [],
  retained: ["Wallet proofs remain"],
  relays: ["wss://relay.example"],
  relayResults: [],
  templates: [],
};
beforeEach(() => {
  jest.clearAllMocks();
  mockClient.prepare.mockResolvedValue(prepared);
  mockClient.execute.mockResolvedValue({ ...prepared, status: "completed" });
});
afterEach(async () => {
  await cleanup();
});

it("renders separate account/data choices and requires backup acknowledgement", async () => {
  const ui = await render(React.createElement(Screen));
  expect(
    ui.getByRole("button", { name: "Select all supported data" })
  ).toBeTruthy();
  expect(ui.getByRole("button", { name: "Delete account" })).toBeTruthy();
  await fireEvent.press(
    ui.getByRole("button", { name: "Select all supported data" })
  );
  await fireEvent.press(
    ui.getByRole("button", { name: "Review deletion request" })
  );
  await waitFor(() => expect(mockClient.prepare).toHaveBeenCalled());
  expect(mockClient.prepare.mock.calls[0]![0].mode).toBe("data");
  expect(mockClient.prepare.mock.calls[0]![0].categories).toHaveLength(5);
  expect(
    ui.getByRole("button", { name: "Confirm and delete selected data" }).props
      .disabled
  ).toBe(true);
  await fireEvent.press(
    ui.getByRole("button", {
      name: "I backed up my key and secured wallet funds",
    })
  );
  expect(
    ui.getByRole("button", { name: "Confirm and delete selected data" }).props
      .disabled
  ).toBe(false);
});
it("shows local removal separately from failed and pending relays and exposes device cleanup", async () => {
  mockClient.execute.mockResolvedValue({
    ...prepared,
    status: "partial",
    relayResults: [
      { relay: "wss://relay.example", accepted: 0, failed: 1, pending: 2 },
    ],
  });
  const ui = await render(React.createElement(Screen));
  await fireEvent.press(
    ui.getByRole("button", { name: "Select all supported data" })
  );
  await fireEvent.press(
    ui.getByRole("button", { name: "Review deletion request" })
  );
  await waitFor(() =>
    expect(ui.getByText(/Wallet proofs remain/)).toBeTruthy()
  );
  await fireEvent.press(
    ui.getByRole("button", {
      name: "I backed up my key and secured wallet funds",
    })
  );
  await fireEvent.press(
    ui.getByRole("button", { name: "Confirm and delete selected data" })
  );
  await waitFor(() =>
    expect(
      ui.getByText(/Some relay requests failed or remain pending/)
    ).toBeTruthy()
  );
  expect(ui.getByText(/0 accepted, 1 failed, 2 pending/)).toBeTruthy();
  expect(
    ui.getByRole("button", {
      name: "Clear selected non-fund local data and preferences",
    })
  ).toBeTruthy();
  expect(mockState.clearSession).not.toHaveBeenCalled();
});
