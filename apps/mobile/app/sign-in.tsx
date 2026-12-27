import { Redirect, useFocusEffect, useRouter, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { BackHandler, StyleSheet, Text } from "react-native";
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
  const setLastUsedAuthMethod = useSessionUiStore(
    (state) => state.setLastUsedAuthMethod
  );
  const [provider, setProvider] = useState<"google" | "apple" | null>(null);
  const [showNostr, setShowNostr] = useState(false);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const action = mode === "sign-up" ? "Sign up" : "Sign in";
  // Also used by the signed-in redirect below, which can fire first.
  const destination = useRef<Href>("/");
  useFocusEffect(
    useCallback(() => {
      if (!showNostr) return;
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          setShowNostr(false);
          return true;
        }
      );
      return () => subscription.remove();
    }, [showNostr])
  );
  const [error, setError] = useState("");
  const handleOAuth = async (nextProvider: "google" | "apple") => {
    setProvider(nextProvider);
    setError("");
    try {
      const nextSession = await signInWithOAuth(nextProvider);
      if (!nextSession) return;
      destination.current = (mode === "sign-up" ? "/storefront" : "/") as Href;
      await saveSession(nextSession);
      setLastUsedAuthMethod(nextProvider);
      router.replace(destination.current);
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
    return <Redirect href={destination.current} />;
  }

  return (
    <ScreenScrollView>
      <ScreenTitle
        eyebrow="Self-sown for sellers"
        title={
          showNostr
            ? `${action} with Nostr`
            : mode === "sign-up"
              ? "Create your seller account"
              : "Sign in to your seller workspace"
        }
        description={
          showNostr
            ? "Choose how to access your Nostr identity."
            : "Continue with email, Google, Apple, or Nostr."
        }
      />

      <SellerCard title={showNostr ? "Nostr options" : `${action} options`}>
        {!showNostr ? (
          <>
            <ActionButton
              label={`${action} with Email`}
              onPress={() =>
                router.push({ pathname: "/email-auth", params: { mode } })
              }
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
              onPress={() => {
                setError("");
                setShowNostr(true);
              }}
              variant="secondary"
              disabled={provider !== null}
            />
            <ActionButton
              label={
                mode === "sign-in"
                  ? "New here? Sign up"
                  : "Already have an account? Sign in"
              }
              onPress={() => {
                setError("");
                setMode(mode === "sign-in" ? "sign-up" : "sign-in");
              }}
              variant="secondary"
              disabled={provider !== null}
            />
            <ActionButton
              label="Recover your account"
              onPress={() => router.push("/recover-account" as Href)}
              variant="secondary"
              disabled={provider !== null}
            />
          </>
        ) : (
          <>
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
          </>
        )}
      </SellerCard>

      {lastUsedAuthMethod ? (
        <Text style={styles.lastMethod}>
          Last successful sign-in method: {lastUsedAuthMethod}
        </Text>
      ) : null}
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  lastMethod: {
    color: sellerThemeTokens.primary,
    fontSize: 13,
    fontWeight: "700",
  },
});
