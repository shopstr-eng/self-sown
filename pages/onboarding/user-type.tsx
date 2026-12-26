import {
  ArrowRightIcon,
  ShoppingBagIcon,
  UserIcon,
} from "@heroicons/react/24/outline";
import {
  useSellerSource,
  finishRole,
} from "@/components/analytics/seller-source";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { useState, useEffect, useContext } from "react";
import { useRouter } from "next/router";
import { Card, CardBody, Button, Image } from "@heroui/react";
import { BLUEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { joinClassNames } from "@/utils/class-names";

const UserTypeSelection = () => {
  const router = useRouter();
  const discovery = useSellerSource();
  const { pubkey } = useContext(SignerContext);
  const preselect = router.query.preselect as string | undefined;
  const [selectedType, setSelectedType] = useState<"seller" | "buyer" | null>(
    preselect === "seller" ? "seller" : null
  );

  const migrate = router.query.migrate as string | undefined;
  const migrateSuffix = migrate
    ? `&migrate=${encodeURIComponent(migrate)}`
    : "";
  const plan = router.query.plan as string | undefined;
  const planSuffix = plan ? `&plan=${encodeURIComponent(plan)}` : "";

  useEffect(() => {
    if (!router.isReady) return;
    // Sign-ups started on a seller's custom stall / domain are always buyers and
    // skip the role step. The sign-in modal leaves a timestamped marker for the
    // paths that can't route directly (Create New Account, OAuth) before landing
    // here. Consume it once; ignore a stale marker from an abandoned/cancelled
    // sign-up so it can't force an unrelated later visit into the buyer flow.
    if (typeof window !== "undefined") {
      const BUYER_ONLY_SIGNUP_TTL_MS = 30 * 60 * 1000; // 30 minutes
      const marker = localStorage.getItem("buyerOnlySignup");
      if (marker) {
        localStorage.removeItem("buyerOnlySignup");
        const markedAt = Number(marker);
        if (
          Number.isFinite(markedAt) &&
          Date.now() - markedAt < BUYER_ONLY_SIGNUP_TTL_MS
        ) {
          finishRole(pubkey, false, "");
          router.replace("/onboarding/market-profile?type=buyer");
          return;
        }
      }
    }
    // Sellers coming through the Shopify migration funnel already have an
    // implicit role — skip this step entirely. The plan step only appears
    // when a plan deep-link pre-selected one; otherwise Free is the default
    // and upgrading happens later from settings.
    if (migrate === "shopify") {
      router.replace(
        plan
          ? `/onboarding/choose-plan?type=seller&migrate=shopify${planSuffix}`
          : "/onboarding/market-profile?type=seller&migrate=shopify"
      );
      return;
    }
    if (preselect === "seller") {
      setSelectedType("seller");
    }
  }, [preselect, migrate, router]);

  const handleNext = () => {
    finishRole(pubkey, selectedType === "seller", discovery.source);
    if (selectedType === "seller") {
      // Skip the pre-value plan step unless a plan deep-link pre-selected
      // one — Free needs no decision, and paid upgrades happen later from
      // settings. Asking for a plan before the stall exists is a measured
      // drop-off point.
      router.push(
        plan
          ? `/onboarding/choose-plan?type=seller${planSuffix}${migrateSuffix}`
          : `/onboarding/market-profile?type=seller${migrateSuffix}`
      );
    } else if (selectedType === "buyer") {
      router.push(`/onboarding/market-profile?type=buyer${migrateSuffix}`);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-white pt-24">
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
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
                Self-sown
              </h1>
            </div>
            <div className="mb-8 text-center">
              <h2 className="mb-3 text-2xl font-bold text-black">
                Step 2: Choose Your Role
              </h2>
              <p className="font-medium text-black">
                Are you here to buy or sell products?
              </p>
            </div>

            <div className="mb-8 flex flex-col gap-4 md:flex-row">
              <button
                onClick={() => setSelectedType("buyer")}
                className={joinClassNames(
                  "flex flex-1 flex-col items-center justify-center rounded-md border-4 border-black p-8 transition-all",
                  selectedType === "buyer"
                    ? "bg-primary-yellow shadow-neo -translate-y-1 transform"
                    : "bg-white hover:bg-gray-50"
                )}
              >
                <span aria-hidden="true" className="mb-4 text-4xl leading-none">
                  <UserIcon
                    aria-hidden="true"
                    className="inline h-[1em] w-[1em] align-[-0.125em]"
                  />
                </span>
                <h3 className="mb-3 text-xl font-bold text-black">Shopper</h3>
                <p className="text-center text-sm font-medium text-black">
                  Browse and purchase products from local sellers
                </p>
              </button>

              <button
                onClick={() => setSelectedType("seller")}
                className={joinClassNames(
                  "flex flex-1 flex-col items-center justify-center rounded-md border-4 border-black p-8 transition-all",
                  selectedType === "seller"
                    ? "bg-primary-yellow shadow-neo -translate-y-1 transform"
                    : "bg-white hover:bg-gray-50"
                )}
              >
                <span aria-hidden="true" className="mb-4 text-4xl leading-none">
                  <ShoppingBagIcon
                    aria-hidden="true"
                    className="inline h-[1em] w-[1em] align-[-0.125em]"
                  />
                </span>
                <h3 className="mb-3 text-xl font-bold text-black">Vendor</h3>
                <p className="text-center text-sm font-medium text-black">
                  List and sell your products to buyers
                </p>
              </button>
            </div>

            {selectedType === "seller" && discovery.field}
            <div className="flex justify-center">
              <Button
                className={BLUEBUTTONCLASSNAMES}
                onClick={handleNext}
                isDisabled={!selectedType}
              >
                Next{" "}
                <span aria-hidden="true" className="ml-1 text-lg leading-none">
                  <ArrowRightIcon
                    aria-hidden="true"
                    className="inline h-[1em] w-[1em] align-[-0.125em]"
                  />
                </span>
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};

export default UserTypeSelection;
