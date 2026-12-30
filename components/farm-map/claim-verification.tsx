import { useState } from "react";
import type {
  FarmMapClaimMethod,
  FarmMapListingDetail,
} from "@self-sown/domain";

export default function ClaimVerification({
  listing,
  onStart,
  onVerify,
  busy,
  error,
  token,
  claimId,
}: {
  listing: FarmMapListingDetail;
  onStart: (
    method: FarmMapClaimMethod,
    extra?: { note?: string }
  ) => Promise<void>;
  onVerify: (code?: string) => Promise<void>;
  busy: boolean;
  error: string | null;
  token: string | null;
  claimId: string | null;
}) {
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");

  return (
    <div className="space-y-6">
      {listing.email ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-black">Email on the listing</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onStart("email_code")}
            className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
          >
            Send a code
          </button>
          {claimId ? (
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Code</span>
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  className="rounded-md border-2 border-black px-3 py-2"
                  inputMode="numeric"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onVerify(code)}
                className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
              >
                Verify code
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {listing.website ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-black">Website check</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onStart("website_meta")}
            className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
          >
            Get a website token
          </button>
          {token ? (
            <div className="space-y-2 text-sm text-black">
              <p>
                Add this tag to the homepage:{" "}
                <code>{`<meta name="self-sown-verify" content="${token}">`}</code>
              </p>
              <p>
                Or add a DNS TXT record:{" "}
                <code>{`self-sown-verify=${token}`}</code>
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onVerify()}
                  className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
                >
                  Check website
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onStart("dns_txt")}
                  className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
                >
                  Check DNS
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onStart("stall_link")}
                  className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
                >
                  Check stall link
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-black">Manual review</h2>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">Note</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-24 w-full rounded-md border-2 border-black px-3 py-2"
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onStart("manual", { note })}
          className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
        >
          Send for review
        </button>
      </section>
      {error ? (
        <p className="text-sm font-semibold text-red-700">{error}</p>
      ) : null}
    </div>
  );
}
