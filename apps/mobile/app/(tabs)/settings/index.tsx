import { sellerThemeTokens, sellerFonts } from "@/theme/tokens";
import { Platform, Pressable, Text, View } from "react-native";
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
      <ScreenTitle title="Settings" />
      <View
        style={{
          backgroundColor: sellerThemeTokens.surface,
          borderWidth: 1,
          borderColor: sellerThemeTokens.border,
          borderRadius: 6,
          overflow: "hidden",
        }}
      >
        {[
          {
            title: "Market profile",
            label: "Edit market profile",
            onPress: () => router.push("/settings/market-profile"),
          },
          {
            title: "Account & preferences",
            label: "Open account settings",
            onPress: () => router.push("/settings/account"),
          },
          {
            title: "Connected apps",
            label: "Review and revoke connected apps",
            onPress: () => router.push("/settings/connected-apps" as never),
          },
          {
            title: "Privacy & data",
            label: "Privacy and deletion choices",
            onPress: () => router.push("/settings/privacy" as never),
          },
          {
            title: "Safety & blocked accounts",
            label: "Open safety settings",
            onPress: () => router.push("/settings/safety" as never),
          },
          {
            title: "Saved addresses",
            label: "Manage saved addresses",
            onPress: () => router.push("/settings/addresses"),
          },
          {
            title: "Map pin",
            label: "Set or claim your map pin",
            onPress: () => router.push("/settings/map-pin" as never),
          },
          {
            title: "Membership",
            label: "View membership",
            onPress: () => router.push("/settings/membership"),
          },
        ].map(({ title, label, onPress }, i) => (
          <Pressable
            accessibilityRole="button"
            key={title}
            accessibilityLabel={label}
            onPress={onPress}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              padding: 16,
              borderTopWidth: i ? 1 : 0,
              borderColor: sellerThemeTokens.border,
              backgroundColor: pressed
                ? sellerThemeTokens.subduedSurface
                : sellerThemeTokens.surface,
            })}
          >
            <Text
              style={{
                flex: 1,
                color: sellerThemeTokens.text,
                fontFamily: sellerFonts.bold,
                fontSize: 16,
              }}
            >
              {title}
            </Text>
            <Text style={{ color: sellerThemeTokens.text, fontSize: 22 }}>
              ›
            </Text>
          </Pressable>
        ))}
      </View>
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
