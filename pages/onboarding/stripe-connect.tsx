import { useState, useEffect, useContext } from "react";
import { useRouter } from "next/router";
import {
  Card,
  CardBody,
  Button,
  Image,
  Spinner,
  Select,
  SelectItem,
} from "@heroui/react";
import {
  ArrowLeftEndOnRectangleIcon,
  CreditCardIcon,
  ArrowTopRightOnSquareIcon,
  CheckCircleIcon,
} from "@heroicons/react/24/outline";
import {
  BLUEBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import {
  buildMcpRequestProofTemplate,
  buildStripeAccountStatusProof,
  buildStripeCreateAccountProof,
  buildStripeCreateAccountLinkProof,
  buildStripeStandardStartProof,
} from "@/utils/mcp/request-proof";
import { hasPendingImportDraft } from "@/utils/migrations/site-design";
import { STRIPE_CONNECT_COUNTRIES } from "@/utils/stripe/connect-countries";
import OnboardingProgress from "@/components/onboarding/onboarding-progress";
import { markStepDone } from "@/utils/onboarding/storage";

const OnboardingStripeConnect = () => {
  const router = useRouter();
  const { pubkey, signer } = useContext(SignerContext);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupComplete, setSetupComplete] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [country, setCountry] = useState("US");

  const isSuccess =
    router.query.success === "true" ||
    router.query.stripe === "standard-success";
  const isRefresh = router.query.refresh === "true";
  const standardOutcome = router.query.stripe;

  // The Standard OAuth callback lands back here with ?stripe=standard-*.
  useEffect(() => {
    if (standardOutcome === "standard-declined") {
      setError("The Stripe connection was cancelled before it finished.");
    } else if (standardOutcome === "standard-square-connected") {
      setError(
        "Square is already connected. Disconnect Square before connecting Stripe."
      );
    } else if (standardOutcome === "standard-error") {
      setError(
        "Stripe did not finish linking this account. Try Connect Stripe again."
      );
    }
  }, [standardOutcome]);

  useEffect(() => {
    if (isSuccess && pubkey && signer) {
      setIsCheckingStatus(true);
      const checkStatus = async () => {
        try {
          const signedEvent = await signer.sign(
            buildMcpRequestProofTemplate(buildStripeAccountStatusProof(pubkey))
          );
          const res = await fetch("/api/stripe/connect/account-status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pubkey, signedEvent }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.chargesEnabled) {
              setSetupComplete(true);
              markStepDone(pubkey, "payments");
            }
          }
        } catch {
          console.error("Failed to check Stripe status");
        } finally {
          setIsCheckingStatus(false);
        }
      };
      checkStatus();
    }
  }, [isSuccess, pubkey, signer]);

  useEffect(() => {
    if (isRefresh && pubkey && signer) {
      handleSetupStripe();
    }
  }, [isRefresh, pubkey, signer]);

  const handleSetupStripe = async () => {
    if (!pubkey || !signer) return;
    setIsLoading(true);
    setError(null);

    try {
      const createSignedEvent = await signer.sign(
        buildMcpRequestProofTemplate(buildStripeCreateAccountProof(pubkey))
      );

      const createRes = await fetch("/api/stripe/connect/create-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pubkey,
          country,
          signedEvent: createSignedEvent,
        }),
      });

      if (!createRes.ok) {
        const errData = await createRes.json();
        throw new Error(
          errData.error || "Stripe could not create an account for this stall."
        );
      }

      const { accountId } = await createRes.json();

      const linkSignedEvent = await signer.sign(
        buildMcpRequestProofTemplate(
          buildStripeCreateAccountLinkProof({ pubkey, accountId })
        )
      );

      const linkRes = await fetch("/api/stripe/connect/create-account-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
          pubkey,
          signedEvent: linkSignedEvent,
          returnPath: "/onboarding/stripe-connect?success=true",
          refreshPath: "/onboarding/stripe-connect?refresh=true",
        }),
      });

      if (!linkRes.ok) {
        throw new Error("Stripe could not open the account setup page.");
      }

      const { url } = await linkRes.json();
      window.open(url, "_blank");
    } catch (err) {
      console.error("Stripe setup error:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Stripe setup could not start. Check your connection and try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Standard Connect: link an EXISTING Stripe account via OAuth instead of
  // creating a new Express one. The callback lands back here with
  // ?stripe=standard-*.
  const handleConnectExistingStripe = async () => {
    if (!pubkey || !signer) return;
    setIsLoading(true);
    setError(null);

    try {
      const signedEvent = await signer.sign(
        buildMcpRequestProofTemplate(buildStripeStandardStartProof(pubkey))
      );

      const res = await fetch("/api/stripe/connect/standard/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pubkey, signedEvent, ret: "onboarding" }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "Stripe could not start the account connection."
        );
      }

      window.open(data.url, "_blank");
    } catch (err) {
      console.error("Stripe Standard Connect error:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Stripe connection could not start. Check your connection and try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const migrate = router.query.migrate as string | undefined;
  const getFinishDestination = () => {
    if (migrate === "shopify") {
      return "/settings/stall?tab=products&migrate=shopify";
    }
    // A seller with an unsaved imported design draft finishes on the stall
    // editor with that design applied, ready to save.
    if (hasPendingImportDraft()) {
      return "/settings/stall?tab=storefront&importDraft=1";
    }
    // Everyone else lands on their own listings with one next action.
    return "/settings/stall?tab=products&onboarded=1";
  };

  const handleSkip = () => {
    router.push(getFinishDestination());
  };

  const handleFinish = () => {
    router.push(getFinishDestination());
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
            <OnboardingProgress current="payments" />
            <div className="mb-6 text-center">
              <h2 className="mb-3 text-2xl font-bold text-black">
                Accept Card Payments
              </h2>
              <p className="font-medium text-black">
                Connecting Stripe turns on card payments. You can do it later.
              </p>
            </div>

            {isCheckingStatus ? (
              <div className="flex flex-col items-center justify-center py-8">
                <Spinner size="lg" color="primary" />
                <p className="mt-4 text-sm font-medium text-black">
                  Checking your Stripe account status...
                </p>
              </div>
            ) : setupComplete ? (
              <div className="flex flex-col items-center justify-center rounded-md border-2 border-black bg-green-50 p-8">
                <CheckCircleIcon className="mb-4 h-16 w-16 text-green-500" />
                <h3 className="mb-2 text-xl font-bold text-black">
                  Stripe Account Connected!
                </h3>
                <p className="text-center text-sm font-medium text-black">
                  You can now accept credit card payments on all your listings.
                </p>
                <Button
                  className={`${BLUEBUTTONCLASSNAMES} mt-6`}
                  onClick={handleFinish}
                >
                  Continue{" "}
                  <ArrowLeftEndOnRectangleIcon className="ml-1 h-5 w-5" />
                </Button>
              </div>
            ) : (
              <>
                <div className="mb-6 rounded-md border-2 border-black bg-gray-50 p-6">
                  <div className="mb-4 flex items-center gap-3">
                    <CreditCardIcon className="text-primary-green h-8 w-8" />
                    <h3 className="text-lg font-bold text-black">
                      Why connect Stripe?
                    </h3>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-start gap-2">
                      <span className="text-primary-green mt-0.5 font-bold">
                        &bull;
                      </span>
                      <span className="text-sm text-black">
                        Accept Visa, Mastercard, and other major cards
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-primary-green mt-0.5 font-bold">
                        &bull;
                      </span>
                      <span className="text-sm text-black">
                        Get paid directly to your bank account
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-primary-green mt-0.5 font-bold">
                        &bull;
                      </span>
                      <span className="text-sm text-black">
                        Secure payment processing handled by Stripe
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-primary-green mt-0.5 font-bold">
                        &bull;
                      </span>
                      <span className="text-sm text-black">
                        Setup takes just a few minutes
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mb-6">
                  <Select
                    label="Your country"
                    description="This sets your Stripe account's country and can't be changed later. Stripe will ask for the tax and bank details that match it."
                    selectedKeys={[country]}
                    onChange={(e) => setCountry(e.target.value || "US")}
                    classNames={{
                      trigger: "border-2 border-black rounded-md bg-white",
                    }}
                  >
                    {STRIPE_CONNECT_COUNTRIES.map((c) => (
                      <SelectItem key={c.code}>{c.name}</SelectItem>
                    ))}
                  </Select>
                </div>

                {error && (
                  <p className="mb-4 text-center text-sm font-medium text-red-500">
                    {error}
                  </p>
                )}

                <div className="flex flex-col gap-3">
                  <Button
                    className={BLUEBUTTONCLASSNAMES}
                    onClick={() => void handleSetupStripe()}
                    isLoading={isLoading}
                    startContent={
                      !isLoading ? (
                        <ArrowTopRightOnSquareIcon className="h-5 w-5" />
                      ) : undefined
                    }
                  >
                    Set Up Stripe Account
                  </Button>
                  <Button
                    className={WHITEBUTTONCLASSNAMES}
                    onClick={() => void handleConnectExistingStripe()}
                    isDisabled={isLoading}
                  >
                    I Already Have a Stripe Account
                  </Button>
                  <Button
                    className={WHITEBUTTONCLASSNAMES}
                    onClick={handleSkip}
                  >
                    Skip for Now{" "}
                    <ArrowLeftEndOnRectangleIcon className="ml-1 h-5 w-5" />
                  </Button>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
};

export default OnboardingStripeConnect;
