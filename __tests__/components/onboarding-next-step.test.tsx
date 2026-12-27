import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import OnboardingNextStep from "@/components/onboarding/onboarding-next-step";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { ProductContext, ShopMapContext } from "@/utils/context/context";
import { __resetSellerShareUrlCacheForTests } from "@/utils/storefront/seller-share-url";
import { nip19 } from "nostr-tools";

const PUBKEY = "c".repeat(64);
const mockRouter = {
  query: { onboarded: "1" },
  push: jest.fn(),
};

jest.mock("next/router", () => ({
  useRouter: () => mockRouter,
}));

function renderNextStep(shopSlug?: string) {
  return render(
    <SignerContext.Provider value={{ pubkey: PUBKEY } as never}>
      <ProductContext.Provider
        value={{ productEvents: [{ pubkey: PUBKEY }] } as never}
      >
        <ShopMapContext.Provider
          value={
            {
              shopData: new Map([
                [PUBKEY, { content: { storefront: { shopSlug } } }],
              ]),
            } as never
          }
        >
          <OnboardingNextStep />
        </ShopMapContext.Provider>
      </ProductContext.Provider>
    </SignerContext.Provider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  __resetSellerShareUrlCacheForTests();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: jest.fn().mockResolvedValue(undefined) },
  });
});

it("copies a verified custom domain after its lookup settles", async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ verified: true, domain: "farm.example" }),
  })) as unknown as typeof fetch;
  renderNextStep("preview-stall");

  const button = await screen.findByRole("button", {
    name: "Share your stall link",
  });
  fireEvent.click(button);

  await waitFor(() => {
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "https://farm.example/"
    );
  });
});

it("uses the platform stall URL only after no verified domain is found", async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ verified: false, domain: "farm.example" }),
  })) as unknown as typeof fetch;
  renderNextStep("preview-stall");

  fireEvent.click(
    await screen.findByRole("button", { name: "Share your stall link" })
  );

  await waitFor(() => {
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      `${window.location.origin}/stall/preview-stall`
    );
  });
});

it("uses the platform seller URL when no stall slug exists", async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ verified: false }),
  })) as unknown as typeof fetch;
  renderNextStep();

  fireEvent.click(
    await screen.findByRole("button", { name: "Share your stall link" })
  );

  await waitFor(() => {
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      `${window.location.origin}/marketplace/${nip19.npubEncode(PUBKEY)}`
    );
  });
});
