import { useEffect, useRef, useState, useContext } from "react";
import { useRouter } from "next/router";
import { useForm, Controller } from "react-hook-form";
import { Button, Input, Image, Checkbox, Tooltip } from "@heroui/react";
import { InformationCircleIcon, CheckIcon } from "@heroicons/react/24/outline";
import { ProfileMapContext } from "@/utils/context/context";
import { FiatOptionsType } from "@/utils/types/types";
import {
  BLUEBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import {
  SignerContext,
  NostrContext,
} from "@/components/utility-components/nostr-context-provider";
import {
  createNostrProfileEvent,
  getLocalUserProfileKey,
  getLegacyLocalUserProfileKey,
  parseLocalProfileFallback,
  isProfileContentPopulated,
} from "@/utils/nostr/nostr-helper-functions";
import { FileUploaderButton } from "@/components/utility-components/file-uploader";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import { derivePaymentPreference } from "@/utils/lightning/direct-lnurl";
import {
  migrateLegacyDonationKey,
  resolveDonationValue,
  stripLegacyDonationKeys,
} from "@self-sown/domain";

interface MarketProfileFormProps {
  isOnboarding?: boolean;
}

// Saved kind:0 profiles often omit optional keys. `reset()` replaces the whole
// form state, so missing fields must be filled here — otherwise the donation
// input calls `.toString()` on undefined after the loading remount.
const MARKET_PROFILE_DEFAULT_VALUES = {
  banner: "",
  picture: "",
  display_name: "",
  name: "",
  nip05: "",
  about: "",
  website: "",
  lud16: "",
  fiat_options: {} as FiatOptionsType,
  ss_donation: 0,
};

const asFormString = (value: unknown) =>
  typeof value === "string" ? value : "";

const hydrateMarketProfileFormValues = (
  content: Record<string, unknown> | null | undefined
) => {
  const migrated = migrateLegacyDonationKey(content) ?? {};
  const fiatOptions = migrated.fiat_options;
  const donation = resolveDonationValue(migrated);
  const parsedDonation = Number(donation);
  return {
    ...MARKET_PROFILE_DEFAULT_VALUES,
    ...migrated,
    banner: asFormString(migrated.banner),
    picture: asFormString(migrated.picture),
    display_name: asFormString(migrated.display_name),
    name: asFormString(migrated.name),
    nip05: asFormString(migrated.nip05),
    about: asFormString(migrated.about),
    website: asFormString(migrated.website),
    lud16: asFormString(migrated.lud16),
    fiat_options:
      fiatOptions &&
      typeof fiatOptions === "object" &&
      !Array.isArray(fiatOptions)
        ? (fiatOptions as FiatOptionsType)
        : {},
    // Checkout, Stripe fee lookup, and the mobile seller form all treat a
    // missing donation as 0%.
    ss_donation:
      Number.isFinite(parsedDonation) && parsedDonation >= 0
        ? parsedDonation
        : 0,
  };
};

const MarketProfileForm = ({ isOnboarding }: MarketProfileFormProps) => {
  const router = useRouter();
  const { nostr } = useContext(NostrContext);
  const [isUploadingProfile, setIsUploadingProfile] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isFetchingProfile, setIsFetchingProfile] = useState(false);

  const { signer, pubkey: userPubkey } = useContext(SignerContext);

  const profileContext = useContext(ProfileMapContext);
  const { handleSubmit, control, reset, watch, setValue } = useForm({
    defaultValues: MARKET_PROFILE_DEFAULT_VALUES,
  });

  const watchPicture = watch("picture");
  const defaultImage = "/no-avatar.png";

  // Whether the seller's storefront accepts Bitcoin — drives the derived
  // (read-only) payment preference. Defaults to true like checkout does.
  const [acceptBitcoin, setAcceptBitcoin] = useState(true);
  useEffect(() => {
    if (!userPubkey) return;
    fetch(`/api/storefront/lookup?pubkey=${encodeURIComponent(userPubkey)}`)
      .then((r) => r.json())
      .then((data) => {
        setAcceptBitcoin(data?.shopConfig?.storefront?.acceptBitcoin !== false);
      })
      .catch(() => {});
  }, [userPubkey]);

  const contextLoadedRef = useRef(false);
  useEffect(() => {
    if (!userPubkey) return;
    if (contextLoadedRef.current) return;
    setIsFetchingProfile(true);
    fetch(`/api/db/fetch-profile?pubkey=${encodeURIComponent(userPubkey)}`)
      .then((r) => r.json())
      .then((data) => {
        if (contextLoadedRef.current) return;
        if (data?.profile?.content)
          reset(hydrateMarketProfileFormValues(data.profile.content));
      })
      .catch(() => {})
      .finally(() => {
        if (!contextLoadedRef.current) setIsFetchingProfile(false);
      });
  }, [userPubkey, reset]);

  useEffect(() => {
    if (!userPubkey) return;
    const profile = profileContext.profileData.get(userPubkey);
    if (!profile) return;
    contextLoadedRef.current = true;
    setIsFetchingProfile(true);

    const localFallback = parseLocalProfileFallback(
      localStorage.getItem(getLocalUserProfileKey(userPubkey)) ??
        localStorage.getItem(getLegacyLocalUserProfileKey(userPubkey))
    );
    const profileCreatedAt = profile.created_at || 0;
    const shouldUseLocalFallback =
      !!localFallback &&
      localFallback.updatedAt > profileCreatedAt &&
      isProfileContentPopulated(localFallback.content);

    reset(
      hydrateMarketProfileFormValues(
        shouldUseLocalFallback ? localFallback.content : profile.content
      )
    );

    try {
      localStorage.setItem(
        getLocalUserProfileKey(userPubkey),
        JSON.stringify({
          content: shouldUseLocalFallback
            ? localFallback!.content
            : profile.content,
          updatedAt: shouldUseLocalFallback
            ? localFallback!.updatedAt
            : profileCreatedAt,
        })
      );
    } catch (error) {
      console.error("Failed to persist profile fallback locally:", error);
    }

    setIsFetchingProfile(false);
  }, [profileContext, userPubkey, reset]);

  const onSubmit = async (data: { [x: string]: string }) => {
    if (!userPubkey) {
      console.error("Cannot save profile: pubkey is undefined");
      return;
    }

    setIsUploadingProfile(true);
    try {
      const profileMap = profileContext.profileData;
      const existingProfile = profileMap.has(userPubkey)
        ? profileMap.get(userPubkey)?.content
        : {};

      const updatedData: Record<string, unknown> = {
        ...existingProfile,
        ...data,
      };
      // Drop any legacy donation field; ss_donation is the canonical key.
      stripLegacyDonationKeys(updatedData);
      // The payment preference is derived, never chosen manually.
      updatedData.payment_preference = derivePaymentPreference(
        typeof data.lud16 === "string" ? data.lud16 : "",
        acceptBitcoin
      );

      try {
        localStorage.setItem(
          getLocalUserProfileKey(userPubkey),
          JSON.stringify({
            content: updatedData,
            updatedAt: Math.floor(Date.now() / 1000),
          })
        );
      } catch (error) {
        console.error("Failed to save local profile fallback:", error);
      }

      if (!nostr || !signer) {
        console.error("Cannot save profile: nostr or signer is unavailable");
        return;
      }

      await createNostrProfileEvent(nostr, signer, JSON.stringify(updatedData));
      profileContext.updateProfileData({
        pubkey: userPubkey,
        content: updatedData,
        created_at: Math.floor(Date.now() / 1000),
      });

      if (isOnboarding) {
        // Continue the wizard at shop-profile (step 5), preserving plan /
        // migrate params the way the page-level Next handler does. There is
        // no /onboarding/wallet route — pointing there strands new sellers
        // on a 404 mid-onboarding.
        const params = new URLSearchParams();
        if (typeof router.query?.plan === "string" && router.query.plan)
          params.set("plan", router.query.plan);
        if (typeof router.query?.migrate === "string" && router.query.migrate)
          params.set("migrate", router.query.migrate);
        const qs = params.toString();
        router.push(`/onboarding/shop-profile${qs ? `?${qs}` : ""}`);
      }
    } catch (error) {
      console.error("Failed to save user profile:", error);
    } finally {
      setIsUploadingProfile(false);
      setIsSaved(true);
    }
  };

  // Once saved, keep the green "Saved" confirmation visible until the seller
  // edits another field. `type === "change"` filters out form-state updates
  // from `reset()` / async hydration so loading the latest profile doesn't
  // wipe the confirmation.
  useEffect(() => {
    const subscription = watch((_value, { type }) => {
      if (type === "change") setIsSaved(false);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  if (isFetchingProfile) {
    return <SelfSownSpinner />;
  }

  return (
    <>
      {/* Profile Picture Section */}
      <div className="mb-8 flex justify-center">
        <div className="relative">
          <div className="relative h-24 w-24">
            {watchPicture ? (
              <Image
                src={watchPicture}
                alt="User Profile Picture"
                className="h-full w-full rounded-full object-cover"
                classNames={{
                  wrapper: "!max-w-full w-full h-full",
                }}
              />
            ) : (
              <Image
                src={defaultImage}
                alt="User Profile Picture"
                className="h-full w-full rounded-full object-cover"
                classNames={{
                  wrapper: "!max-w-full w-full h-full",
                }}
              />
            )}
          </div>
          <FileUploaderButton
            isIconOnly={true}
            ariaLabel="Upload profile picture"
            className={`absolute right-0 bottom-0 z-20 !h-10 !w-10 !min-w-10 ${WHITEBUTTONCLASSNAMES}`}
            imgCallbackOnUpload={(imgUrl) => setValue("picture", imgUrl)}
          />
        </div>
      </div>

      {/* Form */}
      <form
        onSubmit={(e) => void handleSubmit(onSubmit as any)(e)}
        className="space-y-6"
      >
        {/* Display Name */}
        <div className="space-y-2">
          <label className="block text-base font-bold text-black">
            Display name
          </label>
          <Controller
            name="display_name"
            control={control}
            render={({
              field: { onChange, onBlur, value },
              fieldState: { error },
            }) => {
              const isErrored = error !== undefined;
              const errorMessage: string = error?.message ? error.message : "";
              return (
                <Input
                  classNames={{
                    inputWrapper:
                      "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white h-12 transition-none",
                    input:
                      "text-base !text-black font-medium placeholder:text-gray-400",
                  }}
                  fullWidth={true}
                  isInvalid={isErrored}
                  errorMessage={errorMessage}
                  placeholder="Add your display name..."
                  onChange={onChange}
                  onBlur={onBlur}
                  value={value}
                />
              );
            }}
          />
        </div>

        {/* Username */}
        <div className="space-y-2">
          <label className="block text-base font-bold text-black">
            Username
          </label>
          <Controller
            name="name"
            control={control}
            render={({
              field: { onChange, onBlur, value },
              fieldState: { error },
            }) => {
              const isErrored = error !== undefined;
              const errorMessage: string = error?.message ? error.message : "";
              return (
                <Input
                  classNames={{
                    inputWrapper:
                      "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white h-12 transition-none",
                    input:
                      "text-base !text-black font-medium placeholder:text-gray-400",
                  }}
                  fullWidth={true}
                  isInvalid={isErrored}
                  errorMessage={errorMessage}
                  placeholder="Add your username..."
                  onChange={onChange}
                  onBlur={onBlur}
                  value={value}
                />
              );
            }}
          />
        </div>

        {/* Nostr Address */}
        {!isOnboarding && (
          <div className="space-y-2">
            <label className="block text-base font-bold text-black">
              Nostr address{" "}
              <span className="text-sm font-normal text-gray-400">
                (Optional)
              </span>
            </label>
            <Controller
              name="nip05"
              control={control}
              render={({
                field: { onChange, onBlur, value },
                fieldState: { error },
              }) => {
                const isErrored = error !== undefined;
                const errorMessage: string = error?.message
                  ? error.message
                  : "";
                return (
                  <Input
                    classNames={{
                      inputWrapper:
                        "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white h-12 transition-none",
                      input:
                        "text-base !text-black font-medium placeholder:text-gray-400",
                    }}
                    fullWidth={true}
                    isInvalid={isErrored}
                    errorMessage={errorMessage}
                    placeholder="Add your NIP-05 address..."
                    onChange={onChange}
                    onBlur={onBlur}
                    value={value}
                  />
                );
              }}
            />
          </div>
        )}

        {/* Lightning Address */}
        {!isOnboarding && (
          <div className="space-y-2">
            <label className="block text-base font-bold text-black">
              Lightning address{" "}
              <span className="text-sm font-normal text-gray-400">
                (Optional)
              </span>
            </label>
            <Controller
              name="lud16"
              control={control}
              render={({
                field: { onChange, onBlur, value },
                fieldState: { error },
              }) => {
                const isErrored = error !== undefined;
                const errorMessage: string = error?.message
                  ? error.message
                  : "";
                return (
                  <Input
                    classNames={{
                      inputWrapper:
                        "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white h-12 transition-none",
                      input:
                        "text-base !text-black font-medium placeholder:text-gray-400",
                    }}
                    fullWidth={true}
                    isInvalid={isErrored}
                    errorMessage={errorMessage}
                    placeholder="Add your Lightning address..."
                    onChange={onChange}
                    onBlur={onBlur}
                    value={value}
                  />
                );
              }}
            />
          </div>
        )}

        {/* Payment Preference (derived, read-only) */}
        <div className="space-y-2">
          <label className="block text-base font-bold text-black">
            Payment preference
          </label>
          <div className="flex h-12 items-center rounded-md border-3 border-black bg-gray-100 px-3 text-base font-medium text-black">
            {(() => {
              const derived = derivePaymentPreference(
                watch("lud16"),
                acceptBitcoin
              );
              return derived === "lightning"
                ? "Lightning (Bitcoin)"
                : derived === "fiat"
                  ? "Local Currency (Fiat)"
                  : "Cashu (Bitcoin)";
            })()}
          </div>
          <p className="text-sm font-medium text-gray-600">
            This is set automatically: Lightning when you have a Lightning
            address, Cashu when no address is set, and Local Currency (Fiat)
            when Bitcoin payments are turned off in your shop settings.
          </p>
        </div>

        {/* Fiat Payment Options */}
        <div className="space-y-3">
          <label className="block text-base font-bold text-black">
            Fiat payment options
          </label>
          <div className="grid grid-cols-1 gap-y-4 sm:grid-cols-2 sm:gap-x-8">
            {/* "Apple Pay" below is a nominative payment-method label in a
                settings form, not an advertising placement — exempt from
                Apple's service-notice rule (registry + rationale:
                __tests__/pages/apple-pay-marks.test.ts). */}
            {[
              { key: "cash", label: "Cash", requiresUsername: false },
              { key: "venmo", label: "Venmo", requiresUsername: true },
              { key: "zelle", label: "Zelle", requiresUsername: true },
              { key: "cashapp", label: "Cash App", requiresUsername: true },
              { key: "applepay", label: "Apple Pay", requiresUsername: true },
              { key: "googlepay", label: "Google Pay", requiresUsername: true },
              { key: "paypal", label: "PayPal", requiresUsername: true },
            ].map((option) => (
              <div key={option.key} className="flex flex-col gap-2">
                <Checkbox
                  classNames={{
                    wrapper:
                      "border-2 border-black rounded-[4px] before:rounded-[2px] after:bg-black after:text-white",
                    icon: "text-white",
                    label: "text-black text-base font-medium",
                  }}
                  isSelected={Object.keys(watch("fiat_options") || {}).includes(
                    option.key
                  )}
                  onValueChange={(isSelected) => {
                    const currentOptions = watch("fiat_options") || {};
                    if (isSelected) {
                      if (option.requiresUsername) {
                        setValue("fiat_options", {
                          ...currentOptions,
                          [option.key]: "",
                        });
                      } else {
                        setValue("fiat_options", {
                          ...currentOptions,
                          [option.key]: "available",
                        });
                      }
                    } else {
                      const { [option.key]: _removed, ...rest } =
                        currentOptions;
                      setValue("fiat_options", rest);
                    }
                  }}
                >
                  {option.label}
                </Checkbox>
                {option.requiresUsername &&
                  Object.keys(watch("fiat_options") || {}).includes(
                    option.key
                  ) && (
                    <Input
                      size="sm"
                      placeholder={`Enter your ${option.label} username/tag`}
                      value={watch("fiat_options")?.[option.key] || ""}
                      onChange={(e) => {
                        const currentOptions = watch("fiat_options") || {};
                        setValue("fiat_options", {
                          ...currentOptions,
                          [option.key]: e.target.value,
                        });
                      }}
                      classNames={{
                        inputWrapper:
                          "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white h-10 transition-none",
                        input:
                          "text-sm !text-black font-medium placeholder:text-gray-400",
                      }}
                    />
                  )}
              </div>
            ))}
          </div>
        </div>

        {/* Self-sown Donation */}
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-base font-bold text-black">
            Self-sown donation (%)
            <Tooltip
              content="This donation helps fund Self-sown and keep the marketplace running. You can change it at any time."
              placement="top"
              className="max-w-xs"
            >
              <InformationCircleIcon className="h-5 w-5 cursor-help text-black" />
            </Tooltip>
          </label>
          <Controller
            name="ss_donation"
            control={control}
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                type="number"
                min={0}
                max={100}
                step={0.1}
                classNames={{
                  inputWrapper:
                    "!bg-white border-3 border-black rounded-md shadow-none hover:!bg-white group-data-[hover=true]:!bg-white group-data-[hover=true]:border-black group-data-[focus=true]:border-3 group-data-[focus=true]:border-black group-data-[focus=true]:!bg-white h-12 transition-none",
                  input:
                    "text-base !text-black font-medium placeholder:text-gray-400",
                }}
                fullWidth
                onChange={onChange}
                onBlur={onBlur}
                value={value == null ? "0" : String(value)}
              />
            )}
          />
          {watch("lud16") ? (
            <p className="text-sm font-medium text-gray-600">
              Note: Lightning payments go directly to your Lightning address, so
              this donation doesn&apos;t apply to them.
            </p>
          ) : null}
        </div>

        {/* Submit Button */}
        <Button
          className={`w-full ${BLUEBUTTONCLASSNAMES}`}
          type="submit"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSubmit(onSubmit as any)();
            }
          }}
          isDisabled={isUploadingProfile}
          isLoading={isUploadingProfile}
        >
          {isSaved ? (
            <>
              <CheckIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />{" "}
              Saved
            </>
          ) : (
            "Save Profile"
          )}
        </Button>
      </form>
    </>
  );
};

export default MarketProfileForm;
