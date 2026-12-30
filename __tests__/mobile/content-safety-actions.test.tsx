/** @jest-environment node */
import React from "react";
import type { SellerSession } from "@self-sown/domain";

const owner = "a".repeat(64);
const target = "b".repeat(64);
const eventId = "c".repeat(64);
let mockBlocked: string[] | undefined = [];
const mockAlert = jest.fn();
const mockSave = jest.fn(async () => [target]);
const mockSync = jest.fn(async () => [target]);
const mockReport = jest.fn(async () => ({ cached: true }));
const mockSetData = jest.fn();
const mockCancel = jest.fn(async () => {});
jest.mock(
  "react-native",
  () => ({
    View: "View",
    Text: "Text",
    Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
    StyleSheet: {
      create: (value: unknown) => value,
      flatten: (value: unknown) => value,
    },
  }),
  { virtual: true }
);
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    setQueryData: mockSetData,
    cancelQueries: mockCancel,
  }),
}));
jest.mock("../../apps/mobile/hooks/use-content-safety", () => ({
  useContentSafety: () => ({ data: mockBlocked, isError: false }),
}));
jest.mock("../../apps/mobile/lib/content-safety-runtime", () => ({
  safetyQueryKey: (key: string) => ["content-safety", key],
  setAccountBlocked: (...args: unknown[]) => mockSave(...(args as [])),
  syncAccountBlock: (...args: unknown[]) => mockSync(...(args as [])),
  reportPublicContent: (...args: unknown[]) => mockReport(...(args as [])),
}));
jest.mock("../../apps/mobile/components/seller-ui", () => ({
  ActionButton: (props: object) => React.createElement("ActionButton", props),
  SellerCard: ({
    children,
    description,
  }: React.PropsWithChildren<{ description?: string }>) =>
    React.createElement(
      "View",
      null,
      React.createElement("Text", null, description),
      children
    ),
}));

const { render, fireEvent, waitFor, act } =
  require("@testing-library/react-native") as typeof import("@testing-library/react-native");
const { ContentSafetyActions } =
  require("../../apps/mobile/components/content-safety-actions") as {
    ContentSafetyActions: React.ComponentType<{
      session: SellerSession;
      pubkey: string;
      eventId?: string;
    }>;
  };
type Result = Awaited<ReturnType<typeof render>>;
const session = { pubkey: owner } as SellerSession;
async function press(app: Result, label: string) {
  const button = app.container.queryAll(
    (node) => node.type === "ActionButton" && node.props.label === label
  )[0];
  expect(button).toBeDefined();
  await fireEvent.press(button!);
}
async function confirm() {
  const buttons = mockAlert.mock.calls.at(-1)![2] as Array<{
    onPress?: () => void;
  }>;
  await act(async () => {
    buttons.at(-1)!.onPress?.();
  });
}
beforeEach(() => {
  mockBlocked = [];
  jest.clearAllMocks();
});
describe("native content safety controls", () => {
  it("requires informed confirmation and publishes only the selected public target", async () => {
    const app = await render(
      <ContentSafetyActions
        session={session}
        pubkey={target}
        eventId={eventId}
      />
    );
    await press(app, "Report public content");
    await press(app, "Sexual content or nudity");
    expect(mockReport).not.toHaveBeenCalled();
    expect(mockAlert.mock.calls.at(-1)![1]).toContain("No private messages");
    await confirm();
    await waitFor(() =>
      expect(mockReport).toHaveBeenCalledWith(
        session,
        { pubkey: target, eventId },
        "nudity"
      )
    );
    expect(
      app.getByText(/Report accepted by at least one relay/)
    ).toBeDefined();
  });
  it("blocks locally only after confirmation and explains relay limits", async () => {
    const app = await render(
      <ContentSafetyActions session={session} pubkey={target} />
    );
    expect(app.getByText(/cannot stop publication/)).toBeDefined();
    await press(app, "Block on this device");
    expect(mockSave).not.toHaveBeenCalled();
    await confirm();
    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith(owner, target, true)
    );
    expect(mockSync).not.toHaveBeenCalled();
    expect(mockSetData).toHaveBeenCalledWith(
      ["content-safety", owner],
      [target]
    );
  });
  it("offers unblocking without deleting the original order", async () => {
    mockBlocked = [target];
    const app = await render(
      <ContentSafetyActions session={session} pubkey={target} />
    );
    await press(app, "Unblock on this device");
    await confirm();
    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith(owner, target, false)
    );
  });
  it("reports relay failures visibly rather than claiming success", async () => {
    mockReport.mockRejectedValueOnce(new Error("Relay unavailable"));
    const app = await render(
      <ContentSafetyActions session={session} pubkey={target} />
    );
    await press(app, "Report account");
    await press(app, "Spam");
    await confirm();
    await waitFor(() =>
      expect(app.getByText("Relay unavailable")).toBeDefined()
    );
  });
  it("does not let an unreadable block list be overwritten", async () => {
    mockBlocked = undefined;
    const app = await render(
      <ContentSafetyActions session={session} pubkey={target} />
    );
    const buttons = app.container.queryAll(
      (node) =>
        node.type === "ActionButton" &&
        ["Block on this device", "Sync unblock to Nostr relays"].includes(
          node.props.label
        )
    );
    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => button.props.disabled)).toBe(true);
  });
});
