import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { Checkbox, Spinner } from "@heroui/react";
import SignInModal from "@/components/sign-in/SignInModal";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import {
  BLUEBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import {
  buildMcpRequestProofTemplate,
  MCP_SIGNED_EVENT_HEADER,
} from "@/utils/mcp/request-proof";
import { buildOAuthConsentProof } from "@/utils/oauth/consent-proof";
import {
  MCP_OAUTH_SCOPE_DESCRIPTIONS,
  MCP_OAUTH_SCOPES,
  defaultScopesForRequest,
  parseScopeString,
  serializeScopes,
  type McpOAuthScope,
} from "@/utils/oauth/scopes";

function queryString(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default function OAuthAuthorizePage() {
  const router = useRouter();
  const { pubkey, signer } = useContext(SignerContext);
  const [signInOpen, setSignInOpen] = useState(false);
  const [clientName, setClientName] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const clientId = queryString(router.query.client_id);
  const redirectUri = queryString(router.query.redirect_uri);
  const state = queryString(router.query.state);
  const scopeParam = queryString(router.query.scope);
  const resourceParam = queryString(router.query.resource);
  const codeChallenge = queryString(router.query.code_challenge);
  const codeChallengeMethod = queryString(router.query.code_challenge_method);
  const responseType = queryString(router.query.response_type);

  const requestedScopes = useMemo(
    () => defaultScopesForRequest(parseScopeString(scopeParam)),
    [scopeParam]
  );

  useEffect(() => {
    setSelected(new Set(requestedScopes));
  }, [requestedScopes]);

  useEffect(() => {
    if (!router.isReady) return;
    if (!clientId || !redirectUri) {
      setLoadError(
        "This authorization request is missing client_id or redirect_uri."
      );
      return;
    }
    if (responseType && responseType !== "code") {
      setLoadError("Only response_type=code is supported.");
      return;
    }
    if (codeChallengeMethod && codeChallengeMethod !== "S256") {
      setLoadError("PKCE code_challenge_method must be S256.");
      return;
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
    });
    fetch(`/api/oauth2/authorize?${params.toString()}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) {
          throw new Error(
            body.error_description || body.error || "Unknown client"
          );
        }
        setClientName(body.client_name);
      })
      .catch((error: unknown) => {
        setLoadError(
          error instanceof Error ? error.message : "Could not load this client."
        );
      });
  }, [
    router.isReady,
    clientId,
    redirectUri,
    responseType,
    codeChallengeMethod,
  ]);

  const resource =
    resourceParam ||
    (typeof window !== "undefined"
      ? `${window.location.origin}/api/mcp`
      : "/api/mcp");

  const submit = useCallback(
    async (approve: boolean) => {
      if (!approve) {
        setSubmitting(true);
        const res = await fetch("/api/oauth2/authorize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            approve: false,
            redirect_uri: redirectUri,
            state,
          }),
        });
        const body = await res.json();
        if (body.redirect) {
          window.location.href = body.redirect;
          return;
        }
        setLoadError("Authorization was cancelled.");
        setSubmitting(false);
        return;
      }

      if (!pubkey || !signer) {
        setSignInOpen(true);
        return;
      }
      if (!codeChallenge) {
        setLoadError("This client did not send a PKCE code_challenge.");
        return;
      }

      setSubmitting(true);
      try {
        const scopes = serializeScopes(selected);
        const proof = buildOAuthConsentProof({
          pubkey,
          clientId,
          redirectUri,
          scopes,
          resource,
        });
        const signed = await signer.sign(buildMcpRequestProofTemplate(proof));
        const res = await fetch("/api/oauth2/authorize", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [MCP_SIGNED_EVENT_HEADER]: JSON.stringify(signed),
          },
          body: JSON.stringify({
            approve: true,
            client_id: clientId,
            redirect_uri: redirectUri,
            state,
            scope: scopes,
            resource,
            code_challenge: codeChallenge,
            code_challenge_method: "S256",
            pubkey,
          }),
        });
        const body = await res.json();
        if (!res.ok || !body.redirect) {
          throw new Error(
            body.error_description || body.error || "Authorization failed."
          );
        }
        window.location.href = body.redirect;
      } catch (error) {
        setLoadError(
          error instanceof Error ? error.message : "Authorization failed."
        );
        setSubmitting(false);
      }
    },
    [
      clientId,
      codeChallenge,
      pubkey,
      redirectUri,
      resource,
      selected,
      signer,
      state,
    ]
  );

  return (
    <div className="flex min-h-screen w-full flex-col bg-white pt-24 pb-20">
      <div className="mx-auto w-full max-w-xl px-4">
        <p className="mb-2 text-sm font-bold tracking-wide text-emerald-800 uppercase">
          Self-sown
        </p>
        <h1 className="mb-3 text-3xl font-bold text-black">Connect an app</h1>
        <p className="mb-6 text-zinc-700">
          {clientName
            ? `${clientName} wants to use your Self-sown account.`
            : "Review the access this app is requesting."}
        </p>

        {loadError && (
          <div className="shadow-neo mb-4 rounded-md border-2 border-black bg-red-100 p-3 text-sm text-red-800">
            {loadError}
          </div>
        )}

        {!clientName && !loadError && (
          <div className="flex items-center gap-2 text-sm text-zinc-600">
            <Spinner size="sm" /> Loading client…
          </div>
        )}

        {clientName && !loadError && (
          <div className="shadow-neo rounded-md border-2 border-black bg-emerald-50 p-5">
            <p className="mb-4 text-sm text-zinc-700">
              Choose what {clientName} can do. You can revoke this later in
              Settings → Connected apps.
            </p>
            <div className="mb-5 flex flex-col gap-3">
              {MCP_OAUTH_SCOPES.filter(
                (scope) => scope !== "shopping" && scope !== "seller"
              ).map((scope) => (
                <Checkbox
                  key={scope}
                  isSelected={selected.has(scope)}
                  onValueChange={(checked) => {
                    setSelected((current) => {
                      const next = new Set(current);
                      if (checked) next.add(scope);
                      else next.delete(scope);
                      return next;
                    });
                  }}
                >
                  <span className="font-bold text-black">
                    {scopeLabel(scope)}
                  </span>
                  <span className="block text-sm text-zinc-600">
                    {MCP_OAUTH_SCOPE_DESCRIPTIONS[scope]}
                  </span>
                </Checkbox>
              ))}
            </div>
            {!pubkey && (
              <p className="mb-4 text-sm text-zinc-700">
                Sign in with your existing Self-sown account to continue.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                className={BLUEBUTTONCLASSNAMES}
                disabled={submitting || selected.size === 0}
                onClick={() => void submit(true)}
              >
                {pubkey ? "Allow access" : "Sign in to continue"}
              </button>
              <button
                className={WHITEBUTTONCLASSNAMES}
                disabled={submitting}
                onClick={() => void submit(false)}
              >
                Deny
              </button>
            </div>
          </div>
        )}
      </div>
      <SignInModal isOpen={signInOpen} onClose={() => setSignInOpen(false)} />
    </div>
  );
}

function scopeLabel(scope: McpOAuthScope): string {
  switch (scope) {
    case "buyer:read":
      return "Read orders";
    case "buyer:checkout":
      return "Checkout";
    case "seller:read":
      return "Read stall";
    case "seller:manage":
      return "Manage stall";
    default:
      return scope;
  }
}
