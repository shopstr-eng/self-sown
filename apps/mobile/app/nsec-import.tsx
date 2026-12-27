import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import {
  createSellerSessionFromNsec,
  validateSellerNsec,
} from "@self-sown/nostr";

import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
  SellerField,
} from "@/components/seller-ui";
import { useSessionUiStore } from "@/stores/session-ui-store";
import { useSessionStore } from "@/stores/session-store";
import { sellerThemeTokens } from "@/theme/tokens";
import { nip19 } from "nostr-tools";
import * as nip49 from "nostr-tools/nip49";

export default function NsecImportScreen() {
  const router = useRouter();
  const saveSession = useSessionStore((state) => state.saveSession);
  const setLastUsedAuthMethod = useSessionUiStore(
    (state) => state.setLastUsedAuthMethod
  );

  const [nsec, setNsec] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleImport = async () => {
    setSubmitting(true);
    setError("");
    let privateKey = nsec.trim();
    try {
      if (privateKey.startsWith("ncryptsec1")) {
        if (!password)
          throw new Error("Enter the password for your encrypted key.");
        // Yield before the CPU-intensive NIP-49 operation so the loading state paints.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        privateKey = nip19.nsecEncode(
          await nip49.decrypt(privateKey, password)
        );
      }
    } catch {
      setError(
        "Could not unlock the encrypted key. Check the key and password."
      );
      setSubmitting(false);
      return;
    }
    const validation = validateSellerNsec(privateKey);
    if (!validation.valid || !validation.normalized) {
      setError(validation.error ?? "Enter a valid nsec key.");
      setSubmitting(false);
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      await saveSession(
        createSellerSessionFromNsec(validation.normalized, {
          authMethod: "nsec",
        })
      );
      setLastUsedAuthMethod("nsec");
      router.replace("/");
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Failed to import your seller key."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenScrollView>
      <ScreenTitle
        title="Import an existing seller key"
        description="Use this when you already manage the same Self-sown seller identity on web and want to continue with that account on mobile."
      />

      <SellerCard title="Nostr secret key">
        <SellerField
          label="nsec or ncryptsec"
          value={nsec}
          onChangeText={(value) => {
            setNsec(value);
            if (error) {
              setError("");
            }
          }}
          placeholder="nsec1... or ncryptsec1..."
          autoCapitalize="none"
        />
        {nsec.trim().startsWith("ncryptsec1") ? (
          <SellerField
            label="Encrypted key password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
          />
        ) : null}
        <Text style={styles.helpText}>
          Your key is stored in this device’s secure storage. Encrypted keys are
          unlocked on this device; the password is not stored.
        </Text>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <ActionButton
          label="Import seller key"
          onPress={() => void handleImport()}
          loading={submitting}
          disabled={!nsec.trim()}
        />
      </SellerCard>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  helpText: {
    color: sellerThemeTokens.mutedText,
    fontSize: 14,
    lineHeight: 21,
  },
  errorText: {
    color: sellerThemeTokens.danger,
    fontSize: 14,
    fontWeight: "600",
  },
});
