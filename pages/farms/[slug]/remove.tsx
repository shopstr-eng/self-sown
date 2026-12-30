import { useState } from "react";
import Head from "next/head";
import type { GetServerSideProps } from "next";
import { getListingBySlug } from "@/utils/farm-map/queries";

export const getServerSideProps: GetServerSideProps = async (context) => {
  const slug = String(context.params?.slug ?? "");
  const listing = await getListingBySlug(slug);
  if (!listing) return { notFound: true };
  return { props: { slug, name: listing.name } };
};

export default function RemoveListingPage({
  slug,
  name,
}: {
  slug: string;
  name: string;
}) {
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const response = await fetch(`/api/map/listings/${slug}/removal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, reason }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "The removal request could not be saved.");
      return;
    }
    setMessage(body.message);
  };

  return (
    <>
      <Head>
        <title>Request removal</title>
      </Head>
      <div className="bg-earth-cream min-h-screen pt-24 pb-16">
        <div className="mx-auto w-full max-w-xl space-y-4 px-4">
          <h1 className="text-3xl font-bold text-black">Request removal</h1>
          <p className="font-semibold">{name}</p>
          {message ? (
            <p>{message}</p>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Email</span>
                <input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-md border-2 border-black px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Reason</span>
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  className="min-h-24 w-full rounded-md border-2 border-black px-3 py-2"
                />
              </label>
              <button
                type="button"
                onClick={() => void submit()}
                className="rounded-md border-2 border-black bg-black px-4 py-2 text-sm font-semibold text-white"
              >
                Send removal request
              </button>
              {error ? (
                <p className="text-sm font-semibold text-red-700">{error}</p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  );
}
