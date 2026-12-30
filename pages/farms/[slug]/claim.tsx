import { useContext, useState } from "react";
import Head from "next/head";
import type { GetServerSideProps } from "next";
import type {
  FarmMapClaimMethod,
  FarmMapListingDetail,
} from "@self-sown/domain";
import ClaimVerification from "@/components/farm-map/claim-verification";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { getListingBySlug } from "@/utils/farm-map/queries";
import { signedFarmMapFetch } from "@/utils/farm-map/client-auth";
import { farmMapFixturesEnabled } from "@/utils/farm-map/fixtures";

export const getServerSideProps: GetServerSideProps = async (context) => {
  const slug = String(context.params?.slug ?? "");
  const listing = await getListingBySlug(slug);
  if (!listing) return { notFound: true };
  return {
    props: {
      listing,
      preview: farmMapFixturesEnabled(),
    },
  };
};

export default function ClaimListingPage({
  listing,
  preview,
}: {
  listing: FarmMapListingDetail;
  preview: boolean;
}) {
  const { signer, pubkey, isLoggedIn } = useContext(SignerContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimId, setClaimId] = useState<string | null>(
    preview ? "preview" : null
  );
  const [token, setToken] = useState<string | null>(
    preview ? "preview-token" : null
  );
  const [done, setDone] = useState<string | null>(null);

  const start = async (
    method: FarmMapClaimMethod,
    extra?: { note?: string }
  ) => {
    if (preview && !isLoggedIn) {
      setClaimId("preview");
      setToken("preview-token");
      return;
    }
    if (!signer || !pubkey) {
      window.location.href = `/farms/${listing.slug}/claim`;
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await signedFarmMapFetch(
        signer,
        pubkey,
        "farm-map-claim",
        "/api/map/claims",
        "POST",
        { listingId: listing.id, method, note: extra?.note },
        { listingId: listing.id, method }
      );
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "The claim could not be started.");
        return;
      }
      setClaimId(body.claimId);
      setToken(body.token ?? null);
      if (body.status === "approved") {
        window.location.href = "/settings/map-pin";
      }
      if (body.manual) setDone("Claim sent for review.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async (code?: string) => {
    if (preview && !isLoggedIn) {
      setDone("Pin claimed. Opening map pin settings.");
      return;
    }
    if (!signer || !pubkey || !claimId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await signedFarmMapFetch(
        signer,
        pubkey,
        "farm-map-claim",
        `/api/map/claims/${claimId}/verify`,
        "POST",
        { code }
      );
      const body = await response.json();
      if (!response.ok) {
        setError(
          body.error ||
            "That code doesn't match. Check the email we sent or send a new code."
        );
        return;
      }
      window.location.href = "/settings/map-pin";
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Head>
        <title>Claim this listing</title>
      </Head>
      <div className="bg-earth-cream min-h-screen pt-24 pb-16">
        <div className="mx-auto w-full max-w-2xl space-y-6 px-4">
          <h1 className="text-3xl font-bold text-black">Claim this listing</h1>
          <p className="text-lg font-semibold text-black">{listing.name}</p>
          {listing.claimStatus === "claimed" ? (
            <div className="space-y-3">
              <p>This listing is managed by its owner</p>
              <a href={`/farms/${listing.slug}`} className="underline">
                Report a problem with this listing
              </a>
            </div>
          ) : done ? (
            <p className="font-semibold">{done}</p>
          ) : (
            <ClaimVerification
              listing={listing}
              onStart={start}
              onVerify={verify}
              busy={busy}
              error={error}
              token={token}
              claimId={claimId}
            />
          )}
        </div>
      </div>
    </>
  );
}
