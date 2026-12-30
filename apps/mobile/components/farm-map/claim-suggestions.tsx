import { Pressable, Text, View } from "react-native";
import type { FarmMapSuggestion } from "@self-sown/domain";
import { sellerFonts, sellerThemeTokens } from "@/theme/tokens";

export function ClaimSuggestions({
  suggestions,
  onClaim,
}: {
  suggestions: FarmMapSuggestion[];
  onClaim: (suggestion: FarmMapSuggestion) => void;
}) {
  if (suggestions.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text
        style={{
          fontFamily: sellerFonts.bold,
          fontSize: 18,
          color: sellerThemeTokens.text,
        }}
      >
        Pins that may be your farm
      </Text>
      {suggestions.map((suggestion) => (
        <View
          key={suggestion.id}
          style={{
            borderWidth: 2,
            borderColor: sellerThemeTokens.border,
            backgroundColor: sellerThemeTokens.surface,
            padding: 12,
            gap: 8,
          }}
        >
          <Text
            style={{
              fontFamily: sellerFonts.bold,
              color: sellerThemeTokens.text,
            }}
          >
            {suggestion.name}
          </Text>
          <Text style={{ color: sellerThemeTokens.mutedText }}>
            {[suggestion.city, suggestion.region].filter(Boolean).join(", ")}
          </Text>
          <Text style={{ color: sellerThemeTokens.mutedText }}>
            {suggestion.reasons.join(" ")}
          </Text>
          <Pressable
            onPress={() => onClaim(suggestion)}
            style={{
              alignSelf: "flex-start",
              backgroundColor: sellerThemeTokens.primary,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
          >
            <Text style={{ color: "#fff", fontFamily: sellerFonts.bold }}>
              Claim this pin
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
