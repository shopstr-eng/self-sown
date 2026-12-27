import { joinClassNames } from "@/utils/class-names";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@heroui/react";
import type {
  DeletionCategory,
  DeletionReceipt,
  DeletionScope,
} from "@self-sown/domain";
import { DELETION_CATEGORIES, DELETION_NOTICE } from "@self-sown/domain";
import { createDeletionClient } from "@self-sown/nostr";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { RelaysContext } from "@/utils/context/context";
import SignInModal from "@/components/sign-in/SignInModal";
import {
  BLUEBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import { clearIdentitySignInSession } from "@/utils/nostr/nostr-helper-functions";
import { useRouter } from "next/router";

const categories = Object.keys(DELETION_CATEGORIES) as DeletionCategory[];
const requestKey = (pubkey: string) => `self-sown:deletion-request:${pubkey}`;

export default function DataDeletionFlow() {
  const { signer, pubkey, isLoggedIn, isAuthStateResolved, clearSession } =
    useContext(SignerContext);
  const { relayList, readRelayList, writeRelayList } =
    useContext(RelaysContext);
  const router = useRouter();
  const [mode, setMode] = useState<"account" | "data">("data");
  const [selected, setSelected] = useState<DeletionCategory[]>([]);
  const [receipt, setReceipt] = useState<DeletionReceipt | null>(null);
  const [receiptOwner, setReceiptOwner] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [savedRequestAvailable, setSavedRequestAvailable] = useState(false);
  const identityRef = useRef(pubkey);
  const mountedRef = useRef(false);
  const epochRef = useRef(0);
  const busyRef = useRef(false);
  const loadedStatusForRef = useRef("");
  identityRef.current = pubkey;
  const client = useMemo(() => {
    if (!signer) return null;
    return createDeletionClient({
      expectedPubkey: pubkey,
      baseUrl: typeof window === "undefined" ? "" : window.location.origin,
      sign: (event) => {
        if (!pubkey || identityRef.current !== pubkey)
          throw new Error(
            "The signed-in identity changed. Start the request again."
          );
        return signer.sign(event) as never;
      },
      relays: [...new Set([...relayList, ...writeRelayList, ...readRelayList])],
    });
  }, [signer, pubkey, relayList, writeRelayList, readRelayList]);
  const clientRef = useRef(client);
  clientRef.current = client;
  const clientReady = Boolean(client);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      epochRef.current++;
    };
  }, []);

  useEffect(() => {
    epochRef.current++;
    loadedStatusForRef.current = "";
    setMode("data");
    setSelected([]);
    setReceipt(null);
    setReceiptOwner("");
    setAcknowledged(false);
    setError("");
    setFeedback("");
    setSavedRequestAvailable(false);
    setBusy(false);
    busyRef.current = false;
  }, [pubkey]);

  useEffect(() => {
    const statusClient = clientRef.current;
    if (
      !statusClient ||
      !pubkey ||
      typeof window === "undefined" ||
      loadedStatusForRef.current === pubkey
    )
      return;
    const epoch = epochRef.current;
    let active = true;
    loadedStatusForRef.current = pubkey;
    let id: string | null;
    try {
      id = localStorage.getItem(requestKey(pubkey));
    } catch {
      setError(
        "This browser could not read the saved request ID. You can start a new request after checking your browser storage settings."
      );
      return;
    }
    if (!id)
      return () => {
        active = false;
      };
    setSavedRequestAvailable(true);
    setBusy(true);
    busyRef.current = true;
    statusClient
      .status(id)
      .then((next) => {
        if (
          !active ||
          !mountedRef.current ||
          identityRef.current !== pubkey ||
          epochRef.current !== epoch
        )
          return;
        setReceipt(next);
        setReceiptOwner(pubkey);
      })
      .catch(() => {
        if (
          !active ||
          !mountedRef.current ||
          identityRef.current !== pubkey ||
          epochRef.current !== epoch
        )
          return;
        setError(
          "The saved request could not be loaded. You can retry its status when the service is available."
        );
      })
      .finally(() => {
        if (
          active &&
          mountedRef.current &&
          identityRef.current === pubkey &&
          epochRef.current === epoch
        ) {
          setBusy(false);
          busyRef.current = false;
        }
      });
    return () => {
      active = false;
    };
  }, [clientReady, pubkey]);

  const run = async (action: () => Promise<DeletionReceipt>) => {
    if (busyRef.current) return;
    const owner = pubkey;
    const epoch = epochRef.current;
    if (!owner || !mountedRef.current || identityRef.current !== owner) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const next = await action();
      if (
        !mountedRef.current ||
        identityRef.current !== owner ||
        epochRef.current !== epoch
      )
        return;
      setReceipt(next);
      setReceiptOwner(owner);
      localStorage.setItem(requestKey(owner), next.id);
      setSavedRequestAvailable(true);
    } catch (e) {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      ) {
        setError(
          e instanceof Error ? e.message : "The request could not be completed."
        );
      }
    } finally {
      if (
        mountedRef.current &&
        identityRef.current === owner &&
        epochRef.current === epoch
      ) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  };
  const checkSavedStatus = async () => {
    if (!client || !pubkey) return;
    try {
      const owner = pubkey;
      const id = localStorage.getItem(requestKey(owner));
      if (identityRef.current !== owner) return;
      if (id) await run(() => client.status(id));
      else
        setError(
          "No saved request ID is available in this browser. Start a new request to create one."
        );
    } catch {
      setError("Could not read the saved request ID from this browser.");
    }
  };
  const scope: DeletionScope = {
    mode,
    categories: mode === "account" ? categories : selected,
  };
  const downloadReceipt = () => {
    if (!receipt || receiptOwner !== pubkey) return;
    try {
      const blob = new Blob([JSON.stringify(receipt, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `self-sown-deletion-${receipt.id}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback(
        "Receipt download was started. Keep the file somewhere you control."
      );
    } catch {
      setError(
        "Could not start the receipt download. Use Copy receipt if clipboard access is available."
      );
    }
  };
  const copyReceipt = async () => {
    if (!receipt || receiptOwner !== pubkey) return;
    const owner = pubkey;
    try {
      await navigator.clipboard.writeText(JSON.stringify(receipt, null, 2));
      if (mountedRef.current && identityRef.current === owner)
        setFeedback("Receipt and included signed events copied.");
    } catch {
      if (mountedRef.current && identityRef.current === owner)
        setError(
          "Could not copy to clipboard. Use Download receipt and signed events instead."
        );
    }
  };
  const clearSavedRequestId = () => {
    if (!pubkey || !receipt) return;
    try {
      localStorage.removeItem(requestKey(pubkey));
      setSavedRequestAvailable(false);
      setReceipt(null);
      setReceiptOwner("");
      setAcknowledged(false);
      setFeedback(
        "Saved request ID cleared from this browser. The server receipt is unchanged."
      );
    } catch {
      setError("Could not clear the saved request ID from this browser.");
    }
  };
  const clearSignedInSession = async () => {
    if (!pubkey) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      if (!clearIdentitySignInSession(pubkey)) {
        throw new Error(
          "The active identity changed. Sign in again before clearing this session."
        );
      }
      clearSession?.();
      setFeedback(
        "This identity’s sign-in credentials were removed. Wallet, preference, and pending-payment storage was left intact."
      );
      await router.replace("/");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not clear the current sign-in session."
      );
    } finally {
      if (mountedRef.current && identityRef.current === pubkey) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  };
  const changeMode = (value: "data" | "account") => {
    setMode(value);
    setReceipt(null);
    setReceiptOwner("");
    setAcknowledged(false);
    setError("");
    setFeedback("");
  };
  const changeCategorySelection = (next: DeletionCategory[]) => {
    setSelected(next);
    setReceipt(null);
    setReceiptOwner("");
    setAcknowledged(false);
    setError("");
    setFeedback("");
  };
  const startNewRequest = () => {
    if (busy) return;
    setReceipt(null);
    setReceiptOwner("");
    setAcknowledged(false);
    setError("");
    setFeedback("");
  };
  const displayedReceipt = receiptOwner === pubkey ? receipt : null;
  const statusSummary =
    displayedReceipt?.status === "local_removed"
      ? "Self-sown hosted records were removed. Relay requests are still pending."
      : displayedReceipt?.status === "partial"
        ? "Self-sown hosted records were removed. Some relay requests failed or remain pending."
        : displayedReceipt?.status === "completed" &&
            displayedReceipt.templates.length === 0
          ? "Self-sown hosted records were removed. There were no eligible events authored by this identity to request from relays."
          : displayedReceipt?.status === "completed"
            ? "Self-sown hosted records were removed and the listed relays acknowledged requests. This does not prove all copies were erased."
            : "";

  return (
    <div className="bg-earth-cream min-h-screen px-4 pt-24 pb-20">
      <main className="mx-auto w-full max-w-3xl">
        <p className="mb-2 text-sm font-semibold tracking-wide text-zinc-600 uppercase">
          Privacy &amp; account
        </p>
        <h1 className="text-3xl font-bold text-black md:text-4xl">
          Delete account or data
        </h1>
        <p className="mt-3 leading-relaxed text-zinc-700">
          Choose what you want removed from Self-sown. Your Nostr identity and
          external funds remain yours; this request cannot erase copies held by
          independent relays or services.
        </p>
        {!isLoggedIn && isAuthStateResolved && (
          <section className="mt-6 rounded-lg border-2 border-black bg-white p-5">
            <h2 className="font-bold">Sign in with your Nostr identity</h2>
            <p className="mt-1 text-sm text-zinc-600">
              A signed request verifies account ownership. We never ask you to
              paste a private key here. If you need access, use the existing
              account recovery flow.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button
                className={BLUEBUTTONCLASSNAMES}
                onClick={() => setSignInOpen(true)}
              >
                Sign in
              </Button>
              <a
                className={`${WHITEBUTTONCLASSNAMES} inline-flex items-center`}
                href="/auth/recover"
              >
                Recover account
              </a>
            </div>
          </section>
        )}
        <section className="mt-7 space-y-5 rounded-lg border-2 border-black bg-white p-5 md:p-7">
          <fieldset disabled={!isLoggedIn || busy}>
            <legend className="mb-3 text-lg font-bold">Request type</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["data", "account"] as const).map((value) => (
                <label
                  key={value}
                  className={joinClassNames(
                    "cursor-pointer rounded-md border-2 p-4",
                    mode === value
                      ? "bg-earth-cream border-black"
                      : "border-zinc-300 hover:bg-zinc-50 active:bg-zinc-100"
                  )}
                >
                  <input
                    type="radio"
                    name="mode"
                    value={value}
                    checked={mode === value}
                    onChange={() => changeMode(value)}
                    className="mr-2 accent-black"
                  />
                  <strong>
                    {value === "account"
                      ? "Delete my account"
                      : "Delete selected data"}
                  </strong>
                  <span className="mt-1 block text-sm text-zinc-600">
                    {value === "account"
                      ? "Remove eligible Self-sown account data and request relay deletion."
                      : "Keep your account and choose the data categories to remove."}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {mode === "data" && (
            <fieldset disabled={!isLoggedIn || busy}>
              <legend className="mb-3 font-bold">Data to remove</legend>
              <Button
                className={`${WHITEBUTTONCLASSNAMES} mb-3`}
                isDisabled={busy}
                onClick={() => changeCategorySelection(categories)}
              >
                Select all supported data
              </Button>
              <div className="space-y-2">
                {categories.map((category) => (
                  <label
                    key={category}
                    className="flex items-start gap-3 rounded-md border border-zinc-300 p-3"
                  >
                    <input
                      type="checkbox"
                      className="mt-1 accent-black"
                      checked={selected.includes(category)}
                      onChange={(event) =>
                        changeCategorySelection(
                          event.target.checked
                            ? [...selected, category]
                            : selected.filter((item) => item !== category)
                        )
                      }
                    />
                    <span>
                      <strong className="block capitalize">{category}</strong>
                      <span className="text-sm text-zinc-600">
                        {DELETION_CATEGORIES[category]}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="rounded-md border border-zinc-300 bg-[#f7f4ec] p-4">
            <h2 className="font-bold">Before you continue</h2>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-zinc-700">
              {DELETION_NOTICE.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          </div>
          {error && (
            <div
              role="alert"
              className="rounded-md border-2 border-red-800 bg-red-50 p-3 text-sm text-red-900"
            >
              {error}
            </div>
          )}
          {feedback && (
            <p
              role="status"
              className="rounded-md border border-zinc-300 bg-[#f7f4ec] p-3 text-sm"
            >
              {feedback}
            </p>
          )}
          {savedRequestAvailable && !receipt && (
            <Button
              className={WHITEBUTTONCLASSNAMES}
              isDisabled={busy}
              isLoading={busy}
              onClick={() => void checkSavedStatus()}
            >
              Check saved request status
            </Button>
          )}
          {isLoggedIn && !receipt && (
            <Button
              className={BLUEBUTTONCLASSNAMES}
              isDisabled={busy || (mode === "data" && selected.length === 0)}
              isLoading={busy}
              onClick={() => void run(() => client!.prepare(scope))}
            >
              Review deletion
            </Button>
          )}
        </section>
        {displayedReceipt && (
          <section className="mt-6 rounded-lg border-2 border-black bg-white p-5 md:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold">Request review</h2>
              <span className="rounded border border-black px-2 py-1 text-sm">
                {displayedReceipt.status.replace("_", " ")}
              </span>
            </div>
            <p className="mt-2 text-sm text-zinc-600">
              Request {displayedReceipt.id} ·{" "}
              {displayedReceipt.mode === "account"
                ? "Account deletion"
                : "Selected data"}{" "}
              · {displayedReceipt.eventCount} cached events in scope
            </p>
            <p className="mt-2 text-sm text-zinc-600">
              {displayedReceipt.templates.length} own-authored Nostr deletion
              events prepared for signing. Counts describe records in scope, not
              a promise to delete copies authored by other keys. Server-side
              wallet backups and required financial, fulfillment, dispute, or
              legal records may be retained.
            </p>
            {statusSummary && (
              <p className="mt-3 rounded-md border border-zinc-300 bg-[#f7f4ec] p-3 text-sm leading-relaxed">
                {statusSummary}
              </p>
            )}
            <h3 className="mt-5 font-bold">Selected categories</h3>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {displayedReceipt.categories.map((category) => (
                <li key={category}>{DELETION_CATEGORIES[category]}</li>
              ))}
            </ul>
            <h3 className="mt-4 font-bold">Prepared counts</h3>
            <pre className="mt-1 overflow-auto rounded bg-[#f7f4ec] p-3 text-xs">
              {JSON.stringify(displayedReceipt.counts, null, 2)}
            </pre>
            {displayedReceipt.retained.length > 0 && (
              <>
                <h3 className="mt-4 font-bold">May be retained</h3>
                <ul className="list-disc pl-5 text-sm">
                  {displayedReceipt.retained.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </>
            )}
            {displayedReceipt.blockers.length > 0 && (
              <div
                role="alert"
                className="mt-4 rounded border-2 border-amber-700 bg-amber-50 p-3 text-sm"
              >
                <strong>Action needed before account deletion</strong>
                <ul className="mt-1 list-disc pl-5">
                  {displayedReceipt.blockers.map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                </ul>
              </div>
            )}
            {displayedReceipt.relayResults.length > 0 && (
              <div className="mt-4">
                <h3 className="font-bold">Relay acknowledgements</h3>
                {displayedReceipt.relayResults.map((result) => (
                  <p className="text-sm break-all" key={result.relay}>
                    {result.relay}: {result.accepted} accepted, {result.failed}{" "}
                    failed, {result.pending ?? 0} pending
                  </p>
                ))}
                <p className="mt-2 text-sm text-zinc-600">
                  Acceptance is not proof that a relay erased every copy.
                </p>
              </div>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              {displayedReceipt.status === "prepared" ? (
                <>
                  <label className="flex basis-full items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                    />
                    <span>
                      I understand this cannot be undone. I have backed up my
                      Nostr key and exported or secured my wallet funds.
                    </span>
                  </label>
                  <Button
                    className={BLUEBUTTONCLASSNAMES}
                    isDisabled={
                      busy ||
                      !acknowledged ||
                      displayedReceipt.blockers.length > 0
                    }
                    isLoading={busy}
                    onClick={() =>
                      void run(() => client!.execute(displayedReceipt))
                    }
                  >
                    Confirm and delete selected data
                  </Button>
                </>
              ) : (
                <Button
                  className={WHITEBUTTONCLASSNAMES}
                  isDisabled={busy}
                  isLoading={busy}
                  onClick={() =>
                    void run(() => client!.retryRelays(displayedReceipt.id))
                  }
                >
                  Retry relay requests
                </Button>
              )}
              <Button
                className={WHITEBUTTONCLASSNAMES}
                onClick={downloadReceipt}
              >
                Download receipt and signed events
              </Button>
              <Button
                className={WHITEBUTTONCLASSNAMES}
                onClick={() => void copyReceipt()}
              >
                Copy receipt
              </Button>
              <Button
                className={WHITEBUTTONCLASSNAMES}
                isDisabled={busy}
                onClick={startNewRequest}
              >
                Start a new request
              </Button>
            </div>
            {displayedReceipt.mode === "account" &&
              displayedReceipt.status !== "prepared" && (
                <div className="mt-5 border-t border-zinc-300 pt-4">
                  <p className="text-sm text-zinc-600">
                    Save or copy the receipt first. This separate action clears
                    only the active identity’s sign-in material. Preferences,
                    wallet proofs, and pending payment or recovery material are
                    not cleared here.
                  </p>
                  <Button
                    className={`${WHITEBUTTONCLASSNAMES} mt-3`}
                    isDisabled={busy}
                    onClick={() => void clearSignedInSession()}
                  >
                    I saved the receipt — clear this signed-in session
                  </Button>
                </div>
              )}
            {displayedReceipt.status !== "prepared" && (
              <Button
                className={`${WHITEBUTTONCLASSNAMES} mt-3`}
                isDisabled={busy}
                onClick={clearSavedRequestId}
              >
                Clear this account’s saved request ID from this browser
              </Button>
            )}
          </section>
        )}
        <SignInModal
          isOpen={signInOpen}
          onClose={() => setSignInOpen(false)}
          sellerFlow
        />
      </main>
    </div>
  );
}
