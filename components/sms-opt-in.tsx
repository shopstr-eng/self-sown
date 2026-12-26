import { useEffect, useState } from "react";
import Link from "next/link";
import { Input } from "@heroui/react";
import { BUYER_SMS_CONSENT, normalizeUsPhone } from "@self-sown/domain";

export type SmsOptInValue = { phone: string; consent: boolean };
export const EMPTY_SMS_OPT_IN: SmsOptInValue = { phone: "", consent: false };

/** Optional order-update texts at checkout. Renders nothing while texting is off. */
export default function SmsOptIn({
  value,
  onChange,
}: {
  value: SmsOptInValue;
  onChange: (value: SmsOptInValue) => void;
}) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/sms/seller-alerts")
      .then((res) => res.json())
      .then((data) => active && setAvailable(data.available === true))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!available) return null;

  const invalid = value.consent && !normalizeUsPhone(value.phone);
  return (
    <div className="mt-4 space-y-2">
      <Input
        variant="bordered"
        fullWidth={true}
        type="tel"
        autoComplete="tel"
        label={<span className="text-black">US Mobile Number (optional)</span>}
        classNames={{ inputWrapper: "border-2 border-black rounded-md" }}
        value={value.phone}
        onChange={(e) => onChange({ ...value, phone: e.target.value })}
      />
      <label className="flex items-start gap-2 text-sm text-black">
        <input
          type="checkbox"
          className="mt-1"
          checked={value.consent}
          onChange={(e) => onChange({ ...value, consent: e.target.checked })}
        />
        <span>
          {BUYER_SMS_CONSENT}{" "}
          <Link href="/terms" target="_blank" className="underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" target="_blank" className="underline">
            Privacy Policy
          </Link>
        </span>
      </label>
      {invalid && (
        <p className="text-xs font-medium text-red-500">
          Enter a US mobile number to get texts.
        </p>
      )}
    </div>
  );
}
