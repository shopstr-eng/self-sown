/** @jest-environment node */

import { SMS_CONSENT } from "@self-sown/domain";

test("mobile SMS consent uses the shared A2P wording", () => {
  expect(SMS_CONSENT).toContain("Consent is not a condition of purchase");
  expect(SMS_CONSENT).toContain("See our Terms and Privacy Policy.");
  expect(SMS_CONSENT).toContain("new order alerts");
});
