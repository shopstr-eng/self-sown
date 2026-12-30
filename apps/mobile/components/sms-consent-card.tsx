import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import {
  SMS_CONSENT_LEAD,
  normalizeUsPhone,
  type SellerSession,
} from "@self-sown/domain";
import { createNip98AuthorizationHeaderAsync } from "@self-sown/nostr";
import { getApiBaseUrl } from "@/lib/api-base-url";
import { useSessionStore } from "@/stores/session-store";
import { sellerThemeTokens } from "@/theme/tokens";
import { ActionButton, SellerCard, SellerField } from "./seller-ui";

const TERMS_URL = "https://self-sown.com/terms";
const PRIVACY_URL = "https://self-sown.com/privacy";

type ConsentState = {
  optedIn?: boolean;
  orderOnly?: boolean;
  phone?: string | null;
  error?: string;
};

async function consentRequest(
  session: SellerSession,
  method: "GET" | "POST",
  body?: Record<string, unknown>
): Promise<ConsentState> {
  const url = `${getApiBaseUrl()}/api/sms/consent`;
  const payload = body ? JSON.stringify(body) : undefined;
  const response = await fetch(url, {
    method,
    headers: {
      ...(payload ? { "Content-Type": "application/json" } : {}),
      Authorization: await createNip98AuthorizationHeaderAsync({
        session,
        url,
        method,
        body: payload,
      }),
    },
    body: payload,
  });
  const data = (await response.json()) as ConsentState;
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export function SmsConsentLabel({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={SMS_CONSENT_LEAD}
        onPress={() => onChange(!checked)}
        style={{
          width: 22,
          height: 22,
          marginTop: 2,
          borderWidth: 2,
          borderColor: sellerThemeTokens.border,
          backgroundColor: checked
            ? sellerThemeTokens.primary
            : sellerThemeTokens.surface,
        }}
      />
      <Text style={{ flex: 1, color: sellerThemeTokens.text }}>
        {SMS_CONSENT_LEAD}{" "}
        <Text
          accessibilityRole="link"
          style={{ textDecorationLine: "underline" }}
          onPress={() => void Linking.openURL(TERMS_URL)}
        >
          Terms
        </Text>{" "}
        and{" "}
        <Text
          accessibilityRole="link"
          style={{ textDecorationLine: "underline" }}
          onPress={() => void Linking.openURL(PRIVACY_URL)}
        >
          Privacy Policy
        </Text>
        .
      </Text>
    </View>
  );
}

/** Optional Self-sown text consent. Unchecked unless the user already opted in. */
export function SmsConsentCard({ source }: { source: string }) {
  const session = useSessionStore((state) => state.session);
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

  const loadConsent = async () => {
    if (!session || loadedConsent || loading.current) return;
    loading.current = true;
    try {
      const data = await consentRequest(session, "GET");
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
  };

  useEffect(() => {
    let current = true;
    setPhone("");
    setConsent(false);
    setSaved(false);
    setError("");
    setLoadedConsent(false);
    setOrderOnly(false);
    touched.current = false;
    loading.current = false;
    if (!session) return;
    void fetch(`${getApiBaseUrl()}/api/sms/seller-alerts`)
      .then((response) => response.json())
      .then((data: { sending?: boolean }) => {
        if (current && data.sending) void loadConsent().catch(() => {});
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [session]);

  if (!session) return null;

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
      const data = await consentRequest(session, "POST", {
        optedIn: consent,
        phone: phone || undefined,
        source,
      });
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
    <SellerCard title="Text updates">
      <SellerField
        label="US mobile number"
        value={phone}
        onChangeText={(value) => {
          touched.current = true;
          setPhone(value);
        }}
        keyboardType="phone-pad"
        onFocus={() => void loadConsent().catch(() => {})}
      />
      <SmsConsentLabel
        checked={consent}
        onChange={(value) => {
          void loadConsent().catch(() => {});
          touched.current = true;
          setConsent(value);
        }}
      />
      <ActionButton
        label="Save text preference"
        disabled={busy || (unchanged && !canSaveOrderOnlyOptOut)}
        onPress={() => void save()}
      />
      {orderOnly ? (
        <Text>
          Texts are on for recent orders. Save with the box unchecked to turn
          them off.
        </Text>
      ) : null}
      {saved ? <Text>Text preference saved.</Text> : null}
      {error ? <Text accessibilityLiveRegion="polite">{error}</Text> : null}
    </SellerCard>
  );
}
