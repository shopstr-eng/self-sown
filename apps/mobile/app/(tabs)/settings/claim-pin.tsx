import { useState } from "react";
import { Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenScrollView, ScreenTitle } from "@/components/seller-ui";
import { ClaimVerification } from "@/components/farm-map/claim-verification";
import { startClaim, verifyClaim } from "@/lib/farm-map";
import { useSessionStore } from "@/stores/session-store";

export default function ClaimPinScreen() {
  const router = useRouter();
  const session = useSessionStore((state) => state.session);
  const { slug } = useLocalSearchParams<{ slug?: string }>();
  const [token, setToken] = useState<string | null>(
    session ? null : "preview-token"
  );
  const [claimId, setClaimId] = useState<string | null>(
    session ? null : "preview"
  );
  const [error, setError] = useState<string | null>(null);

  return (
    <ScreenScrollView>
      <ScreenTitle title="Claim pin" />
      <Text style={{ marginBottom: 16 }}>{slug || "Red Barn Eggs"}</Text>
      <ClaimVerification
        token={token}
        error={error}
        onSendCode={() => {
          if (!session) {
            setClaimId("preview");
            return;
          }
          void startClaim(session, String(slug), "email_code")
            .then((body) => setClaimId(body.claimId))
            .catch((err: Error) => setError(err.message));
        }}
        onVerifyCode={(code) => {
          if (!session) {
            router.replace("/settings/map-pin" as never);
            return;
          }
          if (!claimId) return;
          void verifyClaim(session, claimId, code)
            .then(() => router.replace("/settings/map-pin" as never))
            .catch(() =>
              setError(
                "That code doesn't match. Check the email we sent or send a new code."
              )
            );
        }}
        onCheckWebsite={() => {
          if (!session) {
            setToken("preview-token");
            return;
          }
          void startClaim(session, String(slug), "website_meta")
            .then((body) => {
              setClaimId(body.claimId);
              setToken(body.token ?? null);
            })
            .catch((err: Error) => setError(err.message));
        }}
        onManual={(note) => {
          if (!session) return;
          void startClaim(session, String(slug), "manual", { note }).catch(
            (err: Error) => setError(err.message)
          );
        }}
      />
    </ScreenScrollView>
  );
}
