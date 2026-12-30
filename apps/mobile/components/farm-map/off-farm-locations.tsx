import { Text, View } from "react-native";
import type { FarmMapOffFarmLocation } from "@self-sown/domain";
import { sellerFonts, sellerThemeTokens } from "@/theme/tokens";

export function OffFarmLocations({
  locations,
}: {
  locations: FarmMapOffFarmLocation[];
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontFamily: sellerFonts.bold, fontSize: 18 }}>
        Off-farm locations
      </Text>
      {locations.map((location) => (
        <View key={location.id} style={{ gap: 2 }}>
          <Text style={{ fontFamily: sellerFonts.semibold }}>
            {location.name}
          </Text>
          <Text style={{ color: sellerThemeTokens.mutedText }}>
            {[location.address, location.city].filter(Boolean).join(", ")}
          </Text>
        </View>
      ))}
    </View>
  );
}
