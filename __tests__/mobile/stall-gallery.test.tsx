/** @jest-environment node */
import React from "react";
import type { StorefrontConfig } from "@self-sown/domain";
const original: StorefrontConfig = {
  sections: [{ type: "text", heading: "Keep", id: "old" }],
  acceptBitcoin: false,
};
const mockState = {
  draft: original,
  saving: false,
  update: (fn: (current: StorefrontConfig) => StorefrontConfig) => {
    mockState.draft = fn(mockState.draft);
  },
};
const mockAlert = jest.fn();
jest.mock(
  "react-native",
  () => ({
    Text: "Text",
    View: "View",
    Pressable: "Pressable",
    Alert: { alert: mockAlert },
    StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s },
  }),
  { virtual: true }
);
jest.mock("../../components/design-screen", () => ({ DesignScreen: "View" }), {
  virtual: true,
});
jest.mock(
  "../../components/design-controls",
  () => ({
    DesignHint: "Text",
    OptionChips: ({
      options,
      onChange,
    }: {
      options: { label: string; value: string }[];
      onChange: (v: string) => void;
    }) =>
      options.map((o) =>
        React.createElement(
          "Text",
          { key: o.value, onPress: () => onChange(o.value) },
          o.label
        )
      ),
  }),
  { virtual: true }
);
jest.mock(
  "../../components/seller-ui",
  () => ({
    SellerCard: "View",
    ActionButton: ({
      label,
      onPress,
    }: {
      label: string;
      onPress: () => void;
    }) => React.createElement("Text", { onPress }, label),
  }),
  { virtual: true }
);
jest.mock(
  "../../stores/session-store",
  () => ({ useSessionStore: () => ({ pubkey: "seller" }) }),
  { virtual: true }
);
jest.mock(
  "../../hooks/use-seller-bootstrap",
  () => ({
    useSellerProfile: () => ({
      data: { content: { name: "Cider", about: "Orchard", ui: {} } },
    }),
  }),
  { virtual: true }
);
jest.mock(
  "../../lib/storefront-design-store",
  () => ({
    useStorefrontDesignStore: Object.assign(() => mockState, {
      getState: () => mockState,
    }),
  }),
  { virtual: true }
);
const { render, fireEvent, act } =
  require("@testing-library/react-native") as typeof import("@testing-library/react-native");
const Templates =
  require("../../apps/mobile/app/(tabs)/storefront/design/templates")
    .default as React.ComponentType;
test("mobile template changes require Apply and replacing sections needs confirmation", async () => {
  const app = await render(<Templates />);
  await fireEvent.press(app.getByText("Kiln"));
  expect(mockState.draft).toBe(original);
  await fireEvent.press(app.getByText("Apply to draft"));
  expect(mockState.draft.sections).toBe(original.sections);
  await fireEvent.press(app.getByText("Undo Kiln"));
  expect(mockState.draft).toBe(original);
  await fireEvent.press(app.getByText("New homepage"));
  await fireEvent.press(app.getByText("Apply to draft"));
  expect(mockState.draft).toBe(original);
  await act(async () => {
    mockAlert.mock.calls[0]![2][1].onPress();
  });
  expect(mockState.draft.sections?.[0]).toMatchObject({
    heading: "Cider",
    heroAlign: "right",
  });
  expect(mockState.draft.acceptBitcoin).toBe(false);
});
