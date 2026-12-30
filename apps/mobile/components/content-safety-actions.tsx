import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import type { SellerSession } from "@self-sown/domain";
import { ActionButton, SellerCard } from "./seller-ui";
import { useContentSafety } from "../hooks/use-content-safety";
import {
  REPORT_REASONS,
  SAFETY_LIMITS,
  type ReportReason,
} from "../lib/content-safety";
import {
  reportPublicContent,
  safetyQueryKey,
  setAccountBlocked,
  syncAccountBlock,
} from "../lib/content-safety-runtime";
import { getErrorMessage } from "../lib/error-utils";
import { sellerThemeTokens } from "../theme/tokens";

export function ContentSafetyActions({
  session,
  pubkey,
  eventId,
  title = "Account safety",
}: {
  session: SellerSession;
  pubkey: string;
  // Only public events may be passed. Private conversations report the account.
  eventId?: string;
  title?: string;
}) {
  const queryClient = useQueryClient();
  const safety = useContentSafety(session.pubkey);
  const [choosingReason, setChoosingReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  if (pubkey === session.pubkey) return null;
  const blocked = safety.data?.includes(pubkey) ?? false;

  async function run(operation: () => Promise<void | string>, success: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await operation();
      setMessage(typeof result === "string" ? result : success);
      setChoosingReason(false);
    } catch (caught) {
      setError(
        getErrorMessage(caught, "The safety action could not be completed.")
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveBlock(nextBlocked: boolean, sync: boolean) {
    await queryClient.cancelQueries({
      queryKey: safetyQueryKey(session.pubkey),
    });
    const accounts = sync
      ? await syncAccountBlock(session, pubkey, nextBlocked)
      : await setAccountBlocked(session.pubkey, pubkey, nextBlocked);
    queryClient.setQueryData(safetyQueryKey(session.pubkey), accounts);
  }
  function confirmReport(reason: ReportReason) {
    Alert.alert(
      "Publish public Nostr report?",
      "Your public key, the reported account, the selected reason, and any public event ID will be visible on Nostr relays. No private messages, order IDs, emails, or addresses are included. Reports do not guarantee removal or a response.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Publish report",
          onPress: () =>
            void run(async () => {
              const result = await reportPublicContent(
                session,
                { pubkey, ...(eventId ? { eventId } : {}) },
                reason
              );
              if (!result.cached)
                return "Report accepted by a relay, but Self-sown could not save its copy. You may retry to deliver it to Self-sown. Removal is not guaranteed.";
              return undefined;
            }, "Report accepted by at least one relay. This is not confirmation of removal."),
        },
      ]
    );
  }
  return (
    <SellerCard title={title} description={SAFETY_LIMITS}>
      <View style={{ gap: 12 }}>
        {safety.isError ? (
          <Text style={{ color: sellerThemeTokens.danger }}>
            The saved block list could not be loaded. Retry before changing it.
          </Text>
        ) : null}
        {safety.isError ? (
          <ActionButton
            label="Retry block list"
            variant="secondary"
            onPress={() => void safety.refetch()}
          />
        ) : null}
        <ActionButton
          label={blocked ? "Unblock on this device" : "Block on this device"}
          variant="secondary"
          disabled={busy || !safety.data}
          onPress={() =>
            Alert.alert(
              blocked ? "Unblock account?" : "Block account?",
              SAFETY_LIMITS,
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: blocked ? "Unblock" : "Block",
                  style: blocked ? "default" : "destructive",
                  onPress: () =>
                    void run(
                      () => saveBlock(!blocked, false),
                      blocked
                        ? "Unblocked on this device. Relay mute lists were not changed."
                        : "Blocked on this device. Other devices are not changed until you sync."
                    ),
                },
              ]
            )
          }
        />
        <ActionButton
          label={
            blocked
              ? "Sync block to Nostr relays"
              : "Sync unblock to Nostr relays"
          }
          variant="secondary"
          disabled={busy || !safety.data}
          onPress={() =>
            Alert.alert(
              "Sync Nostr mute list?",
              "This updates your NIP-51 mute list and imports other muted accounts into this device's block list. New blocks are encrypted to you; existing unrelated entries are preserved. Other clients decide whether to honor the list. Unblocking also removes this account from public entries if present.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Sync",
                  onPress: () =>
                    void run(
                      () => saveBlock(blocked, true),
                      "Mute list accepted by at least one relay. Other clients may not honor it."
                    ),
                },
              ]
            )
          }
        />
        <ActionButton
          label={eventId ? "Report public content" : "Report account"}
          variant="secondary"
          disabled={busy}
          onPress={() => setChoosingReason(!choosingReason)}
        />
        {choosingReason
          ? REPORT_REASONS.map(([reason, label]) => (
              <ActionButton
                key={reason}
                label={label}
                variant="secondary"
                disabled={busy}
                onPress={() => confirmReport(reason)}
              />
            ))
          : null}
        {busy ? (
          <Text accessibilityLiveRegion="polite">Saving safety action…</Text>
        ) : null}
        {message ? (
          <Text accessibilityLiveRegion="polite">{message}</Text>
        ) : null}
        {error ? (
          <Text
            accessibilityRole="alert"
            style={{ color: sellerThemeTokens.danger }}
          >
            {error}
          </Text>
        ) : null}
      </View>
    </SellerCard>
  );
}
