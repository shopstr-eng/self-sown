import Link from "next/link";
import { SMS_CONSENT } from "@self-sown/domain";

export default function SmsConsentLabel() {
  return (
    <span>
      {SMS_CONSENT}{" "}
      <Link href="/terms" target="_blank" className="underline">
        Terms
      </Link>{" "}
      and{" "}
      <Link href="/privacy" target="_blank" className="underline">
        Privacy Policy
      </Link>
      .
    </span>
  );
}
