import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { type SellerSession } from "@self-sown/domain";
import { createNip98AuthorizationHeaderAsync } from "@self-sown/nostr";
import { getApiBaseUrl } from "@/lib/api-base-url";
import { useSessionStore } from "@/stores/session-store";
import { ActionButton, SellerCard, SellerField } from "./seller-ui";
import { SmsConsentLabel } from "./sms-consent-card";

type Settings = {
  available: boolean;
  sending?: boolean;
  phone?: string | null;
  pendingPhone?: string | null;
  consentPhone?: string | null;
  enabled?: boolean;
  optedIn?: boolean;
  error?: string;
};

const SOURCE = "mobile/home";

async function textAlertsRequest(
  session: SellerSession,
  body: Record<string, string>
): Promise<Settings> {
  const url = `${getApiBaseUrl()}/api/sms/seller-alerts`;
  const payload = JSON.stringify(body);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: await createNip98AuthorizationHeaderAsync({
        session,
        url,
        method: "POST",
        body: payload,
      }),
    },
    body: payload,
  });
  const data = (await response.json()) as Settings;
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

/** New order texts. Shown even while sending is off so consent can be collected. */
export function TextAlertsCard() {
  const session = useSessionStore((state) => state.session);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [loadedConsent, setLoadedConsent] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const touched = useRef(false);
  const loading = useRef(false);

  useEffect(() => {
    let current = true;
    setSettings(null);
    setPhone("");
    setCode("");
    setConsent(false);
    setLoadedConsent(false);
    setCodeSent(false);
    touched.current = false;
    if (session) {
      void fetch(`${getApiBaseUrl()}/api/sms/seller-alerts`)
        .then((response) => response.json())
        .then(async (data: Settings) => {
          if (!current) return;
          setSettings(data);
          if (!data.sending) return;
          const own = await textAlertsRequest(session, { action: "status" });
          if (!current) return;
          setSettings(own);
          setConsent(own.optedIn === true);
          setPhone(own.phone || own.pendingPhone || own.consentPhone || "");
          setLoadedConsent(true);
        })
        .catch(() => {
          if (current) setSettings({ available: false, sending: false });
        });
    }
    return () => {
      current = false;
    };
  }, [session]);

  if (!session || !settings) return null;

  const savedPhone =
    settings.phone || settings.pendingPhone || settings.consentPhone || "";
  const dirty = consent !== (settings.optedIn === true) || phone !== savedPhone;

  async function run(body: Record<string, string>) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const data = await textAlertsRequest(session, body);
      if (body.action === "start") setCodeSent(true);
      else {
        setSettings(data);
        if (!touched.current || body.action !== "status") {
          setConsent(data.optedIn === true);
          setPhone(data.phone || data.pendingPhone || data.consentPhone || "");
        }
        setLoadedConsent(true);
        setCodeSent(false);
        setCode("");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  const loadPreference = () => {
    if (!loadedConsent && !loading.current) {
      loading.current = true;
      void run({ action: "status" }).finally(() => {
        loading.current = false;
      });
    }
  };

  return (
    <SellerCard title="New order texts">
      {settings.enabled ? (
        <>
          <Text>{settings.phone}</Text>
          <ActionButton
            label="Turn off texts"
            variant="secondary"
            disabled={busy}
            onPress={() => void run({ action: "disable", source: SOURCE })}
          />
        </>
      ) : (
        <>
          <SellerField
            label="US mobile number"
            value={phone}
            onChangeText={(value) => {
              touched.current = true;
              setPhone(value);
            }}
            keyboardType="phone-pad"
            onFocus={loadPreference}
          />
          <SmsConsentLabel
            checked={consent}
            onChange={(value) => {
              loadPreference();
              touched.current = true;
              setConsent(value);
            }}
          />
          <ActionButton
            label={settings.sending ? "Send code" : "Save text preference"}
            disabled={
              busy ||
              (settings.sending
                ? !consent || !phone.trim()
                : !dirty || (consent && !phone.trim()))
            }
            onPress={() =>
              void run(
                settings.sending
                  ? { action: "start", phone, source: SOURCE }
                  : {
                      action: "save",
                      phone,
                      consent: consent ? "true" : "false",
                      source: SOURCE,
                    }
              )
            }
          />
          {!settings.sending && (settings.pendingPhone || settings.optedIn) ? (
            <Text>
              Preference saved. Verify this number before texts start.
            </Text>
          ) : null}
          {codeSent ? (
            <>
              <SellerField
                label="6-digit code"
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
              />
              <ActionButton
                label="Verify number"
                disabled={busy || code.trim().length !== 6}
                onPress={() =>
                  void run({ action: "verify", code, source: SOURCE })
                }
              />
            </>
          ) : null}
        </>
      )}
      {error ? <Text accessibilityLiveRegion="polite">{error}</Text> : null}
    </SellerCard>
  );
}
