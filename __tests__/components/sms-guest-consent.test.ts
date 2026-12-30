/** @jest-environment node */

import { saveGuestSmsConsent } from "@/components/sms-guest-consent";

test("guest consent treats saved:false as a failure", async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ saved: false }),
  }) as jest.Mock;

  await expect(
    saveGuestSmsConsent("5035550100", true, "/storefront")
  ).rejects.toThrow("Could not save text preference.");
});
