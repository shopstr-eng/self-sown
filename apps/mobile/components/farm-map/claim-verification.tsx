import { useState } from "react";
import { Text, View } from "react-native";
import { ActionButton, SellerField } from "@/components/seller-ui";
import { sellerFonts, sellerThemeTokens } from "@/theme/tokens";

export function ClaimVerification({
  token,
  error,
  onSendCode,
  onVerifyCode,
  onCheckWebsite,
  onManual,
}: {
  token: string | null;
  error: string | null;
  onSendCode: () => void;
  onVerifyCode: (code: string) => void;
  onCheckWebsite: () => void;
  onManual: (note: string) => void;
}) {
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  return (
    <View style={{ gap: 16 }}>
      <Text style={{ fontFamily: sellerFonts.bold, fontSize: 18 }}>
        Verify this listing
      </Text>
      <ActionButton label="Send a code" onPress={onSendCode} />
      <SellerField label="Code" value={code} onChangeText={setCode} />
      <ActionButton
        label="Verify code"
        variant="secondary"
        onPress={() => onVerifyCode(code)}
      />
      {token ? (
        <Text style={{ color: sellerThemeTokens.mutedText }}>
          Add the website token, then check the website.
        </Text>
      ) : null}
      <ActionButton
        label="Check website"
        variant="secondary"
        onPress={onCheckWebsite}
      />
      <SellerField label="Note" value={note} onChangeText={setNote} multiline />
      <ActionButton
        label="Send for review"
        variant="secondary"
        onPress={() => onManual(note)}
      />
      {error ? (
        <Text style={{ color: sellerThemeTokens.danger }}>{error}</Text>
      ) : null}
    </View>
  );
}
