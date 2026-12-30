import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Share, StyleSheet, Text, View } from "react-native";
import type {
  DeletionCategory,
  DeletionReceipt,
  DeletionScope,
} from "@self-sown/domain";
import { DELETION_CATEGORIES, DELETION_NOTICE } from "@self-sown/domain";
import { DEFAULT_SELLER_RELAYS } from "@self-sown/domain";
import { createDeletionClient, signSellerEvent } from "@self-sown/nostr";

import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
  StatusPill,
} from "@/components/seller-ui";
import { getApiBaseUrl } from "@/lib/api-base-url";
import { getErrorMessage } from "@/lib/error-utils";
import { sellerThemeTokens } from "@/theme/tokens";
import { useSessionStore } from "@/stores/session-store";
import { clearScopedDeletionCaches } from "@/lib/deletion-cleanup";

const categories = Object.keys(DELETION_CATEGORIES) as DeletionCategory[];
const requestKey = (pubkey: string) => `self-sown:deletion-request:${pubkey}`;

export default function PrivacySettingsScreen() {
  const session = useSessionStore((state) => state.session);
  const clearSession = useSessionStore((state) => state.clearSession);
  const saveSession = useSessionStore((state) => state.saveSession);
  const [mode, setMode] = useState<"account" | "data">("data");
  const [selected, setSelected] = useState<DeletionCategory[]>([]);
  const [receipt, setReceipt] = useState<DeletionReceipt | null>(null);
  const [receiptOwner, setReceiptOwner] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [savedRequestAvailable, setSavedRequestAvailable] = useState(false);
  const mountedRef = useRef(false);
  const identityRef = useRef(session?.pubkey);
  const epochRef = useRef(0);
  const busyRef = useRef(false);
  const loadedStatusForRef = useRef("");
  identityRef.current = session?.pubkey;
  const client = useMemo(
    () =>
      session
        ? createDeletionClient({
            expectedPubkey: session.pubkey,
            baseUrl: getApiBaseUrl(),
            sign: (template) => {
              if (identityRef.current !== session.pubkey)
                throw new Error(
                  "The signed-in identity changed. Start the request again."
                );
              return signSellerEvent(session, template);
            },
            relays: [...new Set([...session.relays, ...session.writeRelays])],
          })
        : null,
    [session]
  );
  const clientRef = useRef(client);
  clientRef.current = client;
  const clientReady = Boolean(client);
  const pubkey = session?.pubkey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      epochRef.current++;
    };
  }, []);

  useEffect(() => {
    epochRef.current++;
    loadedStatusForRef.current = "";
    setMode("data");
    setSelected([]);
    setReceipt(null);
    setReceiptOwner("");
    setAcknowledged(false);
    setError("");
    setFeedback("");
    setSavedRequestAvailable(!!session);
    setBusy(false);
    busyRef.current = false;
  }, [session?.pubkey]);

  useEffect(() => {
    const statusClient = clientRef.current;
    if (!statusClient || !pubkey || loadedStatusForRef.current === pubkey)
      return;
    let active = true;
    const owner = pubkey;
    const epoch = epochRef.current;
    loadedStatusForRef.current = owner;
    setBusy(true);
    busyRef.current = true;
    AsyncStorage.getItem(requestKey(owner))
      .then((id) => {
        if (id && active && identityRef.current === owner)
          setSavedRequestAvailable(true);
        if (id) {
          return statusClient.status(id).then((result) => {
            if (
              active &&
              mountedRef.current &&
              identityRef.current === owner &&
              epochRef.current === epoch
            ) {
              setReceipt(result);
              setReceiptOwner(owner);
            }
          });
        }
        return undefined;
      })
      .catch(() => {
        if (
          active &&
          mountedRef.current &&
          identityRef.current === owner &&
          epochRef.current === epoch
        )
          setError(
            "The saved request status is not available right now. Retry later."
          );
      })
      .finally(() => {
        if (
          active &&
          mountedRef.current &&
          identityRef.current === owner &&
          epochRef.current === epoch
        ) {
          setBusy(false);
          busyRef.current = false;
        }
      });
    return () => {
      active = false;
    };
  }, [clientReady, pubkey]);

  const run = async (action: () => Promise<DeletionReceipt>) => {
    if (busyRef.current || !session) return;
    const owner = session.pubkey;
    const epoch = epochRef.current;
    if (!mountedRef.current || identityRef.current !== owner) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await action();
      if (
        !mountedRef.current ||
        identityRef.current !== owner ||
        epochRef.current !== epoch
      )
        return;
      setReceipt(result);
      setReceiptOwner(owner);
      setSavedRequestAvailable(true);
      await AsyncStorage.setItem(requestKey(owner), result.id);
    } catch (reason) {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      )
        setError(
          getErrorMessage(reason, "The request could not be completed.")
        );
    } finally {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      ) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  };
  const checkSavedStatus = async () => {
    if (!session || !client) return;
    const owner = session.pubkey;
    const epoch = epochRef.current;
    try {
      const id = await AsyncStorage.getItem(requestKey(owner));
      if (identityRef.current !== owner || epochRef.current !== epoch) return;
      if (id) await run(() => client.status(id));
      else if (mountedRef.current && identityRef.current === owner)
        setError(
          "No saved request ID is available on this device. Start a new request to create one."
        );
    } catch (reason) {
      if (identityRef.current === owner && epochRef.current === epoch)
        setError(
          getErrorMessage(reason, "Could not read the saved request ID.")
        );
    }
  };
  const shareReceipt = async () => {
    if (!receipt || receiptOwner !== session?.pubkey || busyRef.current) return;
    const owner = session?.pubkey;
    try {
      const result = await Share.share({
        title: "Self-sown deletion receipt",
        message: JSON.stringify(receipt, null, 2),
      });
      if (!mountedRef.current || identityRef.current !== owner) return;
      setFeedback(
        result.action === Share.sharedAction
          ? "Share sheet completed. Confirm that the selected destination retained your receipt."
          : "Sharing was cancelled. The receipt remains available here."
      );
    } catch (reason) {
      if (mountedRef.current && identityRef.current === owner)
        setError(
          getErrorMessage(
            reason,
            "Could not open the share sheet. The receipt remains available here."
          )
        );
    }
  };
  const clearPreferences = async () => {
    if (
      !session ||
      !receipt ||
      receiptOwner !== session.pubkey ||
      busyRef.current
    )
      return;
    const owner = session.pubkey;
    const epoch = epochRef.current;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const selectedCategories =
        receipt.mode === "account" ? categories : receipt.categories;
      await clearScopedDeletionCaches(owner, selectedCategories);
      if (selectedCategories.includes("preferences")) {
        if (identityRef.current !== owner || epochRef.current !== epoch) return;
        await saveSession({
          ...session,
          relays: [...DEFAULT_SELLER_RELAYS],
          writeRelays: [...DEFAULT_SELLER_RELAYS],
        });
      }
      if (
        !mountedRef.current ||
        identityRef.current !== owner ||
        epochRef.current !== epoch
      )
        return;
      setFeedback(
        "Selected non-fund local settings were cleared for this identity. Authentication and pending payment/recovery data remain."
      );
    } catch (reason) {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      ) {
        setError(
          getErrorMessage(
            reason,
            "Some local settings could not be cleared. Review the remaining preferences before trying again."
          )
        );
      }
    } finally {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      ) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  };
  const clearNativeSession = async () => {
    const owner = session?.pubkey;
    const epoch = epochRef.current;
    if (!owner) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (identityRef.current !== owner || epochRef.current !== epoch) return;
      if (receipt && receiptOwner === owner && receipt.mode === "account") {
        await clearScopedDeletionCaches(owner, receipt.categories);
        if (identityRef.current !== owner || epochRef.current !== epoch) return;
      }
      await clearSession();
      if (
        !mountedRef.current ||
        identityRef.current !== owner ||
        epochRef.current !== epoch
      )
        return;
      Alert.alert(
        "Signed out",
        "This device session and its local POS cart were cleared. Wallet proofs and pending payment or recovery material were not deleted."
      );
    } catch (reason) {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      )
        setError(
          getErrorMessage(reason, "Could not clear this device session.")
        );
    } finally {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      ) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  };
  const confirmSignOut = () =>
    Alert.alert(
      "Clear this device session?",
      "Save or share your receipt first. Signing out also clears the local point-of-sale cart. Wallet proofs and pending payment or recovery material are not deleted.",
      [
        { text: "Keep session", style: "cancel" },
        {
          text: "Sign out",
          style: "destructive",
          onPress: () => {
            void clearNativeSession();
          },
        },
      ]
    );
  const confirmClearPreferences = () =>
    Alert.alert(
      "Clear selected local data?",
      "Share or save the receipt first. This clears only the selected identity’s matching cached content, saved addresses and preferences. Clearing preferences also removes its saved Nostr Wallet Connect credential and resets relay lists to the app defaults. Wallet proofs and pending payment or recovery material remain.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear selected local data",
          style: "destructive",
          onPress: () => {
            void clearPreferences();
          },
        },
      ]
    );
  const scope: DeletionScope = {
    mode,
    categories: mode === "account" ? categories : selected,
  };
  const resetReview = () => {
    setReceipt(null);
    setAcknowledged(false);
    setError("");
    setFeedback("");
  };
  const changeMode = (next: "data" | "account") => {
    if (busyRef.current) return;
    setMode(next);
    resetReview();
  };
  const changeCategories = (next: DeletionCategory[]) => {
    if (busyRef.current) return;
    setSelected(next);
    resetReview();
  };
  const startNewRequest = () => {
    if (!busyRef.current) resetReview();
  };

  return (
    <ScreenScrollView>
      <ScreenTitle
        eyebrow="Privacy & account"
        title="Delete account or data"
        description="Choose what you want removed from Self-sown. Your Nostr identity and external funds remain yours; independent relays and services may retain their own copies."
      />
      {!session ? (
        <SellerCard
          title="Sign in to continue"
          description="Deletion requests must be signed by the Nostr identity that owns the account. Do not paste a private key into a form. Use the app’s existing sign-in and recovery options."
        >
          <Text style={styles.copy}>
            Sign in with your Nostr key or recover access from the account
            recovery flow before starting this request.
          </Text>
        </SellerCard>
      ) : (
        <>
          <SellerCard
            title="Choose a request"
            description="Account deletion removes eligible hosted account data. Selective deletion keeps your account active."
          >
            <View style={styles.choiceRow}>
              <ActionButton
                label={
                  mode === "data"
                    ? "Selected data — chosen"
                    : "Select data only"
                }
                variant="secondary"
                disabled={busy}
                onPress={() => changeMode("data")}
              />
              <ActionButton
                label={
                  mode === "account" ? "Account — chosen" : "Delete account"
                }
                variant="secondary"
                disabled={busy}
                onPress={() => changeMode("account")}
              />
            </View>
          </SellerCard>
          {mode === "data" && (
            <SellerCard
              title="Data categories"
              description="Select one or more categories."
            >
              <ActionButton
                label="Select all supported data"
                variant="secondary"
                disabled={busy}
                onPress={() => changeCategories(categories)}
              />
              {categories.map((category) => (
                <ActionButton
                  key={category}
                  label={`${selected.includes(category) ? "Selected: " : "Select: "}${DELETION_CATEGORIES[category]}`}
                  variant="secondary"
                  disabled={busy}
                  onPress={() =>
                    changeCategories(
                      selected.includes(category)
                        ? selected.filter((item) => item !== category)
                        : [...selected, category]
                    )
                  }
                />
              ))}
            </SellerCard>
          )}
          <SellerCard
            title="Read before continuing"
            description="These limits apply to both account and selective-data requests."
          >
            {DELETION_NOTICE.map((notice) => (
              <Text key={notice} style={styles.notice}>
                {notice}
              </Text>
            ))}
          </SellerCard>
          {error ? (
            <SellerCard title="Request issue">
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            </SellerCard>
          ) : null}
          {feedback ? (
            <SellerCard title="Update">
              <Text accessibilityRole="alert" style={styles.copy}>
                {feedback}
              </Text>
            </SellerCard>
          ) : null}
          {receipt && receiptOwner === session.pubkey ? (
            <SellerCard
              title="Request review"
              description={`Request ${receipt.id}`}
            >
              <StatusPill
                tone={
                  receipt.status === "completed"
                    ? "success"
                    : receipt.status === "partial"
                      ? "warning"
                      : "neutral"
                }
                label={receipt.status.replace("_", " ")}
              />
              {receipt.status === "local_removed" ? (
                <Text style={styles.copy}>
                  Self-sown hosted records were removed. Relay requests are
                  still pending.
                </Text>
              ) : null}
              {receipt.status === "partial" ? (
                <Text style={styles.copy}>
                  Self-sown hosted records were removed. Some relay requests
                  failed or remain pending.
                </Text>
              ) : null}
              {receipt.status === "completed" &&
              receipt.templates.length === 0 ? (
                <Text style={styles.copy}>
                  Self-sown hosted records were removed. There were no eligible
                  events authored by this identity to request from relays.
                </Text>
              ) : null}
              {receipt.status === "completed" &&
              receipt.templates.length > 0 ? (
                <Text style={styles.copy}>
                  Self-sown hosted records were removed and the listed relays
                  acknowledged requests. This does not prove all copies were
                  erased.
                </Text>
              ) : null}
              <Text style={styles.copy}>
                Mode: {receipt.mode}. Cached events in scope:{" "}
                {receipt.eventCount}. Own-authored Nostr deletion events in this
                request: {receipt.templates.length}.
              </Text>
              <Text style={styles.copy}>
                Prepared counts are a preview, not a promise that other-key
                copies will be deleted. Server-side wallet backups and records
                required for financial, fulfillment, dispute, or legal
                obligations may be retained. Counts:{" "}
                {JSON.stringify(receipt.counts)}
              </Text>
              {receipt.categories.map((category) => (
                <Text key={category} style={styles.copy}>
                  {DELETION_CATEGORIES[category]}
                </Text>
              ))}
              {receipt.retained.map((item) => (
                <Text key={item} style={styles.notice}>
                  May be retained: {item}
                </Text>
              ))}
              {receipt.blockers.map((item) => (
                <Text key={item} style={styles.error}>
                  Action needed: {item}
                </Text>
              ))}
              {receipt.relayResults.map((item) => (
                <Text key={item.relay} style={styles.copy}>
                  {item.relay}: {item.accepted} accepted, {item.failed} failed,{" "}
                  {item.pending ?? 0} pending
                </Text>
              ))}
              {receipt.relayResults.length > 0 ? (
                <Text style={styles.notice}>
                  Relay acceptance does not prove every copy was erased.
                </Text>
              ) : null}
              {receipt.status === "prepared" ? (
                <>
                  <ActionButton
                    label={
                      acknowledged
                        ? "Backup acknowledgement recorded"
                        : "I backed up my key and secured wallet funds"
                    }
                    variant="secondary"
                    disabled={busy}
                    onPress={() => setAcknowledged(!acknowledged)}
                  />
                  <ActionButton
                    label="Confirm and delete selected data"
                    disabled={
                      busy || !acknowledged || !!receipt.blockers.length
                    }
                    loading={busy}
                    onPress={() => void run(() => client!.execute(receipt))}
                  />
                </>
              ) : (
                <ActionButton
                  label="Retry relay requests"
                  disabled={busy}
                  loading={busy}
                  onPress={() =>
                    void run(() => client!.retryRelays(receipt.id))
                  }
                />
              )}
              <ActionButton
                label="Share or save receipt and signed events"
                disabled={busy}
                onPress={() => void shareReceipt()}
                variant="secondary"
              />
              {receipt.mode === "account" && receipt.status !== "prepared" ? (
                <ActionButton
                  label="Sign out of this device"
                  disabled={busy}
                  onPress={confirmSignOut}
                  variant="secondary"
                />
              ) : null}
              {receipt.status !== "prepared" &&
              receipt.categories.length > 0 ? (
                <ActionButton
                  label="Clear selected non-fund local data and preferences"
                  disabled={busy}
                  loading={busy}
                  onPress={confirmClearPreferences}
                  variant="secondary"
                />
              ) : null}
              <ActionButton
                label="Start a new request"
                disabled={busy}
                onPress={startNewRequest}
                variant="secondary"
              />
            </SellerCard>
          ) : (
            <>
              <ActionButton
                label="Review deletion request"
                disabled={busy || (mode === "data" && selected.length === 0)}
                loading={busy}
                onPress={() => void run(() => client!.prepare(scope))}
              />
              {savedRequestAvailable ? (
                <ActionButton
                  label="Check saved request status"
                  disabled={busy}
                  loading={busy}
                  onPress={() => void checkSavedStatus()}
                  variant="secondary"
                />
              ) : null}
            </>
          )}
        </>
      )}
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  choiceRow: { gap: 10 },
  copy: {
    color: sellerThemeTokens.text,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 8,
  },
  notice: {
    color: sellerThemeTokens.mutedText,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 8,
  },
  error: { color: sellerThemeTokens.danger, fontSize: 14, lineHeight: 21 },
});
