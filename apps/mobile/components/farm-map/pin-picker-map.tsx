import { Text, View } from "react-native";
import { sellerFonts, sellerThemeTokens } from "@/theme/tokens";

const MAP_STYLE =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";

export function PinPickerMap({
  lat,
  lng,
  onChange,
}: {
  lat: number | null;
  lng: number | null;
  onChange: (next: { lat: number; lng: number }) => void;
}) {
  if (lat == null || lng == null) {
    return (
      <View
        style={{
          height: 220,
          borderWidth: 2,
          borderColor: sellerThemeTokens.border,
          backgroundColor: sellerThemeTokens.subduedSurface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontFamily: sellerFonts.semibold,
            color: sellerThemeTokens.text,
          }}
        >
          Find an address to place the pin
        </Text>
      </View>
    );
  }

  // Native MapLibre needs a dev-client rebuild. Expo web and tests use this preview.
  let MapLibre: typeof import("@maplibre/maplibre-react-native") | null = null;
  try {
    MapLibre = require("@maplibre/maplibre-react-native");
  } catch {
    MapLibre = null;
  }

  if (!MapLibre?.Map) {
    return (
      <View
        style={{
          height: 220,
          borderWidth: 2,
          borderColor: sellerThemeTokens.border,
          backgroundColor: sellerThemeTokens.subduedSurface,
          padding: 16,
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontFamily: sellerFonts.semibold,
            color: sellerThemeTokens.text,
          }}
        >
          Pin preview
        </Text>
        <Text style={{ marginTop: 8, color: sellerThemeTokens.mutedText }}>
          {lat.toFixed(4)}, {lng.toFixed(4)}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={{
        height: 220,
        borderWidth: 2,
        borderColor: sellerThemeTokens.border,
        overflow: "hidden",
      }}
    >
      <MapLibre.Map
        style={{ flex: 1 }}
        mapStyle={MAP_STYLE}
        onPress={(event) => {
          const coords =
            "nativeEvent" in event
              ? (event.nativeEvent as { lngLat?: [number, number] }).lngLat
              : undefined;
          if (coords) onChange({ lng: coords[0], lat: coords[1] });
        }}
      >
        <MapLibre.Camera initialViewState={{ center: [lng, lat], zoom: 12 }} />
        <MapLibre.ViewAnnotation
          lngLat={[lng, lat]}
          draggable
          onDragEnd={(event) => {
            const coords = (event.nativeEvent as { lngLat?: [number, number] })
              .lngLat;
            if (coords) onChange({ lng: coords[0], lat: coords[1] });
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: "#FFD23F",
              borderWidth: 2,
              borderColor: "#000",
            }}
          />
        </MapLibre.ViewAnnotation>
      </MapLibre.Map>
    </View>
  );
}
