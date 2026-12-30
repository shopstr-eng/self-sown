import { useContext, useEffect, useState } from "react";
import { useRouter } from "next/router";
import type { FarmMapSuggestion } from "@self-sown/domain";
import ClaimSuggestions from "@/components/farm-map/claim-suggestions";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { signedFarmMapFetch } from "@/utils/farm-map/client-auth";

export default function OnboardingFarmMapPage() {
  const router = useRouter();
  const { signer, pubkey } = useContext(SignerContext);
  const [suggestions, setSuggestions] = useState<FarmMapSuggestion[]>([]);

  useEffect(() => {
    if (!signer || !pubkey) return;
    void signedFarmMapFetch(
      signer,
      pubkey,
      "farm-map-claim",
      "/api/map/claim/suggestions",
      "GET"
    ).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json();
      setSuggestions((body.suggestions ?? []).slice(0, 3));
    });
  }, [signer, pubkey]);

  const continueOnboarding = () => {
    const params = new URLSearchParams();
    const plan = router.query.plan as string | undefined;
    const migrate = router.query.migrate as string | undefined;
    if (plan) params.set("plan", plan);
    if (migrate) params.set("migrate", migrate);
    const qs = params.toString();
    void router.push(
      qs ? `/onboarding/first-product?${qs}` : "/onboarding/first-product"
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-white pt-24">
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-6">
        <h1 className="text-2xl font-bold text-black">
          Is your farm already on the farm map?
        </h1>
        <ClaimSuggestions
          suggestions={suggestions}
          heading="Pins that may be your farm"
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={continueOnboarding}
            className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
          >
            None of these
          </button>
          <button
            type="button"
            onClick={continueOnboarding}
            className="rounded-md border-2 border-black bg-white px-4 py-2 text-sm font-semibold"
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
