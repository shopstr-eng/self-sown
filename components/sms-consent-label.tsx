import Link from "next/link";
import { SMS_CONSENT_LEAD } from "@self-sown/domain";

export default function SmsConsentLabel({
  lead = SMS_CONSENT_LEAD,
}: {
  lead?: string;
}) {
  return (
    <span>
      {lead}{" "}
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
