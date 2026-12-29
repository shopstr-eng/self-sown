import {
  SMS_CONSENT,
  BUYER_SMS_CONSENT,
  SELLER_SMS_CONSENT,
} from "@self-sown/domain";

test("SMS consent wording includes the required A2P disclosures", () => {
  for (const text of [SMS_CONSENT, BUYER_SMS_CONSENT, SELLER_SMS_CONSENT]) {
    expect(text).toContain("Message frequency varies");
    expect(text).toContain("Msg & data rates may apply");
    expect(text).toContain("Reply STOP to opt out, HELP for help");
    expect(text).toContain("Consent is not a condition of purchase");
    expect(text).toContain("See our Terms and Privacy Policy.");
    expect(text).toContain("new order alerts");
  }
});
