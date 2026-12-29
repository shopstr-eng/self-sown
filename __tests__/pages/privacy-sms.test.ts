import { readFileSync } from "fs";
import { join } from "path";

test("privacy policy says mobile numbers and SMS opt-in data are not sold for marketing", () => {
  const privacy = readFileSync(
    join(process.cwd(), "pages/privacy/index.tsx"),
    "utf8"
  );
  expect(privacy).toContain(
    "Mobile numbers and SMS opt-in data are not shared or sold to third parties for marketing purposes."
  );
  expect(privacy).toContain("https://self-sown.com/api/sms/inbound");
});
