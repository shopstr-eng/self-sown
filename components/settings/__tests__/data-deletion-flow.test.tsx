import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DeletionReceipt } from "@self-sown/domain";
import { DELETION_CATEGORIES } from "@self-sown/domain";
import DataDeletionFlow from "../data-deletion-flow";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { RelaysContext } from "@/utils/context/context";

jest.mock("next/router", () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock("@/components/sign-in/SignInModal", () => () => null);
jest.mock("@self-sown/nostr", () => {
  const client = {
    prepare: jest.fn(),
    execute: jest.fn(),
    status: jest.fn(),
    retryRelays: jest.fn(),
  };
  return { createDeletionClient: () => ({ ...client }), __client: client };
});

const mockClient = (
  jest.requireMock("@self-sown/nostr") as {
    __client: {
      prepare: jest.Mock;
      execute: jest.Mock;
      status: jest.Mock;
      retryRelays: jest.Mock;
    };
  }
).__client;
jest.mock("@/utils/nostr/nostr-helper-functions", () => ({
  clearIdentitySignInSession: jest.fn(() => true),
}));

const categories = Object.keys(DELETION_CATEGORIES) as Array<
  keyof typeof DELETION_CATEGORIES
>;
const receipt = (
  overrides: Partial<DeletionReceipt> = {}
): DeletionReceipt => ({
  id: "req-73a1",
  mode: "data",
  categories: ["content"],
  status: "prepared",
  eventCount: 18,
  counts: { cached: 18 },
  blockers: [],
  retained: [],
  relays: ["wss://relay.example"],
  relayResults: [],
  templates: [],
  ...overrides,
});

function renderFlow(pubkey = "a".repeat(64)) {
  const signer = { sign: jest.fn(), getPubKey: jest.fn() };
  return render(
    <SignerContext.Provider
      value={{
        signer: signer as never,
        isLoggedIn: true,
        isAuthStateResolved: true,
        pubkey,
        clearSession: jest.fn(),
      }}
    >
      <RelaysContext.Provider
        value={{
          relayList: [],
          readRelayList: [],
          writeRelayList: [],
          isLoading: false,
        }}
      >
        <DataDeletionFlow />
      </RelaysContext.Provider>
    </SignerContext.Provider>
  );
}

describe("DataDeletionFlow", () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    mockClient.prepare.mockResolvedValue(receipt());
    mockClient.status.mockResolvedValue(receipt());
  });

  it("resets the backup acknowledgement on a new request and can refresh a blocker preview", async () => {
    mockClient.prepare.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(
      receipt({
        id: "req-93bc",
        mode: "account",
        categories,
        blockers: ["Resolve the active subscription before account removal."],
      })
    );
    renderFlow();

    fireEvent.click(
      screen.getByRole("button", { name: "Select all supported data" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Review deletion" }));
    expect(
      await screen.findByText(/18 cached events in scope/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /0 own-authored Nostr deletion events prepared for signing/
      )
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I understand this cannot be undone/,
      })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Start a new request" })
    );
    expect(
      screen.queryByRole("checkbox", {
        name: /I understand this cannot be undone/,
      })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Delete my account/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review deletion" }));
    expect(
      await screen.findByText(
        "Resolve the active subscription before account removal."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start a new request" })
    ).toBeInTheDocument();
    expect(mockClient.prepare).toHaveBeenCalledTimes(2);
  });

  it("does not display a delayed request result after the signed-in identity changes", async () => {
    let resolvePrepare: ((value: DeletionReceipt) => void) | undefined;
    mockClient.prepare.mockImplementation(
      () =>
        new Promise<DeletionReceipt>((resolve) => {
          resolvePrepare = resolve;
        })
    );
    const view = renderFlow("a".repeat(64));
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Public profile, storefront/ })
    );
    fireEvent.click(screen.getByRole("button", { name: "Review deletion" }));

    view.rerender(
      <SignerContext.Provider
        value={{
          signer: { sign: jest.fn() } as never,
          isLoggedIn: true,
          isAuthStateResolved: true,
          pubkey: "b".repeat(64),
          clearSession: jest.fn(),
        }}
      >
        <RelaysContext.Provider
          value={{
            relayList: [],
            readRelayList: [],
            writeRelayList: [],
            isLoading: false,
          }}
        >
          <DataDeletionFlow />
        </RelaysContext.Provider>
      </SignerContext.Provider>
    );
    resolvePrepare?.(receipt({ id: "late-owner-a" }));
    await waitFor(() =>
      expect(screen.queryByText(/Request late-owner-a/)).not.toBeInTheDocument()
    );
    expect(
      localStorage.getItem(`self-sown:deletion-request:${"a".repeat(64)}`)
    ).toBeNull();
  });
  it("finishes saved-status recovery when relay settings refresh for the same identity", async () => {
    const owner = "a".repeat(64);
    localStorage.setItem(
      `self-sown:deletion-request:${owner}`,
      "saved-request"
    );
    let resolveStatus: ((value: DeletionReceipt) => void) | undefined;
    mockClient.status.mockImplementation(
      () =>
        new Promise<DeletionReceipt>((resolve) => {
          resolveStatus = resolve;
        })
    );
    const view = renderFlow(owner);
    await waitFor(() =>
      expect(mockClient.status).toHaveBeenCalledWith("saved-request")
    );
    view.rerender(
      <SignerContext.Provider
        value={{
          signer: { sign: jest.fn() } as never,
          isLoggedIn: true,
          isAuthStateResolved: true,
          pubkey: owner,
          clearSession: jest.fn(),
        }}
      >
        <RelaysContext.Provider
          value={{
            relayList: ["wss://updated.example"],
            readRelayList: [],
            writeRelayList: [],
            isLoading: false,
          }}
        >
          <DataDeletionFlow />
        </RelaysContext.Provider>
      </SignerContext.Provider>
    );
    resolveStatus?.(receipt());
    expect(
      await screen.findByText(/18 cached events in scope/)
    ).toBeInTheDocument();
    expect(mockClient.status).toHaveBeenCalledTimes(1);
  });
});
