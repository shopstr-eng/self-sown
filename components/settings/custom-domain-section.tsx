"use client";

import { formatDateTime } from "@/utils/format-date";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  NostrContext,
  SignerContext,
} from "@/components/utility-components/nostr-context-provider";
import { ProfileMapContext } from "@/utils/context/context";
import {
  createNostrProfileEvent,
  getLocalUserProfileKey,
} from "@/utils/nostr/nostr-helper-functions";
import { nip05AddressFromNames } from "@/utils/nostr/nip05-address";
import { createSellerActionAuthEventTemplate } from "@self-sown/nostr";
import { joinClassNames } from "@/utils/class-names";

type DnsInstruction = {
  type: string;
  host: string;
  value: string;
  note: string;
};

type Instructions = {
  domainType: "subdomain" | "apex";
  txt: DnsInstruction;
  subdomain: DnsInstruction;
  apex: DnsInstruction & { ips?: string[] };
  replitVerify: DnsInstruction | null;
  www: DnsInstruction | null;
  recommended: "subdomain" | "apex";
};

type StoredDomain = {
  domain: string;
  verified: boolean;
  domainType: "subdomain" | "apex";
  verificationToken: string | null;
  tlsStatus: "pending_dns" | "dns_verified" | "attached" | "active" | "failed";
  attachedAt: string | null;
  createdAt: string;
  instructions: Instructions | { vercel: DnsInstruction[] } | null;
  providerStatus?: "pending" | "verified" | "misconfigured" | "error" | null;
  providerError?: string | null;
};

type VerifyResult = {
  domain: string;
  verified: boolean;
  tlsStatus: string;
  observed: {
    cname: string[] | null;
    a: string[] | null;
    txt: string[] | null;
  };
  expected: {
    cnameAnyOf: string[];
    txt: { host: string; value: string } | null;
  };
  www: {
    applicable: boolean;
    // "ok" | "dns_mismatch" | "certificate" | "unreachable" — DNS is checked
    // before TLS, so a parked www host with valid HTTPS can't read as live.
    state: "ok" | "dns_mismatch" | "certificate" | "unreachable";
    resolves: boolean;
    // TLS probe of https://www.<domain>/ — null when www DNS doesn't resolve.
    // Lets us tell "www DNS missing" apart from "www DNS fine but the www
    // variant was never attached to the deployment".
    tlsOk: boolean | null;
    tlsReason: "certificate" | "unreachable" | null;
    observed: { cname: string[] | null; a: string[] | null };
  } | null;
  message: string;
};

const STATUS_COPY: Record<
  StoredDomain["tlsStatus"],
  { label: string; tone: string }
> = {
  pending_dns: {
    label: "Waiting for DNS",
    tone: "bg-amber-100 text-amber-800",
  },
  dns_verified: {
    label: "DNS verified, provisioning",
    tone: "bg-gray-100 text-gray-800",
  },
  attached: { label: "Issuing certificate", tone: "bg-gray-100 text-gray-800" },
  active: { label: "Active", tone: "bg-green-100 text-green-800" },
  failed: { label: "Failed", tone: "bg-red-100 text-red-800" },
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase">
        {label}
      </span>
      <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
        <code className="flex-1 font-mono text-sm break-all text-gray-800">
          {value}
        </code>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

function DnsRow({ instruction }: { instruction: DnsInstruction }) {
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-4">
      <p className="text-sm text-gray-600">{instruction.note}</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <CopyField label="Type" value={instruction.type} />
        <CopyField label="Host / Name" value={instruction.host} />
        <CopyField label="Value" value={instruction.value} />
      </div>
    </div>
  );
}

export default function CustomDomainSection() {
  const { signer, pubkey: userPubkey } = useContext(SignerContext);
  const { nostr } = useContext(NostrContext);
  const profileContext = useContext(ProfileMapContext);

  const [loaded, setLoaded] = useState(false);
  const [domain, setDomain] = useState<StoredDomain | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [nip05Notice, setNip05Notice] = useState<{
    tone: "success" | "warn";
    text: string;
  } | null>(null);
  // The seller's shareable Nostr address (NIP-05), e.g. `farm@their-domain`.
  // Resolved by fetching the SAME endpoint Nostr clients verify against
  // (/api/storefront/nostr-json), so the displayed name can never drift from
  // what actually resolves.
  const [nip05Address, setNip05Address] = useState<string | null>(null);
  // Tracks the NIP-05 value we've already attempted to publish this session so
  // a re-render (or the profile-context update we trigger ourselves) can't loop
  // us into republishing the kind:0 event over and over.
  const syncedNip05Ref = useRef<string | null>(null);

  const reload = useCallback(async () => {
    if (!userPubkey) return;
    try {
      const r = await fetch(
        `/api/storefront/custom-domain?pubkey=${encodeURIComponent(userPubkey)}`
      );
      const data = await r.json();
      setDomain(data);
    } catch {
      setDomain(null);
    } finally {
      setLoaded(true);
    }
  }, [userPubkey]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Once a seller's custom domain is verified, automatically point their
  // NIP-05 (Nostr address) at it — `<username>@<their-domain>` — by updating
  // their kind:0 profile event. The custom-domain `/.well-known/nostr.json`
  // already resolves that local-part to the seller's pubkey, so this makes the
  // address verifiable everywhere without the seller editing their profile by
  // hand. Mirrors the local-fallback write + profile-context update the profile
  // settings form does, so the settings form shows the new value too.
  useEffect(() => {
    if (!domain?.verified) return;
    if (!userPubkey || !signer?.sign || !nostr) return;
    // Wait until the seller's existing profile has loaded so we merge into it
    // rather than clobbering other fields.
    if (profileContext.isLoading) return;

    const verifiedDomain = domain.domain.toLowerCase().trim();

    const existingProfile = profileContext.profileData.get(userPubkey);
    const content = (existingProfile?.content ?? {}) as Record<string, unknown>;
    const username =
      typeof content.name === "string" ? content.name.trim() : "";
    const currentNip05 =
      typeof content.nip05 === "string" ? content.nip05.trim() : "";
    const currentHost = currentNip05.includes("@")
      ? (currentNip05.split("@")[1] || "").toLowerCase().trim()
      : "";

    // Already advertising an address on this verified domain — leave the
    // seller's chosen local-part alone.
    if (currentHost === verifiedDomain) {
      syncedNip05Ref.current = currentNip05;
      return;
    }

    // Without a username we can't form a verifiable NIP-05 local-part. Nudge
    // the seller to set one instead of publishing something that won't resolve.
    if (!username) {
      setNip05Notice({
        tone: "warn",
        text: "Add a username to your profile to get a verified Nostr address (NIP-05) on your custom domain.",
      });
      return;
    }

    const desiredNip05 = `${username}@${verifiedDomain}`;
    // Don't re-attempt the same publish (e.g. after our own context update
    // re-runs this effect).
    if (syncedNip05Ref.current === desiredNip05) return;
    syncedNip05Ref.current = desiredNip05;

    (async () => {
      try {
        const updatedContent = { ...content, nip05: desiredNip05 };
        const updatedAt = Math.floor(Date.now() / 1000);

        // Publish FIRST. Only persist the local fallback + update the in-memory
        // profile after the kind:0 event is actually signed + cached, so a
        // rejected signer prompt or relay error never leaves the settings form
        // showing a NIP-05 that was never published.
        await createNostrProfileEvent(
          nostr,
          signer,
          JSON.stringify(updatedContent)
        );

        try {
          localStorage.setItem(
            getLocalUserProfileKey(userPubkey),
            JSON.stringify({ content: updatedContent, updatedAt })
          );
        } catch (err) {
          console.error("Failed to persist profile fallback locally:", err);
        }

        profileContext.updateProfileData({
          pubkey: userPubkey,
          content: updatedContent,
          created_at: updatedAt,
        });

        setNip05Notice({
          tone: "success",
          text: `Your Nostr address (NIP-05) is now ${desiredNip05}.`,
        });
      } catch (err) {
        // Allow a later retry (e.g. after the seller approves a signer prompt).
        syncedNip05Ref.current = null;
        console.error("Failed to auto-set NIP-05 for custom domain:", err);
        setNip05Notice({
          tone: "warn",
          text: "Couldn't set your Nostr address automatically. Open your profile settings and save to set it manually.",
        });
      }
    })();
  }, [domain, userPubkey, signer, nostr, profileContext]);

  // Resolve the seller's shareable Nostr address (`<name>@<domain>`) from the
  // live NIP-05 endpoint so what we display is exactly what Nostr clients
  // resolve. Two serving modes, mirroring the endpoint itself:
  //   - Verified custom domain (platform): `?domain=` fallback resolves the
  //     seller from the verified custom_domains row.
  //   - Self-host instance: a bare call resolves the tenant from server config
  //     and the address uses this instance's own host.
  // On the platform without a verified domain the bare call returns an empty
  // `names` map, so nothing is shown — the address simply doesn't exist yet.
  useEffect(() => {
    if (!loaded || !userPubkey) return;
    let cancelled = false;
    (async () => {
      try {
        const verifiedDomain = domain?.verified
          ? domain.domain.toLowerCase().trim()
          : null;
        const url = verifiedDomain
          ? `/api/storefront/nostr-json?domain=${encodeURIComponent(verifiedDomain)}`
          : "/api/storefront/nostr-json";
        const r = await fetch(url);
        if (!r.ok) throw new Error(`nostr.json ${r.status}`);
        const data = (await r.json()) as { names?: Record<string, string> };
        if (cancelled) return;
        const host =
          verifiedDomain ||
          (typeof window !== "undefined" ? window.location.hostname : "");
        // Shared derivation — same helper the storefront footer uses, so the
        // address shown here can never drift from what buyers see.
        setNip05Address(
          nip05AddressFromNames({
            names: data?.names ?? {},
            pubkey: userPubkey,
            host,
          })
        );
      } catch {
        if (!cancelled) setNip05Address(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // nip05Notice flips after the auto-sync publishes a new kind:0 — refetch
    // so the address reflects the freshly cached profile.
  }, [loaded, domain, userPubkey, nip05Notice]);

  const status = domain?.tlsStatus ? STATUS_COPY[domain.tlsStatus] : null;

  const onSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      setVerifyResult(null);
      if (!signer?.sign || !userPubkey) {
        setError("Please sign in first");
        return;
      }
      const cleanDomain = input.trim().toLowerCase();
      if (!cleanDomain) {
        setError("Enter a domain");
        return;
      }
      setBusy(true);
      try {
        const signedEvent = await signer.sign(
          createSellerActionAuthEventTemplate(
            userPubkey,
            "custom-domain-write",
            {
              method: "POST",
              path: "/api/storefront/custom-domain",
              fields: { domain: cleanDomain },
            }
          )
        );
        const r = await fetch("/api/storefront/custom-domain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pubkey: userPubkey,
            domain: cleanDomain,
            signedEvent,
          }),
        });
        const data = await r.json();
        if (!r.ok) {
          setError(data.error || "Failed to submit domain");
          return;
        }
        setInput("");
        await reload();
      } catch (err: any) {
        setError(err?.message || "Failed to submit domain");
      } finally {
        setBusy(false);
      }
    },
    [input, userPubkey, signer, reload]
  );

  const onVerify = useCallback(async () => {
    if (!userPubkey) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/storefront/verify-domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pubkey: userPubkey }),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error || "Verification failed");
        return;
      }
      setVerifyResult(data);
      await reload();
    } catch (err: any) {
      setError(err?.message || "Verification failed");
    } finally {
      setBusy(false);
    }
  }, [userPubkey, reload]);

  const onDisconnect = useCallback(async () => {
    if (!signer?.sign || !userPubkey) return;
    if (!confirm("Disconnect this custom domain?")) return;
    setBusy(true);
    setError(null);
    try {
      const signedEvent = await signer.sign(
        createSellerActionAuthEventTemplate(userPubkey, "custom-domain-write", {
          method: "DELETE",
          path: "/api/storefront/custom-domain",
        })
      );
      const r = await fetch("/api/storefront/custom-domain", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pubkey: userPubkey, signedEvent }),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error || "Failed to disconnect");
        return;
      }
      setDomain(null);
      setVerifyResult(null);
      setNip05Notice(null);
      setNip05Address(null);
      syncedNip05Ref.current = null;
    } catch (err: any) {
      setError(err?.message || "Failed to disconnect");
    } finally {
      setBusy(false);
    }
  }, [signer, userPubkey]);

  const showInstructions = useMemo(() => {
    if (!domain?.instructions) return null;
    if ("vercel" in domain.instructions) {
      return (
        <div className="space-y-4">
          {domain.providerStatus && (
            <p className="text-sm text-gray-700">
              Status: {domain.providerStatus}
              {domain.providerError ? ` — ${domain.providerError}` : ""}
            </p>
          )}
          {domain.instructions.vercel.map((record) => (
            <DnsRow
              key={`${record.type}-${record.host}-${record.value}`}
              instruction={record}
            />
          ))}
        </div>
      );
    }
    const ins = domain.instructions;
    return (
      <div className="space-y-4">
        <div>
          <h4 className="mb-2 text-sm font-semibold text-gray-900">
            Step 1: Verify ownership (TXT record)
          </h4>
          <DnsRow instruction={ins.txt} />
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold text-gray-900">
            Step 2: Point your domain (
            {ins.recommended === "apex"
              ? "A record for root domain"
              : "CNAME for subdomain"}
            )
          </h4>
          {ins.recommended === "apex" ? (
            <DnsRow instruction={ins.apex} />
          ) : (
            <DnsRow instruction={ins.subdomain} />
          )}
          <details className="mt-2 text-sm text-gray-600">
            <summary className="cursor-pointer font-medium">
              Using a {ins.recommended === "apex" ? "subdomain" : "root domain"}{" "}
              instead?
            </summary>
            <div className="mt-2">
              {ins.recommended === "apex" ? (
                <DnsRow instruction={ins.subdomain} />
              ) : (
                <DnsRow instruction={ins.apex} />
              )}
            </div>
          </details>
        </div>
        {ins.replitVerify && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-gray-900">
              Step 3: Replit deployment verification (TXT record)
            </h4>
            <DnsRow instruction={ins.replitVerify} />
          </div>
        )}
        {ins.www && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-gray-900">
              Step {ins.replitVerify ? "4" : "3"}: Make www work too
              (recommended)
            </h4>
            <DnsRow instruction={ins.www} />
          </div>
        )}
        {ins.apex.ips && ins.apex.ips.length > 0 && (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600">
            <p className="font-semibold text-gray-700">
              Deployment IP{ins.apex.ips.length > 1 ? "s" : ""} (for A records)
            </p>
            <p className="mt-1 font-mono break-all text-gray-800">
              {ins.apex.ips.join(", ")}
            </p>
            <p className="mt-1">
              Useful if you&apos;re configuring records ahead of time or your
              DNS provider needs the value separately from the rest of the
              instructions.
            </p>
          </div>
        )}
      </div>
    );
  }, [domain]);

  if (!loaded) {
    return (
      <div className="rounded-xl border border-gray-200 p-6 text-sm text-gray-500">
        Loading custom domain settings…
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-xl border border-gray-200 bg-white p-6">
      <div>
        <h3 className="text-lg font-bold text-gray-900">Custom Domain</h3>
        <p className="mt-1 text-sm text-gray-600">
          Connect your own domain to your storefront. URLs like{" "}
          <code className="rounded bg-gray-100 px-1 py-0.5 text-xs">
            yourdomain.com/listing/...
          </code>{" "}
          will resolve to your stall pages.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {nip05Address && (
        <div className="rounded-lg border border-gray-200 p-4">
          <CopyField label="Your Nostr address (NIP-05)" value={nip05Address} />
          <p className="mt-2 text-xs text-gray-500">
            Share this address so anyone can find and pay you from a Nostr
            client. It verifies against{" "}
            <code className="rounded bg-gray-100 px-1 py-0.5">
              {nip05Address.split("@")[1]}/.well-known/nostr.json
            </code>
            , which this site serves automatically.
          </p>
        </div>
      )}

      {!domain && (
        <form onSubmit={(e) => void onSubmit(e)} className="space-y-3">
          <label className="text-sm font-medium text-gray-700">
            Domain (e.g. <code className="text-xs">creamerydairy.com</code> or{" "}
            <code className="text-xs">shop.creamerydairy.com</code>)
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="yourdomain.com"
              className="min-w-[240px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-hidden"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-gray-900 disabled:opacity-50"
            >
              {busy ? "Submitting…" : "Connect Domain"}
            </button>
          </div>
        </form>
      )}

      {domain && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-base font-semibold text-gray-900">
                {domain.domain}
              </p>
              <p className="text-xs text-gray-500">
                Submitted {formatDateTime(domain.createdAt)}
              </p>
            </div>
            {status && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${status.tone}`}
              >
                {status.label}
              </span>
            )}
          </div>

          {domain.tlsStatus !== "active" && showInstructions}

          {verifyResult && !verifyResult.verified && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">{verifyResult.message}</p>
              <div className="mt-2 space-y-1 text-xs">
                {verifyResult.observed.cname && (
                  <p>
                    Observed CNAME: {verifyResult.observed.cname.join(", ")}
                  </p>
                )}
                {verifyResult.observed.a && (
                  <p>Observed A: {verifyResult.observed.a.join(", ")}</p>
                )}
                {verifyResult.observed.txt && (
                  <p>
                    Observed TXT (_self-sown.{verifyResult.domain}):{" "}
                    {verifyResult.observed.txt.length
                      ? verifyResult.observed.txt.join(", ")
                      : "(none)"}
                  </p>
                )}
              </div>
            </div>
          )}

          {verifyResult?.www?.applicable && !verifyResult.www.resolves && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p className="font-semibold">
                www.{verifyResult.domain} does not point to Self-sown.
              </p>
              <p className="mt-1">
                Buyers typing{" "}
                <code className="rounded bg-red-100 px-1 py-0.5 text-xs">
                  www.{verifyResult.domain}
                </code>{" "}
                will hit a browser error instead of your storefront — the
                www→apex redirect can only run once DNS reaches us. Add a CNAME
                record with host{" "}
                <code className="rounded bg-red-100 px-1 py-0.5 text-xs">
                  www
                </code>{" "}
                pointing to the same deployment target as your apex, and ask
                your admin to attach www.{verifyResult.domain} so its
                certificate is provisioned. If your registrar auto-created a
                &quot;URL forwarding&quot; or parking record for www, delete it
                first — those shadow real records and break HTTPS.
              </p>
              {(verifyResult.www.observed.cname ||
                verifyResult.www.observed.a) && (
                <div className="mt-2 space-y-1 text-xs">
                  {verifyResult.www.observed.cname && (
                    <p>
                      Observed www CNAME:{" "}
                      {verifyResult.www.observed.cname.join(", ")}
                    </p>
                  )}
                  {verifyResult.www.observed.a && (
                    <p>
                      Observed www A: {verifyResult.www.observed.a.join(", ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {verifyResult?.www?.applicable &&
            verifyResult.www.resolves &&
            verifyResult.www.tlsOk === false &&
            verifyResult.www.tlsReason === "certificate" && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-semibold">
                  www.{verifyResult.domain} points to Self-sown, but its
                  certificate isn&apos;t attached yet.
                </p>
                <p className="mt-1">
                  Your www DNS record is correct — the remaining step is on our
                  side: an admin still needs to attach www.{verifyResult.domain}{" "}
                  under Publishing → Domains so its certificate is provisioned.
                  Until then, buyers typing{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">
                    https://www.{verifyResult.domain}
                  </code>{" "}
                  will hit a browser certificate error instead of being
                  redirected to your storefront.
                </p>
              </div>
            )}

          {verifyResult?.www?.applicable &&
            verifyResult.www.resolves &&
            verifyResult.www.tlsOk === false &&
            verifyResult.www.tlsReason === "unreachable" && (
              <div className="rounded-lg border border-gray-300 bg-gray-50 p-3 text-sm text-gray-700">
                <p className="font-semibold">
                  Couldn&apos;t confirm the www.{verifyResult.domain}{" "}
                  certificate just yet.
                </p>
                <p className="mt-1">
                  Your www DNS points to Self-sown, but the check couldn&apos;t
                  connect (timeout or connection refused). This is often just
                  propagation — re-check in a few minutes. If it persists, ask
                  your admin to confirm www.{verifyResult.domain} is attached
                  under Publishing → Domains.
                </p>
              </div>
            )}

          {verifyResult?.www?.applicable &&
            verifyResult.www.resolves &&
            verifyResult.www.tlsOk === true && (
              <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
                www.{verifyResult.domain} is live — it securely redirects to{" "}
                {verifyResult.domain}.
              </div>
            )}

          {verifyResult?.www?.applicable &&
            verifyResult.www.resolves &&
            verifyResult.www.tlsOk === null && (
              <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
                www.{verifyResult.domain} points to Self-sown — it will redirect
                to {verifyResult.domain} once its certificate is attached.
              </div>
            )}

          {domain.tlsStatus === "dns_verified" && (
            <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
              DNS verified! A Self-sown admin will attach your domain to the
              deployment shortly to provision a TLS certificate. This is usually
              done within 24 hours.
              {domain.domainType === "apex" &&
                " Both the apex and www variant are attached so https://www." +
                  domain.domain +
                  " redirects to your storefront."}
            </div>
          )}

          {domain.tlsStatus === "active" && (
            <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
              Your custom domain is live.{" "}
              <a
                href={`https://${domain.domain}`}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Visit your storefront
              </a>
            </div>
          )}

          {nip05Notice && (
            <div
              className={joinClassNames(
                "rounded-lg p-3 text-sm",
                nip05Notice.tone === "success"
                  ? "bg-green-50 text-green-900"
                  : "bg-amber-50 text-amber-900"
              )}
            >
              {nip05Notice.text}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {/* Active domains keep the check available: the response also
                reports whether www.<domain> points at us, which is the only
                way to surface a www dead end after go-live. */}
            <button
              type="button"
              onClick={() => void onVerify()}
              disabled={busy}
              className="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-gray-900 disabled:opacity-50"
            >
              {busy
                ? "Checking…"
                : domain.tlsStatus === "active"
                  ? "Check DNS & www"
                  : "Check DNS"}
            </button>
            <button
              type="button"
              onClick={() => void onDisconnect()}
              disabled={busy}
              className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
