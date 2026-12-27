/** @jest-environment node */

import {
  clearStorefrontBasicsDraft,
  readStorefrontBasicsDraft,
  saveStorefrontBasicsDraft,
  storefrontBasicsDraftStorageKey,
} from "../../apps/mobile/lib/storefront-basics-draft";

const mockValues = new Map<string, string>();
jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({
    getItem: jest.fn(async (key: string) => mockValues.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockValues.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockValues.delete(key);
    }),
  }),
  { virtual: true }
);

const sellerA = "a".repeat(64);
const sellerB = "b".repeat(64);
const draft = {
  shopName: "Riverbend Farm",
  about: "Seasonal vegetables",
  notificationEmail: "seller@example.com",
  shopSlug: "riverbend-farm",
};

beforeEach(() => mockValues.clear());

it("restores a draft only for the seller who saved it", async () => {
  await saveStorefrontBasicsDraft(sellerA, draft);

  await expect(readStorefrontBasicsDraft(sellerA)).resolves.toEqual(draft);
  await expect(readStorefrontBasicsDraft(sellerB)).resolves.toBeNull();
});

it("clears a seller draft without affecting another seller", async () => {
  await saveStorefrontBasicsDraft(sellerA, draft);
  await saveStorefrontBasicsDraft(sellerB, {
    ...draft,
    shopName: "Cedar Hill Farm",
  });

  await clearStorefrontBasicsDraft(sellerA);

  await expect(readStorefrontBasicsDraft(sellerA)).resolves.toBeNull();
  await expect(readStorefrontBasicsDraft(sellerB)).resolves.toMatchObject({
    shopName: "Cedar Hill Farm",
  });
  expect(storefrontBasicsDraftStorageKey(sellerB)).toContain(sellerB);
});

it("keeps the latest draft when writes overlap", async () => {
  const olderDraft = { ...draft, shopName: "Older name" };
  const newerDraft = { ...draft, shopName: "Latest name" };

  await Promise.all([
    saveStorefrontBasicsDraft(sellerA, olderDraft),
    saveStorefrontBasicsDraft(sellerA, newerDraft),
  ]);

  await expect(readStorefrontBasicsDraft(sellerA)).resolves.toEqual(newerDraft);
});
