import { useListingEditorNavigation } from "@/hooks/use-listing-editor-navigation";
import { listingHasUnsavedChanges } from "@/lib/listing-editor-state";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";

import {
  createEmptySellerListingDraft,
  validateSellerListingDraft,
  type SellerListingDraftValidationErrors,
  type SellerListingDraft,
} from "@self-sown/domain";
import { createSellerListingDTag } from "@self-sown/nostr";

import { ListingEditor } from "@/components/listing-editor";
import { ScreenScrollView, ScreenTitle } from "@/components/seller-ui";
import LoadingScreen from "@/components/loading-screen";
import { pickAndUploadSellerListingImages } from "@/lib/listing-images";
import {
  clearOnboardingListingDraft,
  readOnboardingListingDraft,
  saveOnboardingListingDraft,
} from "@/lib/onboarding-listing-draft";
import { saveSellerListing } from "@/lib/seller-listing-actions";
import { useSessionStore } from "@/stores/session-store";

export default function NewListingScreen() {
  const router = useRouter();
  const { onboarding } = useLocalSearchParams<{ onboarding?: string }>();
  const isOnboarding = onboarding === "1";
  const queryClient = useQueryClient();
  const session = useSessionStore((state) => state.session);
  const [draft, setDraft] = useState<SellerListingDraft>(
    createEmptySellerListingDraft
  );
  const [errors, setErrors] = useState<SellerListingDraftValidationErrors>({});
  const [saveLoading, setSaveLoading] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [draftPersistenceError, setDraftPersistenceError] = useState("");
  const [hydratedPubkey, setHydratedPubkey] = useState<string | null>(null);
  const initialDraft = useRef(draft);
  const draftWriteSequence = useRef(0);
  const persistenceEnabled = useRef(true);

  useEffect(() => {
    if (!session) return;
    let active = true;
    persistenceEnabled.current = isOnboarding;

    if (!isOnboarding) {
      const emptyDraft = createEmptySellerListingDraft();
      initialDraft.current = emptyDraft;
      setDraft(emptyDraft);
      setDraftPersistenceError("");
      setHydratedPubkey(session.pubkey);
      return () => {
        active = false;
      };
    }

    void readOnboardingListingDraft(session.pubkey)
      .then((savedDraft) => {
        if (!active) return;
        const nextDraft = savedDraft ?? createEmptySellerListingDraft();
        draftWriteSequence.current += 1;
        initialDraft.current = nextDraft;
        setDraft(nextDraft);
        setDraftPersistenceError("");
        setHydratedPubkey(session.pubkey);
      })
      .catch(() => {
        if (!active) return;
        const emptyDraft = createEmptySellerListingDraft();
        draftWriteSequence.current += 1;
        initialDraft.current = emptyDraft;
        setDraft(emptyDraft);
        setDraftPersistenceError(
          "The saved product draft could not be restored. Save before leaving."
        );
        setHydratedPubkey(session.pubkey);
      });

    return () => {
      active = false;
    };
  }, [isOnboarding, session]);

  useEffect(() => {
    if (
      !session ||
      !isOnboarding ||
      hydratedPubkey !== session.pubkey ||
      !persistenceEnabled.current
    ) {
      return;
    }

    const writeSequence = ++draftWriteSequence.current;
    void saveOnboardingListingDraft(session.pubkey, draft)
      .then(() => {
        if (draftWriteSequence.current === writeSequence) {
          setDraftPersistenceError("");
        }
      })
      .catch(() => {
        if (draftWriteSequence.current === writeSequence) {
          setDraftPersistenceError(
            "This device could not save the product draft. Save before leaving."
          );
        }
      });
  }, [draft, hydratedPubkey, isOnboarding, session]);

  const allowNavigation = useListingEditorNavigation(
    listingHasUnsavedChanges(draft, initialDraft.current),
    saveLoading || imageLoading
  );

  if (!session) {
    return null;
  }

  if (hydratedPubkey !== session.pubkey) {
    return <LoadingScreen message="Loading product draft..." />;
  }

  const handlePickImages = async () => {
    setActionError("");
    setImageLoading(true);
    try {
      const { uploadedUrls, failedFileNames } =
        await pickAndUploadSellerListingImages(session);

      if (uploadedUrls.length > 0) {
        setDraft((currentDraft) => ({
          ...currentDraft,
          images: Array.from(
            new Set([...currentDraft.images, ...uploadedUrls])
          ),
        }));
      }

      if (failedFileNames.length > 0) {
        setActionError(
          "Some images were withheld or could not be uploaded. Safety checks require JPEG, PNG or WebP images up to 5 MB. Successfully uploaded images were kept."
        );
      }
    } catch (caughtError) {
      setActionError(
        caughtError instanceof Error
          ? caughtError.message
          : "Listing images could not be uploaded."
      );
    } finally {
      setImageLoading(false);
    }
  };

  const handleSave = async () => {
    const nextErrors = validateSellerListingDraft(draft);
    setErrors(nextErrors);
    setActionError("");
    if (Object.keys(nextErrors).length > 0) {
      setActionError("Review the highlighted fields above before saving.");
      return;
    }

    setSaveLoading(true);
    try {
      const draftToSave = draft.dTag
        ? draft
        : { ...draft, dTag: createSellerListingDTag() };
      setDraft(draftToSave);
      await saveSellerListing(session, draftToSave);
      let draftClearFailed = false;
      if (isOnboarding) {
        persistenceEnabled.current = false;
        try {
          await clearOnboardingListingDraft(session.pubkey);
          setDraftPersistenceError("");
        } catch {
          draftClearFailed = true;
        }
      }
      await Promise.allSettled([
        queryClient.invalidateQueries({
          queryKey: ["seller-listing-events", session.pubkey],
        }),
        queryClient.invalidateQueries({
          queryKey: ["seller-listings", session.pubkey],
        }),
      ]);
      const listingUrl = isOnboarding
        ? `/listings?listingMessage=Listing%20published.&onboarding=1${draftClearFailed ? "&draftWarning=1" : ""}`
        : "/listings?listingMessage=Listing%20published.";
      allowNavigation(() => router.replace(listingUrl as Href));
    } catch (caughtError) {
      setActionError(
        caughtError instanceof Error
          ? caughtError.message
          : "Listing publish failed."
      );
    } finally {
      setSaveLoading(false);
    }
  };

  return (
    <ScreenScrollView catalog adjustForKeyboard>
      <ScreenTitle
        eyebrow={isOnboarding ? undefined : "Seller listings"}
        title={isOnboarding ? "Create your first product" : "Add product"}
        description="Add photos, prices and options. Public content is safety-checked; unassessable content is withheld. Self-sown cannot remove copies from independent relays."
      />
      <ListingEditor
        draft={draft}
        errors={errors}
        submitLabel="Publish product"
        submitLoading={saveLoading}
        imageLoading={imageLoading}
        actionError={[draftPersistenceError, actionError]
          .filter(Boolean)
          .join(" ")}
        onChange={(nextDraft) => {
          setDraft(nextDraft);
          setErrors({});
        }}
        onSubmit={() => void handleSave()}
        onPickImages={() => void handlePickImages()}
      />
    </ScreenScrollView>
  );
}
