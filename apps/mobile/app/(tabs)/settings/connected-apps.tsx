import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";

import {
  ActionButton,
  ScreenScrollView,
  ScreenTitle,
  SellerCard,
} from "@/components/seller-ui";
import {
  listConnectedApps,
  revokeConnectedApp,
  type ConnectedAppGrant,
} from "@/lib/connected-apps";
import { getErrorMessage } from "@/lib/error-utils";
import { useSessionStore } from "@/stores/session-store";
import { sellerThemeTokens } from "@/theme/tokens";

export default function ConnectedAppsScreen() {
  const session = useSessionStore((state) => state.session);
  const [grants, setGrants] = useState<ConnectedAppGrant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      setGrants(await listConnectedApps(session));
    } catch (err) {
      setError(getErrorMessage(err, "Failed to load connected apps."));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!session) return null;

  return (
    <ScreenScrollView>
      <ScreenTitle title="Connected apps" />
      <Text style={{ color: sellerThemeTokens.text, marginBottom: 12 }}>
        Apps you allowed through Self-sown sign-in. Revoke one to stop its
        access immediately.
      </Text>
      {error ? (
        <Text style={{ color: sellerThemeTokens.danger, marginBottom: 12 }}>
          {error}
        </Text>
      ) : null}
      {loading ? (
        <Text style={{ color: sellerThemeTokens.text }}>Loading…</Text>
      ) : grants.length === 0 ? (
        <Text style={{ color: sellerThemeTokens.text }}>
          No apps are connected.
        </Text>
      ) : (
        grants.map((grant) => (
          <SellerCard
            key={grant.id}
            title={grant.client_name}
            description={grant.scopes}
          >
            <ActionButton
              label="Revoke"
              variant="secondary"
              onPress={() => {
                void revokeConnectedApp(session, grant.id)
                  .then(load)
                  .catch((err) =>
                    setError(getErrorMessage(err, "Failed to revoke the app."))
                  );
              }}
            />
          </SellerCard>
        ))
      )}
      <View style={{ height: 24 }} />
    </ScreenScrollView>
  );
}
