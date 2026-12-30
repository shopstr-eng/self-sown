import { useContext, useEffect, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import { normalizeUsPhone } from "@self-sown/domain";
import SmsConsentLabel from "@/components/sms-consent-label";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { createNip98AuthorizationHeader } from "@/utils/nostr/nip98-auth";

type ConsentState = {
  optedIn: boolean;
  orderOnly?: boolean;
  phone: string | null;
};

/** Lets a signed-in user opt in or out of Self-sown texts. */
export default function SmsConsentSettings({ source }: { source: string }) {
  const { signer, pubkey } = useContext(SignerContext);
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [loaded, setLoaded] = useState({ optedIn: false, phone: "" });
  const [loadedConsent, setLoadedConsent] = useState(false);
  const [orderOnly, setOrderOnly] = useState(false);
  const touched = useRef(false);
  const loading = useRef(false);

  async function loadConsent() {
    if (!signer || loadedConsent || loading.current) return;
    loading.current = true;
    try {
      const url = `${window.location.origin}/api/sms/consent`;
      const res = await fetch(url, {
        headers: {
          Authorization: await createNip98AuthorizationHeader(
            signer,
            url,
            "GET"
          ),
        },
      });
      const data = (await res.json()) as ConsentState;
      if (!touched.current) {
        setConsent(data.optedIn === true);
        setPhone(data.phone ?? "");
      }
      setLoaded({ optedIn: data.optedIn === true, phone: data.phone ?? "" });
      setOrderOnly(data.orderOnly === true);
      setLoadedConsent(true);
    } finally {
      loading.current = false;
    }
  }

  useEffect(() => {
    if (!signer || !pubkey) return;
    let active = true;
    void fetch("/api/sms/seller-alerts")
      .then((res) => res.json())
      .then((data: { sending?: boolean }) => {
        if (active && data.sending) void loadConsent().catch(() => {});
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pubkey, signer]);

  if (!signer || !pubkey) return null;

  const canSaveOrderOnlyOptOut = orderOnly && !consent;
  const unchanged = consent === loaded.optedIn && phone === loaded.phone;
  const save = async () => {
    if (unchanged && !canSaveOrderOnlyOptOut) return;
    if (consent && !normalizeUsPhone(phone)) {
      setError("Enter a US mobile number to get texts.");
      return;
    }
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const url = `${window.location.origin}/api/sms/consent`;
      const payload = JSON.stringify({
        optedIn: consent,
        phone: phone || undefined,
        source,
      });
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: await createNip98AuthorizationHeader(
            signer,
            url,
            "POST",
            payload
          ),
        },
        body: payload,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed.");
      setConsent(data.optedIn === true);
      setPhone(data.phone ?? "");
      setLoaded({ optedIn: data.optedIn === true, phone: data.phone ?? "" });
      setLoadedConsent(true);
      setOrderOnly(data.orderOnly === true);
      touched.current = false;
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-base font-bold text-black">
        Text updates
      </label>
      <Input
        variant="bordered"
        type="tel"
        autoComplete="tel"
        aria-label="US mobile number"
        placeholder="US mobile number"
        classNames={{
          inputWrapper: "border-3 border-black rounded-lg bg-white shadow-none",
          input: "text-base !text-black",
        }}
        value={phone}
        onFocus={() => void loadConsent().catch(() => {})}
        onChange={(e) => {
          touched.current = true;
          setPhone(e.target.value);
        }}
      />
      <label className="flex items-start gap-2 text-sm text-black">
        <input
          type="checkbox"
          className="mt-1"
          checked={consent}
          onFocus={() => void loadConsent().catch(() => {})}
          onChange={(e) => {
            touched.current = true;
            setConsent(e.target.checked);
          }}
        />
        <SmsConsentLabel />
      </label>
      <Button
        type="button"
        className="border-2 border-black bg-white font-bold text-black"
        isLoading={busy}
        isDisabled={unchanged && !canSaveOrderOnlyOptOut}
        onPress={() => void save()}
      >
        Save text preference
      </Button>
      {orderOnly && (
        <p className="text-sm text-black">
          Texts are on for recent orders. Save with the box unchecked to turn
          them off.
        </p>
      )}
      {saved && <p className="text-sm text-black">Text preference saved.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
