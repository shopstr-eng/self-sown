import { Redirect, useFocusEffect, useRouter, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { BackHandler, Image, StyleSheet, Text } from "react-native";
import { SvgXml } from "react-native-svg";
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

const APPLE_ICON_XML =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.558-1.702"/></svg>';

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
      destination.current = (
        mode === "sign-up" ? "/storefront?onboarding=1" : "/"
      ) as Href;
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
        title={
          showNostr
            ? `${action} with Nostr`
            : mode === "sign-up"
              ? "Create your seller account"
              : "Sign in to your seller workspace"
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
              variant="secondary"
              leadingIcon={
                <Image
                  source={require("../../../public/google-icon.png")}
                  style={styles.providerLogo}
                  resizeMode="contain"
                  accessible={false}
                  testID="google-logo"
                />
              }
              disabled={provider !== null}
              loading={provider === "google"}
            />
            <ActionButton
              label={`${action} with Apple`}
              onPress={() => void handleOAuth("apple")}
              variant="secondary"
              leadingIcon={
                <SvgXml
                  xml={APPLE_ICON_XML}
                  width={20}
                  height={20}
                  testID="apple-logo"
                />
              }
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
  providerLogo: {
    width: 20,
    height: 20,
  },
  lastMethod: {
    color: sellerThemeTokens.mutedText,
    fontSize: 14,
    fontWeight: "600",
  },
});
