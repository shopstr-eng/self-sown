import { useCallback, useContext, useEffect, useState } from "react";
import { Spinner } from "@heroui/react";
import { SettingsBreadCrumbs } from "@/components/settings/settings-bread-crumbs";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { DANGERBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import ProtectedRoute from "@/components/utility-components/protected-route";
import {
  buildMcpRequestProofTemplate,
  MCP_SIGNED_EVENT_HEADER,
} from "@/utils/mcp/request-proof";
import {
  buildOAuthGrantRevokeProof,
  buildOAuthGrantsListProof,
} from "@/utils/oauth/consent-proof";
import { mintScopedSessionToken } from "@/utils/assistant/session-client";
import { SESSION_SCOPES } from "@/utils/assistant/session-scopes";

interface GrantItem {
  id: number;
  client_id: string;
  client_name: string;
  scopes: string;
  created_at: string;
  revoked_at: string | null;
}

export default function ConnectedAppsPage() {
  const { pubkey, signer } = useContext(SignerContext);
  const [grants, setGrants] = useState<GrantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const authHeaders = useCallback(
    async (proof: ReturnType<typeof buildOAuthGrantsListProof>) => {
      if (!signer) throw new Error("Sign in to manage connected apps.");
      const session = await mintScopedSessionToken(
        signer,
        SESSION_SCOPES.mcpKeys
      );
      if (session?.token) {
        return { Authorization: `Bearer ${session.token}` } as Record<
          string,
          string
        >;
      }
      const signed = await signer.sign(buildMcpRequestProofTemplate(proof));
      return {
        [MCP_SIGNED_EVENT_HEADER]: JSON.stringify(signed),
      } as Record<string, string>;
    },
    [signer]
  );

  const load = useCallback(async () => {
    if (!pubkey || !signer) return;
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders(buildOAuthGrantsListProof(pubkey));
      const res = await fetch(
        `/api/oauth2/grants?pubkey=${encodeURIComponent(pubkey)}`,
        { headers }
      );
      const body = await res.json();
      if (!res.ok)
        throw new Error(body.error || "Failed to load connected apps.");
      setGrants(body.grants ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load connected apps."
      );
    } finally {
      setLoading(false);
    }
  }, [authHeaders, pubkey, signer]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (id: number) => {
    if (!pubkey || !signer) return;
    setError(null);
    try {
      const headers = await authHeaders(
        buildOAuthGrantRevokeProof({ pubkey, id })
      );
      const res = await fetch(
        `/api/oauth2/grants?pubkey=${encodeURIComponent(pubkey)}&id=${id}`,
        { method: "DELETE", headers }
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to revoke.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke.");
    }
  };

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-white pt-24 pb-20">
        <div className="mx-auto w-full max-w-3xl min-w-0 px-4">
          <SettingsBreadCrumbs />
          <h2 className="mb-2 text-2xl font-bold text-black">Connected apps</h2>
          <p className="mb-6 text-sm text-zinc-700">
            Apps you allowed through Self-sown sign-in. Revoking an app
            immediately stops its access and refresh tokens.
          </p>
          {error && (
            <div className="shadow-neo mb-4 rounded-md border-2 border-black bg-red-100 p-3 text-sm text-red-800">
              {error}
            </div>
          )}
          {loading ? (
            <Spinner />
          ) : grants.filter((g) => !g.revoked_at).length === 0 ? (
            <p className="text-sm text-zinc-600">No apps are connected.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {grants
                .filter((grant) => !grant.revoked_at)
                .map((grant) => (
                  <li
                    key={grant.id}
                    className="shadow-neo flex items-center justify-between gap-3 rounded-md border-2 border-black bg-white p-4"
                  >
                    <div>
                      <p className="font-bold text-black">
                        {grant.client_name}
                      </p>
                      <p className="text-sm text-zinc-600">{grant.scopes}</p>
                    </div>
                    <button
                      className={DANGERBUTTONCLASSNAMES}
                      onClick={() => void revoke(grant.id)}
                    >
                      Revoke
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
    </ProtectedRoute>
  );
}
