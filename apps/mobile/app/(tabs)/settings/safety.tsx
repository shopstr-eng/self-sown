import { useRef, useState } from "react";
import { Alert, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { verifyEvent } from "nostr-tools";
import type { NostrEventRecord } from "@self-sown/domain";
import { ContentSafetyActions } from "../../../components/content-safety-actions";
import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
  SellerField,
} from "../../../components/seller-ui";
import { useContentSafety } from "../../../hooks/use-content-safety";
import {
  decodeSafetyPubkey,
  importBlockedAccounts,
  safetyQueryKey,
} from "../../../lib/content-safety-runtime";
import { hasContentWarning, SAFETY_LIMITS } from "../../../lib/content-safety";
import { mobileApiClient } from "../../../lib/api-client";
import { getErrorMessage } from "../../../lib/error-utils";
import { useSessionStore } from "../../../stores/session-store";
import { sellerThemeTokens } from "../../../theme/tokens";

export default function SafetyScreen() {
  const session = useSessionStore((state) => state.session);
  // Remount every account's form to avoid retaining another user's targets.
  return session ? <SafetyForm key={session.pubkey} session={session} /> : null;
}

function SafetyForm({
  session,
}: {
  session: NonNullable<ReturnType<typeof useSessionStore.getState>["session"]>;
}) {
  const [input, setInput] = useState("");
  const [target, setTarget] = useState("");
  const [events, setEvents] = useState<NostrEventRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const queryClient = useQueryClient();
  const request = useRef(0);
  const safety = useContentSafety(session.pubkey);

  async function importMuteList() {
    setSyncing(true);
    setSyncMessage("");
    try {
      await queryClient.cancelQueries({
        queryKey: safetyQueryKey(session.pubkey),
      });
      const accounts = await importBlockedAccounts(session);
      queryClient.setQueryData(safetyQueryKey(session.pubkey), accounts);
      setSyncMessage(
        "Nostr account mutes imported. Existing local blocks were kept."
      );
    } catch (caught) {
      setSyncMessage(
        getErrorMessage(caught, "The Nostr mute list could not be imported.")
      );
    } finally {
      setSyncing(false);
    }
  }
  async function lookup() {
    const current = ++request.current;
    setBusy(true);
    setError("");
    setTarget("");
    setEvents([]);
    try {
      const pubkey = decodeSafetyPubkey(input);
      if (pubkey === session.pubkey)
        throw new Error("Enter another account's public key.");
      setTarget(pubkey);
      const products = await mobileApiClient.fetchProducts(pubkey);
      if (current !== request.current) return;
      setEvents(
        products.filter(
          (event) =>
            event.kind === 30402 &&
            event.pubkey === pubkey &&
            verifyEvent(event as Parameters<typeof verifyEvent>[0])
        )
      );
    } catch (caught) {
      if (current === request.current)
        setError(
          getErrorMessage(caught, "Public content could not be loaded.")
        );
    } finally {
      if (current === request.current) setBusy(false);
    }
  }
  return (
    <ScreenScrollView adjustForKeyboard>
      <ScreenTitle
        title="Safety & blocked accounts"
        description="Report public listings or accounts, and control what you see on this device."
      />
      <SellerCard
        title="Find public content"
        description="Paste the account's public npub, nprofile, or hexadecimal key. Never enter a private key. Only verified public listing events are shown."
      >
        <SellerField
          label="Account public key"
          value={input}
          onChangeText={setInput}
          autoCapitalize="none"
          maxLength={1000}
        />
        <ActionButton
          label="Look up account"
          disabled={busy}
          loading={busy}
          onPress={() => void lookup()}
        />
        {error ? (
          <Text
            accessibilityRole="alert"
            style={{ color: sellerThemeTokens.danger }}
          >
            {error}
          </Text>
        ) : null}
      </SellerCard>
      {target ? (
        <ContentSafetyActions key={target} session={session} pubkey={target} />
      ) : null}
      {target && safety.data?.includes(target) ? (
        <SellerCard
          title="Public content hidden"
          description="This account is blocked on this device. Unblock it above to see its public listings."
        />
      ) : safety.data && target ? (
        events.map((event) => (
          <View key={event.id}>
            <SellerCard
              title={
                hasContentWarning(event)
                  ? "Sensitive content hidden"
                  : event.tags.find((tag) => tag[0] === "title")?.[1] ||
                    "Public listing"
              }
              description={
                hasContentWarning(event)
                  ? "This event carries a NIP-36 content warning. Its text and media are not displayed."
                  : "Public listing. Media and links are not loaded in this safety preview."
              }
            >
              <Text selectable>Event: {event.id}</Text>
            </SellerCard>
            <ContentSafetyActions
              session={session}
              pubkey={target}
              eventId={event.id}
              title="Listing safety"
            />
          </View>
        ))
      ) : null}
      <SellerCard title="Blocked accounts" description={SAFETY_LIMITS}>
        <ActionButton
          label="Import Nostr mute list"
          variant="secondary"
          loading={syncing}
          disabled={syncing || !safety.data}
          onPress={() =>
            Alert.alert(
              "Import Nostr account mutes?",
              "This reads your public and encrypted NIP-51 account mutes from configured relays. It adds them to this device without removing local blocks or publishing changes. Hashtag, word, and thread mutes remain on relays but are not applied here.",
              [
                { text: "Cancel", style: "cancel" },
                { text: "Import", onPress: () => void importMuteList() },
              ]
            )
          }
        />
        {syncMessage ? (
          <Text accessibilityLiveRegion="polite">{syncMessage}</Text>
        ) : null}
        {safety.isError ? (
          <Text>The saved block list could not be read.</Text>
        ) : null}
        {safety.isError ? (
          <ActionButton
            label="Retry block list"
            onPress={() => void safety.refetch()}
          />
        ) : null}
        {safety.isPending ? <Text>Loading blocked accounts…</Text> : null}
        {safety.data?.length === 0 ? (
          <Text>No accounts blocked on this device.</Text>
        ) : null}
        {safety.data?.map((pubkey) => (
          <View key={pubkey} style={{ gap: 8 }}>
            <Text selectable>{pubkey}</Text>
            <ContentSafetyActions
              session={session}
              pubkey={pubkey}
              title="Manage blocked account"
            />
          </View>
        ))}
      </SellerCard>
    </ScreenScrollView>
  );
}
