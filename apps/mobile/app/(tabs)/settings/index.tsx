import { Platform } from "react-native";
import { useRouter } from "expo-router";

import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
} from "@/components/seller-ui";
import { isStripeTerminalAvailable } from "@/lib/pos-stripe-terminal";
import { useSessionStore } from "@/stores/session-store";

export default function SettingsIndexScreen() {
  const router = useRouter();
  const session = useSessionStore((state) => state.session);

  if (!session) {
    return null;
  }

  return (
    <ScreenScrollView>
      <ScreenTitle
        eyebrow="Settings"
        title="Profile & account"
        description="Edit your market profile, manage account preferences, and keep saved addresses handy."
      />

      <SellerCard
        title="Market profile"
        description="Your public Nostr profile: display name, picture, Lightning address, fiat payment options, and donation."
      >
        <ActionButton
          label="Edit market profile"
          onPress={() => router.push("/settings/market-profile")}
          variant="secondary"
        />
      </SellerCard>

      <SellerCard
        title="Account & preferences"
        description="Back up your keys, manage Cashu mints, and configure relays and media servers."
      >
        <ActionButton
          label="Open account settings"
          onPress={() => router.push("/settings/account")}
          variant="secondary"
        />
      </SellerCard>

      <SellerCard
        title="Privacy & data"
        description="Review what is removed, request deletion of selected data, or request account deletion."
      >
        <ActionButton
          label="Privacy and deletion choices"
          onPress={() => router.push("/settings/privacy" as never)}
          variant="secondary"
        />
      </SellerCard>

      <SellerCard
        title="Safety & blocked accounts"
        description="Report public content or accounts and manage blocked accounts."
      >
        <ActionButton
          label="Open safety settings"
          onPress={() => router.push("/settings/safety" as never)}
          variant="secondary"
        />
      </SellerCard>

      <SellerCard
        title="Saved addresses"
        description="Shipping addresses stored on this device that you can reuse during checkout."
      >
        <ActionButton
          label="Manage saved addresses"
          onPress={() => router.push("/settings/addresses")}
          variant="secondary"
        />
      </SellerCard>

      <SellerCard
        title="Membership"
        description="See your current plan, upgrade to Herd, or manage billing via Stripe's secure checkout."
      >
        <ActionButton
          label="View membership"
          onPress={() => router.push("/settings/membership")}
          variant="secondary"
        />
      </SellerCard>

      {/* Apple checklist 3.6: a path to enable Tap to Pay outside the
          checkout flow. Native builds only — the module gates the screen. */}
      {isStripeTerminalAvailable() ? (
        <SellerCard
          // iOS keeps the Apple-review-mandated product name; Android gets
          // the device-neutral name (no iPhone wording on Android).
          title={
            Platform.OS === "android" ? "Tap to Pay" : "Tap to Pay on iPhone"
          }
          description="Turn on in-person contactless card payments and learn how a Tap to Pay sale works."
        >
          <ActionButton
            label="Set up Tap to Pay"
            onPress={() => router.push("/settings/tap-to-pay")}
            variant="secondary"
          />
        </SellerCard>
      ) : null}
    </ScreenScrollView>
  );
}
