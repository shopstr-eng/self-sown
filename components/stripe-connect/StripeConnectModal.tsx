import {
  ArrowTopRightOnSquareIcon,
  CreditCardIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { useState, useContext } from "react";
import type React from "react";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  Select,
  SelectItem,
} from "@heroui/react";
import {
  BLUEBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import { STRIPE_CONNECT_COUNTRIES } from "@/utils/stripe/connect-countries";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import {
  buildMcpRequestProofTemplate,
  buildStripeCreateAccountProof,
  buildStripeCreateAccountLinkProof,
  buildStripeStandardStartProof,
} from "@/utils/mcp/request-proof";

interface StripeConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  pubkey: string;
  returnPath?: string;
  refreshPath?: string;
}

const StripeConnectModal: React.FC<StripeConnectModalProps> = ({
  isOpen,
  onClose,
  pubkey,
  returnPath,
  refreshPath,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [country, setCountry] = useState("US");
  const { signer } = useContext(SignerContext);

  const handleSetupStripe = async () => {
    if (!signer || !signer.sign) {
      setError("No signer available. Please log in first.");
      return;
    }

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
          returnPath:
            returnPath || "/settings/stall?tab=storefront&stripe=success",
          refreshPath:
            refreshPath || "/settings/stall?tab=storefront&stripe=refresh",
        }),
      });

      if (!linkRes.ok) {
        throw new Error("Stripe could not open the account setup page.");
      }

      const { url } = await linkRes.json();
      window.open(url, "_blank");
      onClose();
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
  // creating a new Express one. The callback lands on /settings/payments
  // with ?stripe=standard-*.
  const handleConnectExistingStripe = async () => {
    if (!signer || !signer.sign) {
      setError("No signer available. Please log in first.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const signedEvent = await signer.sign(
        buildMcpRequestProofTemplate(buildStripeStandardStartProof(pubkey))
      );

      const res = await fetch("/api/stripe/connect/standard/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pubkey, signedEvent }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "Stripe could not start the account connection."
        );
      }

      window.open(data.url, "_blank");
      onClose();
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

  return (
    <Modal
      backdrop="blur"
      isOpen={isOpen}
      onClose={onClose}
      classNames={{
        wrapper: "shadow-neo",
        base: "border-2 border-black rounded-md",
        backdrop: "bg-black/20 backdrop-blur-xs",
        header: "border-b-2 border-black bg-white rounded-t-md text-black",
        body: "py-6 bg-white",
        footer: "border-t-2 border-black bg-white rounded-b-md",
        closeButton:
          "hover:bg-gray-200 active:bg-gray-300 rounded-md text-black",
      }}
      isDismissable={true}
      scrollBehavior="normal"
      placement="center"
      size="lg"
    >
      <ModalContent>
        <ModalHeader className="flex items-center gap-2 text-black">
          <span aria-hidden="true" className="text-2xl leading-none">
            <CreditCardIcon
              aria-hidden="true"
              className="inline h-[1em] w-[1em] align-[-0.125em]"
            />
          </span>
          <span>Set Up Stripe Payments</span>
        </ModalHeader>
        <ModalBody className="text-black">
          <p className="text-base font-medium">
            Quick setup: we&apos;ll create a new Stripe account for you so you
            can accept credit card payments from buyers on Self-sown.
          </p>
          <div className="mt-3">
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
          <div className="mt-3 space-y-2">
            <div className="flex items-start gap-2">
              <span className="text-primary-green mt-0.5 text-lg font-bold">
                1.
              </span>
              <span className="text-sm">
                Click &quot;Set Up Stripe&quot; to create your connected account
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-primary-green mt-0.5 text-lg font-bold">
                2.
              </span>
              <span className="text-sm">
                Complete Stripe&apos;s verification process (takes a few
                minutes)
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-primary-green mt-0.5 text-lg font-bold">
                3.
              </span>
              <span className="text-sm">
                Start accepting card payments on all your listings
              </span>
            </div>
          </div>
          <div className="mt-4 border-t-2 border-black pt-4">
            <p className="mb-2 text-sm font-medium">
              Already have a Stripe account?
            </p>
            <Button
              className={WHITEBUTTONCLASSNAMES}
              onClick={() => void handleConnectExistingStripe()}
              isDisabled={isLoading}
            >
              Connect Existing Account
            </Button>
            <p className="mt-2 text-xs font-medium text-gray-600">
              Links your existing Stripe account instead of creating a new one.
              You keep your full Stripe Dashboard.
            </p>
          </div>
          {error && (
            <p className="mt-2 text-sm font-medium text-red-500">{error}</p>
          )}
        </ModalBody>
        <ModalFooter className="flex gap-2">
          <Button
            className={WHITEBUTTONCLASSNAMES}
            onClick={onClose}
            startContent={
              <span aria-hidden="true" className="text-sm leading-none">
                <XMarkIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />
              </span>
            }
          >
            Skip for Now
          </Button>
          <Button
            className={BLUEBUTTONCLASSNAMES}
            onClick={() => void handleSetupStripe()}
            isLoading={isLoading}
            startContent={
              !isLoading ? (
                <span aria-hidden="true" className="text-sm leading-none">
                  <ArrowTopRightOnSquareIcon
                    aria-hidden="true"
                    className="inline h-[1em] w-[1em] align-[-0.125em]"
                  />
                </span>
              ) : undefined
            }
          >
            Set Up Stripe
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

export default StripeConnectModal;
