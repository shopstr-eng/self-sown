/** @jest-environment node */

import { createEmptySellerListingDraft } from "@self-sown/domain";
import {
  clearOnboardingListingDraft,
  onboardingListingDraftStorageKey,
  readOnboardingListingDraft,
  saveOnboardingListingDraft,
} from "../../apps/mobile/lib/onboarding-listing-draft";

const mockListingDraftValues = new Map<string, string>();
jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({
    getItem: jest.fn(
      async (key: string) => mockListingDraftValues.get(key) ?? null
    ),
    setItem: jest.fn(async (key: string, value: string) => {
      mockListingDraftValues.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockListingDraftValues.delete(key);
    }),
  }),
  { virtual: true }
);

const sellerA = "a".repeat(64);
const sellerB = "b".repeat(64);
const draft = {
  ...createEmptySellerListingDraft(),
  title: "Seasonal vegetable box",
  price: "24",
};

beforeEach(() => mockListingDraftValues.clear());

it("restores the first-product draft only for its seller", async () => {
  await saveOnboardingListingDraft(sellerA, draft);

  await expect(readOnboardingListingDraft(sellerA)).resolves.toEqual(draft);
  await expect(readOnboardingListingDraft(sellerB)).resolves.toBeNull();
});

it("clears the published seller draft without affecting another account", async () => {
  await saveOnboardingListingDraft(sellerA, draft);
  await saveOnboardingListingDraft(sellerB, {
    ...draft,
    title: "Cedar honey",
  });

  await clearOnboardingListingDraft(sellerA);

  await expect(readOnboardingListingDraft(sellerA)).resolves.toBeNull();
  await expect(readOnboardingListingDraft(sellerB)).resolves.toMatchObject({
    title: "Cedar honey",
  });
  expect(onboardingListingDraftStorageKey(sellerB)).toContain(sellerB);
});
