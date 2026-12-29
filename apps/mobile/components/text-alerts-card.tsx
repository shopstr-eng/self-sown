import { useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { SMS_CONSENT, type SellerSession } from "@self-sown/domain";
import { createNip98AuthorizationHeaderAsync } from "@self-sown/nostr";
import { getApiBaseUrl } from "@/lib/api-base-url";
import { useSessionStore } from "@/stores/session-store";
import { ActionButton, SellerCard, SellerField } from "./seller-ui";

type Settings = {
  available: boolean;
  sending?: boolean;
  phone?: string | null;
  enabled?: boolean;
  error?: string;
};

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
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setSettings(null);
    setPhone("");
    setCode("");
    setConsent(false);
    setCodeSent(false);
    if (session) {
      // Check availability first so no signer prompt appears while it's off.
      void textAlertsRequest(session, { action: "status" })
        .then((own) => {
          if (current) setSettings(own);
        })
        .catch(() => {});
    }
    return () => {
      current = false;
    };
  }, [session]);

  if (!session || !settings) return null;

  async function run(body: Record<string, string>) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const data = await textAlertsRequest(session, body);
      if (body.action === "start") setCodeSent(true);
      else {
        setSettings(data);
        setCodeSent(false);
        setCode("");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SellerCard title="New order texts">
      {settings.enabled ? (
        <>
          <Text>{settings.phone}</Text>
          <ActionButton
            label="Turn off texts"
            variant="secondary"
            disabled={busy}
            onPress={() => void run({ action: "disable" })}
          />
        </>
      ) : (
        <>
          <SellerField
            label="US mobile number"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          <View style={{ flexDirection: "row", gap: 12 }}>
            <Switch
              accessibilityLabel={SMS_CONSENT}
              value={consent}
              onValueChange={setConsent}
            />
            <Text style={{ flex: 1 }}>
              {SMS_CONSENT} Terms and Privacy Policy.
            </Text>
          </View>
          <ActionButton
            label={settings.sending ? "Send code" : "Save text preference"}
            disabled={
              busy ||
              (settings.sending
                ? !consent || !phone.trim()
                : consent && !phone.trim())
            }
            onPress={() =>
              void run(
                settings.sending
                  ? { action: "start", phone }
                  : {
                      action: "save",
                      phone,
                      consent: consent ? "true" : "false",
                      source: "mobile/settings",
                    }
              )
            }
          />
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
                onPress={() => void run({ action: "verify", code })}
              />
            </>
          ) : null}
        </>
      )}
      {error ? <Text accessibilityLiveRegion="polite">{error}</Text> : null}
    </SellerCard>
  );
}
