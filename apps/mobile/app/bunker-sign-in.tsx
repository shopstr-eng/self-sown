import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { useRouter } from "expo-router";
import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
  SellerField,
} from "@/components/seller-ui";
import { signInWithBunker } from "@/lib/bunker";
import { closeSellerBunkerConnections } from "@self-sown/nostr";
import { useSessionStore } from "@/stores/session-store";
import { useSessionUiStore } from "@/stores/session-ui-store";

export default function BunkerSignInScreen() {
  const router = useRouter();
  const saveSession = useSessionStore((state) => state.saveSession);
  const setLastUsed = useSessionUiStore((state) => state.setLastUsedAuthMethod);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const completed = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!completed.current) closeSellerBunkerConnections();
    };
  }, []);
  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const session = await signInWithBunker(url.trim());
      if (!mounted.current) return;
      await saveSession(session);
      completed.current = true;
      setLastUsed("bunker");
      router.replace("/");
    } catch (caught) {
      if (mounted.current)
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not connect to your signer."
        );
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <ScreenScrollView adjustForKeyboard>
      <ScreenTitle
        title="Sign in with Nostr Bunker"
        description="Your seller key stays in your remote signer."
      />
      <SellerCard title="Connect your signer">
        <SellerField
          label="Bunker connection URL"
          value={url}
          onChangeText={setUrl}
          placeholder="bunker://..."
          autoCapitalize="none"
          secureTextEntry
          editable={!busy}
        />
        <Text>
          Approve connection, signing, and encryption requests in your signer
          when prompted.
        </Text>
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        <ActionButton
          label="Connect Nostr Bunker"
          onPress={() => void connect()}
          loading={busy}
          disabled={busy || !url.trim()}
        />
        <ActionButton
          label="Back to Nostr options"
          onPress={() => router.back()}
          variant="secondary"
        />
      </SellerCard>
    </ScreenScrollView>
  );
}
