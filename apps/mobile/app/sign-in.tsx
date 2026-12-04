import { Redirect, useFocusEffect, useRouter, type Href } from "expo-router";
import { useCallback, useState } from "react";
import { BackHandler, StyleSheet, Text, View } from "react-native";
import { signInWithOAuth } from "@/lib/oauth";

import { useSessionUiStore } from "@/stores/session-ui-store";
import { useSessionStore } from "@/stores/session-store";
import { sellerThemeTokens } from "@/theme/tokens";
import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
} from "@/components/seller-ui";

export default function SignInScreen() {
  const router = useRouter();
  const session = useSessionStore((state) => state.session);
  const saveSession = useSessionStore((state) => state.saveSession);
  const setLastUsedAuthMethod = useSessionUiStore((state) => state.setLastUsedAuthMethod);
  const [provider, setProvider] = useState<"google" | "apple" | null>(null);
  const [showNostr, setShowNostr] = useState(false);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const action = mode === "sign-up" ? "Sign up" : "Sign in";
  useFocusEffect(useCallback(() => {
    if (!showNostr) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setShowNostr(false);
      return true;
    });
    return () => subscription.remove();
  }, [showNostr]));
  const [error, setError] = useState("");
  const handleOAuth = async (nextProvider: "google" | "apple") => {
    setProvider(nextProvider);
    setError("");
    try {
      const nextSession = await signInWithOAuth(nextProvider);
      if (!nextSession) return;
      await saveSession(nextSession);
      setLastUsedAuthMethod(nextProvider);
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in.");
    } finally {
      setProvider(null);
    }
  };
  const lastUsedAuthMethod = useSessionUiStore(
    (state) => state.lastUsedAuthMethod
  );

  if (session) {
    return <Redirect href="/" />;
  }

  return (
    <ScreenScrollView>
      <ScreenTitle
        eyebrow="Self-sown for sellers"
        title={showNostr ? `${action} with Nostr` : mode === "sign-up" ? "Create your seller account" : "Sign in to your seller workspace"}
        description={showNostr ? "Choose how to access your Nostr identity." : "Continue with email, Google, Apple, or Nostr."}
      />

      <SellerCard
        title={showNostr ? "Nostr options" : `${action} options`}
        description="Use the same seller identity model as the web app, but store it securely on-device."
      >
        {!showNostr ? <>
        <ActionButton
          label={`${action} with Email`}
          onPress={() => router.push({ pathname: "/email-auth", params: { mode } })}
          disabled={provider !== null}
        />
        <ActionButton
          label={`${action} with Google`}
          onPress={() => void handleOAuth("google")}
          disabled={provider !== null}
          loading={provider === "google"}
        />
        <ActionButton
          label={`${action} with Apple`}
          onPress={() => void handleOAuth("apple")}
          disabled={provider !== null}
          loading={provider === "apple"}
        />
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        <ActionButton
          label={`${action} with Nostr`}
          onPress={() => { setError(""); setShowNostr(true); }}
          variant="secondary"
          disabled={provider !== null}
        />
        <ActionButton
          label={mode === "sign-in" ? "New here? Sign up" : "Already have an account? Sign in"}
          onPress={() => { setError(""); setMode(mode === "sign-in" ? "sign-up" : "sign-in"); }}
          variant="secondary"
          disabled={provider !== null}
        />
        <ActionButton
          label="Recover your account"
          onPress={() => router.push("/recover-account" as Href)}
          variant="secondary"
          disabled={provider !== null}
        />
        </> : <>
        <ActionButton
          label="Nostr Bunker"
          onPress={() => router.push("/bunker-sign-in" as Href)}
          variant="secondary"
        />
        <ActionButton
          label="Import nsec or encrypted key"
          onPress={() => router.push("/nsec-import" as Href)}
          variant="secondary"
        />
        <ActionButton
          label="Create a new seller key"
          onPress={() => router.push("/nsec-create" as Href)}
          variant="secondary"
        />
        <ActionButton
          label={`Back to ${mode === "sign-up" ? "sign up" : "sign in"} options`}
          onPress={() => setShowNostr(false)}
          variant="secondary"
        />
        </>}
      </SellerCard>

      <View style={styles.tipCard}>
        <Text style={styles.tipTitle}>Current focus</Text>
        <Text style={styles.tipBody}>
          Manage your storefront, edit listings, review orders, and buy shipping
          labels using your existing seller identity.
        </Text>
        {lastUsedAuthMethod ? (
          <Text style={styles.tipMeta}>
            Last successful sign-in method: {lastUsedAuthMethod}
          </Text>
        ) : null}
      </View>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  tipCard: {
    gap: 8,
    padding: 18,
    backgroundColor: sellerThemeTokens.subduedSurface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: sellerThemeTokens.border,
  },
  tipTitle: {
    color: sellerThemeTokens.text,
    fontSize: 18,
    fontWeight: "700",
  },
  tipBody: {
    color: sellerThemeTokens.mutedText,
    fontSize: 15,
    lineHeight: 22,
  },
  tipMeta: {
    color: sellerThemeTokens.primary,
    fontSize: 13,
    fontWeight: "700",
  },
});
