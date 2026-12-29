import { useContext, useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import SmsConsentLabel from "@/components/sms-consent-label";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { createNip98AuthorizationHeader } from "@/utils/nostr/nip98-auth";

type Settings = {
  available: boolean;
  sending?: boolean;
  phone?: string | null;
  enabled?: boolean;
  optedIn?: boolean;
};

/** Seller opt-in for new order texts. Always shown so consent can be collected. */
export default function TextAlertsSettings() {
  const { signer, pubkey } = useContext(SignerContext);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function call(body: Record<string, string>): Promise<boolean> {
    if (!signer) return false;
    setBusy(true);
    setError("");
    try {
      const url = `${window.location.origin}/api/sms/seller-alerts`;
      const payload = JSON.stringify(body);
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
      if (body.action !== "start") setSettings(data);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!signer || !pubkey) return;
    let active = true;
    void (async () => {
      try {
        const url = `${window.location.origin}/api/sms/seller-alerts`;
        const payload = JSON.stringify({ action: "status" });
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
        if (active && res.ok) setSettings(data);
      } catch {
        // Keep the opt-in form visible even if status cannot be loaded.
      }
    })();
    return () => {
      active = false;
    };
  }, [pubkey, signer]);

  if (!signer || !pubkey) return null;

  const sending = settings?.sending === true;
  const inputClassNames = {
    inputWrapper: "border-3 border-black rounded-lg bg-white shadow-none",
    input: "text-base !text-black",
  };
  const buttonClass = "border-2 border-black bg-white font-bold text-black";
  const sendCode = async () => {
    if (await call({ action: "start", phone })) setCodeSent(true);
  };
  const confirmCode = async () => {
    if (await call({ action: "verify", code })) {
      setCodeSent(false);
      setCode("");
      setPhone("");
      setConsent(false);
    }
  };
  const saveConsent = async () => {
    await call({
      action: "save",
      phone,
      consent: consent ? "true" : "false",
      source: "/settings/stall",
    });
  };

  return (
    <div className="space-y-2">
      <label className="block text-base font-bold text-black">
        New Order Texts
      </label>
      {settings?.enabled ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-black">{settings.phone}</span>
          <Button
            type="button"
            className={buttonClass}
            isLoading={busy}
            onPress={() => void call({ action: "disable" })}
          >
            Turn Off Texts
          </Button>
        </div>
      ) : (
        <>
          <Input
            variant="bordered"
            type="tel"
            autoComplete="tel"
            aria-label="US mobile number"
            placeholder="US mobile number"
            classNames={inputClassNames}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          />
          <label className="flex items-start gap-2 text-sm text-black">
            <input
              type="checkbox"
              className="mt-1"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <SmsConsentLabel />
          </label>
          {sending ? (
            <Button
              type="button"
              className={buttonClass}
              isLoading={busy}
              isDisabled={!consent || !phone.trim()}
              onPress={() => void sendCode()}
            >
              Send Code
            </Button>
          ) : (
            <Button
              type="button"
              className={buttonClass}
              isLoading={busy}
              isDisabled={consent && !phone.trim()}
              onPress={() => void saveConsent()}
            >
              Save text preference
            </Button>
          )}
          {codeSent && (
            <div className="flex gap-3">
              <Input
                variant="bordered"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                aria-label="6-digit code"
                placeholder="6-digit code"
                classNames={inputClassNames}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              />
              <Button
                type="button"
                className={buttonClass}
                isDisabled={busy || code.length !== 6}
                onPress={() => void confirmCode()}
              >
                Verify Number
              </Button>
            </div>
          )}
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
