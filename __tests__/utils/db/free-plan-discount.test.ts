/** @jest-environment node */

import { validateDiscountCode } from "@/utils/db/db-service";

jest.mock("@/utils/pro/membership", () => ({
  isPubkeyProEntitled: jest.fn(async () => false),
}));

test("a discount code does not apply for a seller without a paid plan", async () => {
  await expect(validateDiscountCode("SAVE10", "a".repeat(64))).resolves.toEqual(
    { valid: false }
  );
});
