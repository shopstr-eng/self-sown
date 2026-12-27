import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import {
  buildSellerShopProfileContent,
  createEmptyStorefrontBasicsDraft,
  normalizeStorefrontSlug,
  validateStorefrontBasicsDraft,
  type StorefrontBasicsDraft,
  type StorefrontBasicsValidationErrors,
  type StorefrontSlugState,
} from "@self-sown/domain";
import {
  createSignedSellerActionAuthEventAsync as createSignedSellerActionAuthEvent,
  createSignedStorefrontSlugAuthEventAsync as createSignedStorefrontSlugAuthEvent,
  publishSellerShopProfile,
} from "@self-sown/nostr";

import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
  SellerField,
  StatusPill,
} from "@/components/seller-ui";
import LoadingScreen from "@/components/loading-screen";
import { useSellerBootstrap } from "@/hooks/use-seller-bootstrap";
import { getApiBaseUrl } from "@/lib/api-base-url";
import { mobileApiClient } from "@/lib/api-client";
import { getErrorMessage } from "@/lib/error-utils";
import {
  clearStorefrontBasicsDraft,
  readStorefrontBasicsDraft,
  saveStorefrontBasicsDraft,
} from "@/lib/storefront-basics-draft";
import { useSessionStore } from "@/stores/session-store";
import { sellerThemeTokens } from "@/theme/tokens";

export default function StorefrontScreen() {
  const router = useRouter();
  const { onboarding } = useLocalSearchParams<{ onboarding?: string }>();
  const isOnboarding = onboarding === "1";
  const queryClient = useQueryClient();
  const session = useSessionStore((state) => state.session);
  const { listingsQuery, notificationEmailQuery, profileQuery, shopProfile } =
    useSellerBootstrap(session);
  const sellerProfile = profileQuery.data ?? null;
  const sellerNotificationEmail = notificationEmailQuery.data?.email;

  const [draft, setDraft] = useState<StorefrontBasicsDraft>(
    createEmptyStorefrontBasicsDraft()
  );
  const [errors, setErrors] = useState<StorefrontBasicsValidationErrors>({});
  const [isDirty, setIsDirty] = useState(false);
  const [lastHydratedSignature, setLastHydratedSignature] = useState<
    string | null
  >(null);
  const [hydratedPubkey, setHydratedPubkey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [draftPersistenceError, setDraftPersistenceError] = useState("");
  const draftWriteSequence = useRef(0);
  const [slugState, setSlugState] = useState<StorefrontSlugState>({
    value: "",
    status: "idle",
  });

  useEffect(() => {
    if (
      profileQuery.isLoading ||
      notificationEmailQuery.isLoading ||
      !session
    ) {
      return;
    }

    const nextDraft = {
      shopName: sellerProfile?.content.name ?? "",
      about: sellerProfile?.content.about ?? "",
      notificationEmail: sellerNotificationEmail ?? session.email ?? "",
      shopSlug: sellerProfile?.content.storefront?.shopSlug ?? "",
    };
    const nextSignature = JSON.stringify(nextDraft);

    if (
      hydratedPubkey === session.pubkey &&
      (isDirty || lastHydratedSignature === nextSignature)
    ) {
      return;
    }

    let active = true;
    void (async () => {
      try {
        const persistedDraft = await readStorefrontBasicsDraft(session.pubkey);
        if (!active) return;

        const hydratedDraft = persistedDraft
          ? { ...nextDraft, ...persistedDraft }
          : nextDraft;
        draftWriteSequence.current += 1;
        setDraft(hydratedDraft);
        setSlugState({
          value: hydratedDraft.shopSlug,
          status: "idle",
        });
        setErrors({});
        setSaveError("");
        setSaveMessage("");
        setDraftPersistenceError("");
        setIsDirty(false);
        setLastHydratedSignature(nextSignature);
        setHydratedPubkey(session.pubkey);
      } catch {
        if (!active) return;
        draftWriteSequence.current += 1;
        setDraft(nextDraft);
        setSlugState({
          value: nextDraft.shopSlug,
          status: "idle",
        });
        setErrors({});
        setSaveError("");
        setDraftPersistenceError(
          "The saved stall draft could not be restored. Save your changes before leaving."
        );
        setIsDirty(false);
        setLastHydratedSignature(nextSignature);
        setHydratedPubkey(session.pubkey);
      }
    })();

    return () => {
      active = false;
    };
  }, [
    notificationEmailQuery.isLoading,
    profileQuery.isLoading,
    session,
    sellerProfile,
    sellerNotificationEmail,
    isDirty,
    lastHydratedSignature,
    hydratedPubkey,
  ]);

  if (!session) {
    return null;
  }

  const storefrontLoadError =
    profileQuery.error ?? notificationEmailQuery.error ?? null;
  const storefrontLoadErrorMessage = storefrontLoadError
    ? getErrorMessage(storefrontLoadError, "Stall basics could not be loaded.")
    : "";
  const hasHydratedCurrentSeller = hydratedPubkey === session.pubkey;
  const hasPublishedListing = Boolean(listingsQuery.data?.length);
  const showOnboardingNextAction =
    isOnboarding &&
    !isDirty &&
    !listingsQuery.isLoading &&
    (Boolean(saveMessage) ||
      (hasPublishedListing
        ? Boolean(shopProfile?.notificationEmail ?? session.email)
        : Boolean(shopProfile?.content.name.trim())));

  if (storefrontLoadErrorMessage && !hasHydratedCurrentSeller) {
    return (
      <ScreenScrollView>
        <ScreenTitle title="Stall basics could not be loaded" />
        <SellerCard>
          <Text style={styles.errorText}>{storefrontLoadErrorMessage}</Text>
          <ActionButton
            label="Retry loading stall details"
            onPress={() => {
              void Promise.allSettled([
                profileQuery.refetch(),
                notificationEmailQuery.refetch(),
              ]);
            }}
            variant="secondary"
            loading={
              profileQuery.isFetching || notificationEmailQuery.isFetching
            }
          />
        </SellerCard>
      </ScreenScrollView>
    );
  }

  if (
    (profileQuery.isLoading ||
      notificationEmailQuery.isLoading ||
      !hasHydratedCurrentSeller) &&
    !storefrontLoadErrorMessage
  ) {
    return <LoadingScreen message="Loading storefront basics..." />;
  }

  const handleFieldChange = (
    field: keyof StorefrontBasicsDraft,
    value: string
  ) => {
    const nextDraft = {
      ...draft,
      [field]: value,
    };
    setDraft(nextDraft);
    setIsDirty(true);
    setErrors((currentErrors) => ({
      ...currentErrors,
      [field]: undefined,
    }));
    setSaveError("");
    setSaveMessage("");
    setDraftPersistenceError("");
    const writeSequence = ++draftWriteSequence.current;
    void saveStorefrontBasicsDraft(session.pubkey, nextDraft)
      .then(() => {
        if (draftWriteSequence.current === writeSequence) {
          setDraftPersistenceError("");
        }
      })
      .catch(() => {
        if (draftWriteSequence.current === writeSequence) {
          setDraftPersistenceError(
            "This device could not save the draft. Save stall basics before leaving."
          );
        }
      });
    if (field === "shopSlug") {
      setSlugState((currentState) => ({
        ...currentState,
        value,
        status: currentState.status === "saved" ? "idle" : currentState.status,
        error: undefined,
      }));
    }
  };

  const handleSave = async () => {
    const normalizedDraft = {
      ...draft,
      shopSlug: normalizeStorefrontSlug(draft.shopSlug),
      notificationEmail: draft.notificationEmail.trim(),
    };
    const nextErrors = validateStorefrontBasicsDraft(normalizedDraft);

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (nextErrors.shopSlug) {
        setSlugState({
          value: normalizedDraft.shopSlug,
          status: "error",
          error: nextErrors.shopSlug,
        });
      }
      return;
    }

    setSaving(true);
    setSaveError("");
    setSaveMessage("");

    try {
      let savedSlug = normalizedDraft.shopSlug;
      const existingSlug = shopProfile?.content.storefront?.shopSlug ?? "";

      try {
        if (savedSlug) {
          setSlugState({
            value: savedSlug,
            status: "saving",
          });
          const slugResponse = await mobileApiClient.registerStorefrontSlug(
            {
              pubkey: session.pubkey,
              slug: savedSlug,
            },
            await createSignedStorefrontSlugAuthEvent(
              session,
              "POST",
              savedSlug
            )
          );
          savedSlug = slugResponse.slug;
          setSlugState({
            value: savedSlug,
            status: "saved",
          });
        } else if (existingSlug) {
          await mobileApiClient.deleteStorefrontSlug(
            {
              pubkey: session.pubkey,
            },
            await createSignedStorefrontSlugAuthEvent(session, "DELETE")
          );
          setSlugState({
            value: "",
            status: "saved",
          });
        }
      } catch (caughtError) {
        const message = getErrorMessage(
          caughtError,
          "Stall slug could not be updated."
        );
        setSaveError(`Stall slug step failed. ${message}`);
        setSlugState({
          value: savedSlug,
          status: "error",
          error: message,
        });
        return;
      }

      const nextContent = buildSellerShopProfileContent({
        existingContent: shopProfile?.content,
        draft: {
          ...normalizedDraft,
          shopSlug: savedSlug,
        },
        pubkey: session.pubkey,
      });

      try {
        await publishSellerShopProfile({
          baseUrl: getApiBaseUrl(),
          session,
          content: JSON.stringify(nextContent),
        });
      } catch (caughtError) {
        const message = getErrorMessage(
          caughtError,
          "Stall profile publish failed."
        );
        setSaveError(
          `Stall slug was updated, but the storefront profile publish failed. ${message}`
        );
        return;
      }

      if (normalizedDraft.notificationEmail) {
        try {
          await mobileApiClient.saveSellerNotificationEmail(
            {
              email: normalizedDraft.notificationEmail,
              role: "seller",
              pubkey: session.pubkey,
            },
            await createSignedSellerActionAuthEvent(
              session,
              "notification-email-write"
            )
          );
        } catch (caughtError) {
          const message = getErrorMessage(
            caughtError,
            "Notification email could not be updated."
          );
          const partiallySavedDraft = {
            ...draft,
            shopSlug: savedSlug,
          };

          try {
            await saveStorefrontBasicsDraft(
              session.pubkey,
              partiallySavedDraft
            );
            setDraftPersistenceError("");
          } catch {
            setDraftPersistenceError(
              "This device could not save the updated stall draft."
            );
          }
          setDraft(partiallySavedDraft);
          setIsDirty(false);
          setLastHydratedSignature(JSON.stringify(partiallySavedDraft));
          setSaveError(
            `Stall profile was saved, but the notification email step failed. ${message}`
          );

          await Promise.all([
            queryClient.invalidateQueries({
              queryKey: ["seller-profile", session.pubkey],
            }),
            queryClient.invalidateQueries({
              queryKey: ["seller-notification-email", session.pubkey],
            }),
          ]);
          return;
        }
      }

      const savedDraft = {
        ...normalizedDraft,
        shopSlug: savedSlug,
      };

      try {
        await clearStorefrontBasicsDraft(session.pubkey);
        setDraftPersistenceError("");
      } catch {
        setDraftPersistenceError(
          "Stall basics were saved, but this device could not clear the saved draft."
        );
      }
      setDraft(savedDraft);
      setIsDirty(false);
      setLastHydratedSignature(JSON.stringify(savedDraft));
      setSaveMessage("Stall basics saved.");

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["seller-profile", session.pubkey],
        }),
        queryClient.invalidateQueries({
          queryKey: ["seller-notification-email", session.pubkey],
        }),
      ]);
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "Failed to save storefront basics.";
      setSaveError(message);
      setSlugState((currentState) =>
        currentState.status === "saving"
          ? {
              ...currentState,
              status: "error",
              error: message,
            }
          : currentState
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenScrollView>
      <ScreenTitle title={isOnboarding ? "Set up your stall" : "Storefront"} />
      {!isOnboarding ? (
        <SellerCard title="Storefront status">
          {storefrontLoadErrorMessage ? (
            <Text style={styles.errorText}>{storefrontLoadErrorMessage}</Text>
          ) : null}
          <StatusPill
            tone={shopProfile?.content.name ? "success" : "warning"}
            label={
              shopProfile?.content.name
                ? "Stall basics saved"
                : "Needs seller details"
            }
          />
          <Text style={styles.summaryText}>
            Public slug:{" "}
            {shopProfile?.content.storefront?.shopSlug ?? "not set"}
          </Text>
        </SellerCard>
      ) : null}

      <SellerCard title={isOnboarding ? "Stall details" : "Shop details"}>
        <SellerField
          label="Stall name"
          value={draft.shopName}
          onChangeText={(value) => handleFieldChange("shopName", value)}
          placeholder="Self-sown Farm"
          editable={!saving}
          error={errors.shopName}
        />
        <SellerField
          label="About"
          value={draft.about}
          onChangeText={(value) => handleFieldChange("about", value)}
          placeholder="Tell buyers what makes your storefront special."
          multiline
          editable={!saving}
          error={errors.about}
        />
        <SellerField
          label="Notification email"
          value={draft.notificationEmail}
          onChangeText={(value) =>
            handleFieldChange("notificationEmail", value)
          }
          placeholder="seller@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          editable={!saving}
          error={errors.notificationEmail}
        />
        <SellerField
          label="Stall slug"
          value={draft.shopSlug}
          onChangeText={(value) => handleFieldChange("shopSlug", value)}
          placeholder="self-sown-farm"
          autoCapitalize="none"
          editable={!saving}
          error={errors.shopSlug || slugState.error}
        />
        <Text style={styles.helperText}>
          Slugs are normalized to lowercase and used for the seller storefront
          URL.
        </Text>
        {draftPersistenceError ? (
          <Text style={styles.errorText}>{draftPersistenceError}</Text>
        ) : null}
        {saveError ? <Text style={styles.errorText}>{saveError}</Text> : null}
        {saveMessage ? (
          <Text style={styles.successText}>{saveMessage}</Text>
        ) : null}
        {showOnboardingNextAction ? (
          <ActionButton
            label={
              hasPublishedListing ? "Continue setup" : "Add your first product"
            }
            onPress={() =>
              hasPublishedListing
                ? router.replace("/" as import("expo-router").Href)
                : router.push(
                    "/listings/new?onboarding=1" as import("expo-router").Href
                  )
            }
          />
        ) : (
          <ActionButton
            label="Save stall basics"
            onPress={() => void handleSave()}
            loading={saving}
            disabled={
              profileQuery.isFetching || notificationEmailQuery.isFetching
            }
          />
        )}
      </SellerCard>

      {!isOnboarding ? (
        <>
          <SellerCard title="Stall design">
            <ActionButton
              label="Design & customization"
              onPress={() => router.push("/storefront/design")}
              variant="secondary"
            />
          </SellerCard>

          <SellerCard title="Discount codes">
            <ActionButton
              label="Manage discount codes"
              onPress={() => router.push("/storefront/discounts")}
              variant="secondary"
            />
          </SellerCard>

          <SellerCard title="Marketing">
            <ActionButton
              label="Email flows"
              onPress={() => router.push("/storefront/email-flows")}
              variant="secondary"
            />
            <ActionButton
              label="Events & bookings"
              onPress={() =>
                router.push(
                  "/storefront/calendar" as import("expo-router").Href
                )
              }
              variant="secondary"
            />
            <ActionButton
              label="Blog posts"
              onPress={() => router.push("/storefront/blog")}
              variant="secondary"
            />
            <ActionButton
              label="Communities"
              onPress={() => router.push("/storefront/community")}
              variant="secondary"
            />
            <ActionButton
              label="AI assistant"
              onPress={() => router.push("/assistant")}
              variant="secondary"
            />
          </SellerCard>
        </>
      ) : null}
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  summaryText: {
    color: sellerThemeTokens.text,
    fontSize: 15,
    lineHeight: 22,
  },
  helperText: {
    color: sellerThemeTokens.mutedText,
    fontSize: 14,
    lineHeight: 21,
  },
  errorText: {
    color: sellerThemeTokens.danger,
    fontSize: 14,
    lineHeight: 20,
  },
  successText: {
    color: sellerThemeTokens.success,
    fontSize: 14,
    lineHeight: 20,
  },
});
