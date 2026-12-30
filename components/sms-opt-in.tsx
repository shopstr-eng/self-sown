import { useState } from "react";
import { Input } from "@heroui/react";
import { normalizeUsPhone } from "@self-sown/domain";
import SmsConsentLabel from "@/components/sms-consent-label";

export type SmsOptInValue = { phone: string; consent: boolean };
export const EMPTY_SMS_OPT_IN: SmsOptInValue = { phone: "", consent: false };

/** Optional order-update texts at checkout. Unchecked and never required. */
export default function SmsOptIn({
  value,
  onChange,
}: {
  value: SmsOptInValue;
  onChange: (value: SmsOptInValue) => void;
}) {
  const [touched, setTouched] = useState(false);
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
          onChange={(e) => {
            setTouched(true);
            onChange({ ...value, consent: e.target.checked });
          }}
        />
        <SmsConsentLabel />
      </label>
      {touched && invalid && (
        <p className="text-xs font-medium text-red-500">
          Enter a US mobile number to get texts.
        </p>
      )}
    </div>
  );
}
