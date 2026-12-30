import { useContext, useState } from "react";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { createSellerActionAuthEventTemplate } from "@self-sown/nostr";

type Queue = {
  requests: Array<{
    id: string;
    contact_email: string;
    payload: { name?: string };
  }>;
  claims: Array<{ id: string; listing_id: string; method: string }>;
  disputes: Array<{ id: string; listing_id: string }>;
  removals: Array<{ id: string; listing_id: string; requester_email: string }>;
  batches: Array<{
    id: string;
    source: string;
    record_count: number;
    status: string;
  }>;
};

export default function FarmMapModeration() {
  const { signer, pubkey } = useContext(SignerContext);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signAdmin = async (
    action: string,
    path: string,
    fields?: Record<string, string>
  ) => {
    if (!signer || !pubkey) throw new Error("Sign in as an admin first.");
    return signer.sign(
      createSellerActionAuthEventTemplate(pubkey, action as never, {
        method: "POST",
        path,
        fields,
      })
    );
  };

  const load = async () => {
    setError(null);
    try {
      const signedEvent = await signAdmin(
        "admin-farm-map-queue",
        "/api/admin/farm-map/queue"
      );
      const response = await fetch("/api/admin/farm-map/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signedEvent }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "The farm map queue could not be loaded.");
        return;
      }
      setQueue(body);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The farm map queue could not be loaded."
      );
    }
  };

  const decide = async (
    path: string,
    actionName: string,
    action: "approve" | "reject"
  ) => {
    const signedEvent = await signAdmin(actionName, path, { action });
    await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signedEvent, action }),
    });
    await load();
  };

  return (
    <section className="mt-10 rounded-md border-2 border-black bg-white p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-black">Farm map</h2>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-md border-2 border-black bg-white px-3 py-2 text-sm font-semibold"
        >
          Load queue
        </button>
      </div>
      {error ? (
        <p className="text-sm font-semibold text-red-700">{error}</p>
      ) : null}
      {queue ? (
        <div className="space-y-6 text-sm">
          <div>
            <h3 className="font-bold">Listing requests</h3>
            {queue.requests.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span>
                  {item.payload?.name || "Listing"} {item.contact_email}
                </span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      void decide(
                        `/api/admin/farm-map/requests/${item.id}`,
                        "admin-farm-map-request-approve",
                        "approve"
                      )
                    }
                  >
                    Approve request
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      void decide(
                        `/api/admin/farm-map/requests/${item.id}`,
                        "admin-farm-map-request-reject",
                        "reject"
                      )
                    }
                  >
                    Reject request
                  </button>
                </span>
              </div>
            ))}
          </div>
          <div>
            <h3 className="font-bold">Claims needing review</h3>
            {queue.claims.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span>
                  {item.method} {item.listing_id}
                </span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      void decide(
                        `/api/admin/farm-map/claims/${item.id}`,
                        "admin-farm-map-claim-approve",
                        "approve"
                      )
                    }
                  >
                    Approve claim
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      void decide(
                        `/api/admin/farm-map/claims/${item.id}`,
                        "admin-farm-map-claim-reject",
                        "reject"
                      )
                    }
                  >
                    Reject claim
                  </button>
                </span>
              </div>
            ))}
          </div>
          <div>
            <h3 className="font-bold">Removal requests</h3>
            {queue.removals.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span>{item.requester_email}</span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      void decide(
                        `/api/admin/farm-map/removals/${item.id}`,
                        "admin-farm-map-removal-approve",
                        "approve"
                      )
                    }
                  >
                    Approve removal
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      void decide(
                        `/api/admin/farm-map/removals/${item.id}`,
                        "admin-farm-map-removal-reject",
                        "reject"
                      )
                    }
                  >
                    Reject removal
                  </button>
                </span>
              </div>
            ))}
          </div>
          <div>
            <h3 className="font-bold">Import batches</h3>
            {queue.batches.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span>
                  {item.source} {item.record_count} {item.status}
                </span>
                {item.status === "staged" ? (
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className="underline"
                      onClick={() =>
                        void decide(
                          `/api/admin/farm-map/batches/${item.id}`,
                          "admin-farm-map-batch-approve",
                          "approve"
                        )
                      }
                    >
                      Approve import
                    </button>
                    <button
                      type="button"
                      className="underline"
                      onClick={() =>
                        void decide(
                          `/api/admin/farm-map/batches/${item.id}`,
                          "admin-farm-map-batch-reject",
                          "reject"
                        )
                      }
                    >
                      Reject import
                    </button>
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
