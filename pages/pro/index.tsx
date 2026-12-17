import { useState } from "react";
import { useRouter } from "next/router";
import { Card, CardBody, Button, Image } from "@heroui/react";
import {
  CheckCircleIcon,
  ArrowLongRightIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { BLUEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import ProtectedRoute from "@/components/utility-components/protected-route";
import ProCheckout from "@/components/pro/pro-checkout";
import { useProMembership } from "@/components/utility-components/pro-membership-context";
import {
  FREE_FEATURES,
  PRO_FEATURES,
  WRANGLER_EXTRA_FEATURES,
} from "@/components/pro/plan-features";
import { WRANGLER_LIFETIME_PRICE_USD } from "@/utils/pro/constants";
import { joinClassNames } from "@/utils/class-names";

const ProUpgradePage = () => {
  const router = useRouter();
  const { membership, loading, refresh } = useProMembership();
  const [completion, setCompletion] = useState<
    "paid" | "pending" | "trial" | null
  >(null);

  const handleComplete = (status: "paid" | "pending" | "trial") => {
    setCompletion(status);
    void refresh();
  };

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen flex-col bg-white pt-24">
        <div className="mx-auto w-full max-w-3xl px-4 py-6">
          <Card className="shadow-neo rounded-md border-4 border-black bg-white">
            <CardBody className="p-8">
              <div className="mb-6 flex flex-row items-center justify-center gap-3">
                <Image
                  alt="Self-sown logo"
                  height={50}
                  radius="sm"
                  src="/self-sown-black.png"
                  width={50}
                />
                <h1 className="text-center text-3xl font-bold text-black">
                  Self-sown Herd
                </h1>
              </div>

              {loading ? (
                <div className="flex justify-center py-12">
                  <div className="h-10 w-10 animate-spin rounded-full border-4 border-gray-200 border-t-black" />
                </div>
              ) : completion ? (
                <div className="flex flex-col items-center justify-center rounded-md border-2 border-black bg-green-50 p-8 text-center">
                  <CheckCircleIcon className="mb-4 h-16 w-16 text-green-600" />
                  <h2 className="mb-2 text-2xl font-bold text-black">
                    {completion === "paid"
                      ? "Welcome aboard!"
                      : completion === "trial"
                        ? "Your 30-day free trial is active!"
                        : "Invoice created"}
                  </h2>
                  <p className="mb-6 max-w-md text-sm font-medium text-black">
                    {completion === "paid"
                      ? "Your features are now unlocked. Head to your stall to start customizing."
                      : completion === "trial"
                        ? "All Herd features are unlocked for the next 30 days, with no payment needed yet. We'll remind you to pay for your plan before the trial ends."
                        : "We'll activate your membership as soon as your payment is confirmed. You can keep using your stall in the meantime."}
                  </p>
                  <Button
                    className={BLUEBUTTONCLASSNAMES}
                    onClick={() => void router.push("/settings/stall")}
                  >
                    Go to my stall{" "}
                    <ArrowLongRightIcon className="ml-1 h-5 w-5" />
                  </Button>
                </div>
              ) : membership.isPro ? (
                <div className="bg-primary-yellow flex flex-col items-center justify-center rounded-md border-2 border-black p-8 text-center">
                  <SparklesIcon className="mb-4 h-16 w-16 text-black" />
                  <h2 className="mb-2 text-2xl font-bold text-black">
                    {membership.isLifetime
                      ? "You're a Wrangler member"
                      : "You're a Herd member"}
                  </h2>
                  <p className="mb-6 max-w-md text-sm font-medium text-black">
                    {membership.isLifetime
                      ? "Your Wrangler lifetime access never expires. Manage your account from your settings."
                      : "All Herd features are unlocked. Manage your membership and billing from your account settings."}
                  </p>
                  <div className="flex flex-wrap justify-center gap-3">
                    <Button
                      className={BLUEBUTTONCLASSNAMES}
                      onClick={() => void router.push("/settings/stall")}
                    >
                      Customize My Stall
                    </Button>
                    <Button
                      className="shadow-neo rounded-md border-2 border-black bg-white font-bold text-black"
                      onClick={() => void router.push("/settings/account")}
                    >
                      Manage Membership
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-8 text-center">
                    <h2 className="mb-3 text-2xl font-bold text-black">
                      {membership.isReadOnly || membership.isHidden
                        ? "Re-subscribe to restore Herd"
                        : "Upgrade to unlock everything"}
                    </h2>
                    <p className="font-medium text-black">
                      Advanced stalls, custom domains, email flows with open
                      &amp; click analytics, custom product pages, Shippo
                      shipping labels, and the MCP API.
                    </p>
                    {membership.status === "free" && (
                      <p className="bg-primary-yellow mt-3 inline-block rounded-md border-2 border-black px-3 py-1 text-sm font-bold text-black">
                        Start with a 30-day free trial, no payment required.
                      </p>
                    )}
                  </div>

                  <div className="mb-8 grid gap-4 md:grid-cols-3">
                    <PlanCard
                      title="Free"
                      price="$0"
                      cadence="forever"
                      features={FREE_FEATURES}
                      muted
                    />
                    <PlanCard
                      title="Herd"
                      price="$21"
                      cadence="/mo · or $168/yr"
                      features={PRO_FEATURES}
                    />
                    <PlanCard
                      title="Wrangler"
                      price={`$${WRANGLER_LIFETIME_PRICE_USD.toLocaleString()}`}
                      cadence="one-time · lifetime"
                      features={[
                        "Everything in Herd",
                        ...WRANGLER_EXTRA_FEATURES,
                        "Pay once, never expires",
                        "Early access to new features",
                        "Priority support line",
                      ]}
                    />
                  </div>

                  <ProCheckout onComplete={handleComplete} />
                </>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </ProtectedRoute>
  );
};

function PlanCard({
  title,
  price,
  cadence,
  features,
  muted,
}: {
  title: string;
  price: string;
  cadence: string;
  features: string[];
  muted?: boolean;
}) {
  return (
    <div
      className={joinClassNames(
        "shadow-neo rounded-md border-2 border-black p-5",
        muted ? "bg-white" : "bg-primary-yellow"
      )}
    >
      <h3 className="text-lg font-black text-black">{title}</h3>
      <p className="mb-3">
        <span className="text-3xl font-black text-black">{price}</span>{" "}
        <span className="text-sm font-medium text-zinc-700">{cadence}</span>
      </p>
      <ul className="space-y-2">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-2 text-sm text-black">
            <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
            {f}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default ProUpgradePage;
