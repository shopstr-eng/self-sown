/** @jest-environment node */
import { clearScopedDeletionCaches } from "../../apps/mobile/lib/deletion-cleanup";
import { queryClient } from "../../apps/mobile/lib/query-client";
jest.mock("@react-native-async-storage/async-storage", () => ({
  multiRemove: jest.fn(async () => {}),
}));
jest.mock("../../apps/mobile/lib/nwc", () => ({
  clearNwcConnection: jest.fn(async () => {}),
}));
jest.mock("../../apps/mobile/lib/query-client", () => ({
  queryClient: {
    cancelQueries: jest.fn(async () => {}),
    removeQueries: jest.fn(),
  },
}));
const AsyncStorage = jest.requireMock(
  "@react-native-async-storage/async-storage"
) as { multiRemove: jest.Mock };
const owner = "a".repeat(64),
  other = "b".repeat(64);
beforeEach(() => jest.clearAllMocks());
it("clears only selected identity/category caches, not another account or money/recovery", async () => {
  await clearScopedDeletionCaches(owner, ["content", "contacts"]);
  expect(AsyncStorage.multiRemove).toHaveBeenCalledWith([
    `self-sown:saved-addresses:${owner}`,
    `self-sown:user-profile:${owner}`,
    `self-sown:onboarding:storefront-basics:${owner}`,
    `self-sown:onboarding:listing:${owner}`,
  ]);
  const filters = jest.mocked(queryClient.removeQueries).mock.calls[0]![0]!;
  const predicate = filters.predicate!;
  expect(predicate({ queryKey: ["seller-profile", owner] } as never)).toBe(
    true
  );
  expect(predicate({ queryKey: ["seller-profile", other] } as never)).toBe(
    false
  );
  expect(predicate({ queryKey: ["seller-orders", owner] } as never)).toBe(
    false
  );
  expect(predicate({ queryKey: ["cashu-wallet", owner] } as never)).toBe(false);
  expect(predicate({ queryKey: ["pending-payment", owner] } as never)).toBe(
    false
  );
});
it("never attempts a storage sweep for malformed identity", async () => {
  await expect(clearScopedDeletionCaches("", ["contacts"])).rejects.toThrow(
    /identity/
  );
  expect(AsyncStorage.multiRemove).not.toHaveBeenCalled();
});
