import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import * as Network from "expo-network";
import type { FarmMapMyPin, FarmMapSuggestion } from "@self-sown/domain";
import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerField,
} from "@/components/seller-ui";
import { ClaimSuggestions } from "@/components/farm-map/claim-suggestions";
import { OffFarmLocations } from "@/components/farm-map/off-farm-locations";
import { PinPickerMap } from "@/components/farm-map/pin-picker-map";
import { loadClaimSuggestions, loadMyPin, saveMyPin } from "@/lib/farm-map";
import { useSessionStore } from "@/stores/session-store";
import { sellerThemeTokens } from "@/theme/tokens";

const PREVIEW_PIN: FarmMapMyPin = {
  id: "preview",
  slug: "willow-creek-dairy",
  name: "Willow Creek Dairy",
  address: "1200 River Road",
  city: "Sacramento",
  region: "CA",
  lat: 38.5816,
  lng: -121.4944,
  precision: "exact",
  visible: true,
  stallSlug: "willow-creek-dairy",
  locations: [
    {
      id: "loc-1",
      name: "Sacramento Saturday Market",
      locationType: "farmers_market",
      address: "1000 Front Street",
      city: "Sacramento",
      region: "CA",
      lat: 38.583,
      lng: -121.505,
      schedule: "Saturday 8am to 12pm",
    },
  ],
};

const PREVIEW_SUGGESTIONS: FarmMapSuggestion[] = [
  {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "red-barn-eggs",
    name: "Red Barn Eggs",
    city: "Sacramento",
    region: "CA",
    source: "USDA Local Food Directories",
    reasons: ["Same name", "Same town"],
  },
];

export default function MapPinScreen() {
  const router = useRouter();
  const session = useSessionStore((state) => state.session);
  const preview = !session;
  const [pin, setPin] = useState<FarmMapMyPin>(PREVIEW_PIN);
  const [suggestions, setSuggestions] = useState<FarmMapSuggestion[]>(
    preview ? PREVIEW_SUGGESTIONS : []
  );
  const [address, setAddress] = useState(PREVIEW_PIN.address ?? "");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    void Network.getNetworkStateAsync().then((state) => {
      setOffline(state.isConnected === false);
    });
    if (!session) return;
    void loadMyPin(session)
      .then((body) => {
        setPin(body.pin);
        setAddress(body.pin.address ?? "");
      })
      .catch((err: Error) => setError(err.message));
    void loadClaimSuggestions(session)
      .then((body) => setSuggestions(body.suggestions))
      .catch(() => undefined);
  }, [session]);

  const findOnMap = async () => {
    setError(null);
    try {
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_BASE_URL ?? ""}/api/map/geocode?q=${encodeURIComponent(address)}`
      );
      const body = await response.json();
      if (!response.ok) {
        setError(
          "We couldn't find that address. Check the spelling or drag the pin to your farm."
        );
        return;
      }
      setPin((current) => ({
        ...current,
        address,
        lat: body.result.lat,
        lng: body.result.lng,
      }));
    } catch {
      setError(
        "We couldn't find that address. Check the spelling or drag the pin to your farm."
      );
    }
  };

  const save = async () => {
    if (offline) {
      setError("You're offline. Reconnect to save your pin.");
      return;
    }
    if (!session || pin.lat == null || pin.lng == null) return;
    try {
      const body = await saveMyPin(session, {
        lat: pin.lat,
        lng: pin.lng,
        address: pin.address,
        precision: pin.precision,
        visible: pin.visible,
      });
      setPin(body.pin);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Your map pin could not be saved."
      );
    }
  };

  return (
    <ScreenScrollView>
      <ScreenTitle title="Map pin" />
      <View style={{ gap: 20 }}>
        <ClaimSuggestions
          suggestions={suggestions}
          onClaim={(suggestion) =>
            router.push(`/settings/claim-pin?slug=${suggestion.slug}` as never)
          }
        />
        <SellerField
          label="Farm address or town"
          value={address}
          onChangeText={setAddress}
        />
        <ActionButton
          label="Find on map"
          variant="secondary"
          onPress={() => void findOnMap()}
        />
        <PinPickerMap
          lat={pin.lat}
          lng={pin.lng}
          onChange={({ lat, lng }) =>
            setPin((current) => ({ ...current, lat, lng }))
          }
        />
        <OffFarmLocations locations={pin.locations} />
        {offline ? (
          <Text style={{ color: sellerThemeTokens.danger }}>
            You're offline. Reconnect to save your pin.
          </Text>
        ) : null}
        {error ? (
          <Text style={{ color: sellerThemeTokens.danger }}>{error}</Text>
        ) : null}
        <ActionButton
          label="Save pin"
          onPress={() => void save()}
          disabled={offline}
        />
      </View>
    </ScreenScrollView>
  );
}
