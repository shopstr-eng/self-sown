import SmsConsentLabel from "@/components/sms-consent-label";

export default function SmsGuestConsent({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <SmsConsentLabel />
    </label>
  );
}

export async function saveGuestSmsConsent(
  phone: string,
  consent: boolean,
  source: string
) {
  if (!consent || !phone.trim()) return;
  const res = await fetch("/api/sms/guest-consent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, consent, source }),
  });
  const data = (await res.json().catch(() => ({}))) as { saved?: boolean };
  if (!res.ok || data.saved !== true) {
    throw new Error("Could not save text preference.");
  }
}
