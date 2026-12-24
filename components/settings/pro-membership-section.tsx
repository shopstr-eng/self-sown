import { joinClassNames } from "@/utils/class-names";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  Button,
  Card,
  CardBody,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
} from "@heroui/react";
import {
  ArrowDownTrayIcon,
  ChevronRightIcon,
  InformationCircleIcon,
} from "@heroicons/react/24/outline";
import {
  BLACKBUTTONCLASSNAMES,
  BLUEBUTTONCLASSNAMES,
  WHITEBUTTONCLASSNAMES,
} from "@/utils/STATIC-VARIABLES";
import { useProMembership } from "@/components/utility-components/pro-membership-context";
import ProBadge from "@/components/pro/pro-badge";
import FailureModal from "@/components/utility-components/failure-modal";
import SuccessModal from "@/components/utility-components/success-modal";
import type {
  MembershipView,
  ProBillingHistoryItem,
} from "@/utils/pro/constants";

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function planLabel(membership: MembershipView): string {
  if (membership.isLifetime) return "Wrangler · Lifetime";
  if (membership.term === "yearly") return "Herd · Yearly";
  if (membership.term === "monthly") return "Herd · Monthly";
  return "Herd";
}

function formatMoney(amountCents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: (currency || "usd").toUpperCase(),
    }).format(amountCents / 100);
  } catch {
    return `$${(amountCents / 100).toFixed(2)}`;
  }
}

function formatCoverage(
  start: string | null,
  end: string | null
): string | null {
  const s = start ? new Date(start).getTime() : NaN;
  const e = end ? new Date(end).getTime() : NaN;
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  const opts: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
  };
  const startStr = new Date(s).toLocaleDateString(undefined, opts);
  const endStr = new Date(e).toLocaleDateString(undefined, opts);
  return `${startStr} – ${endStr}`;
}

function termLabel(item: ProBillingHistoryItem): string {
  if (item.lifetime) return "Lifetime";
  if (item.term === "yearly") return "Yearly";
  if (item.term === "monthly") return "Monthly";
  return "—";
}

function methodLabel(method: ProBillingHistoryItem["method"]): string {
  if (method === "stripe") return "Card";
  if (method === "bitcoin") return "Bitcoin";
  if (method === "fiat") return "Manual (fiat)";
  return method;
}

function statusDescription(membership: MembershipView): string {
  const renewal = formatDate(membership.currentPeriodEnd);
  const trialEnd = formatDate(membership.trialEnd);
  const graceUntil = formatDate(membership.graceUntil);
  const readonlyUntil = formatDate(membership.readonlyUntil);

  if (membership.isLifetime) {
    return "Your Wrangler lifetime access never expires. You keep every Herd feature for good, no renewals, no payments.";
  }
  if (membership.isTrialing) {
    return trialEnd
      ? `Your free trial is active until ${trialEnd}.`
      : "Your free trial is active.";
  }
  if (membership.status === "active") {
    if (membership.cancelAtPeriodEnd) {
      return renewal
        ? `Your membership is set to cancel and will end on ${renewal}.`
        : "Your membership is set to cancel at the end of the current period.";
    }
    return renewal
      ? `Your membership renews on ${renewal}.`
      : "Your membership is active.";
  }
  if (membership.status === "grace") {
    return graceUntil
      ? `Your last payment didn't go through. Herd features stay active until ${graceUntil} while we retry.`
      : "Your last payment didn't go through. Update billing to keep Herd features.";
  }
  if (membership.isReadOnly) {
    return readonlyUntil
      ? `Your Herd plan has lapsed. Your shop stays live but locked for editing until ${readonlyUntil}. Re-subscribe to restore Herd.`
      : "Your Herd plan has lapsed. Re-subscribe to restore Herd features.";
  }
  if (membership.isHidden) {
    return "Your Herd plan has lapsed and your Herd content is hidden. Re-subscribe to restore it.";
  }
  return "";
}

const ProMembershipSection = () => {
  const router = useRouter();
  const { membership, loading, cancel, fetchHistory } = useProMembership();

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [successText, setSuccessText] = useState("");
  const [showFailureModal, setShowFailureModal] = useState(false);
  const [failureText, setFailureText] = useState("");

  const [history, setHistory] = useState<ProBillingHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const items = await fetchHistory();
      setHistory(items);
    } catch (error) {
      setHistoryError(
        error instanceof Error
          ? error.message
          : "Couldn't load your billing history."
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [fetchHistory]);

  // Load past charges once the seller has (or had) a paid plan. Free sellers
  // who never subscribed have nothing to show.
  const hasBillingAccount = membership.status !== "free";
  useEffect(() => {
    if (hasBillingAccount) void loadHistory();
  }, [hasBillingAccount, loadHistory]);

  const handleCancel = async () => {
    setIsCancelling(true);
    try {
      await cancel();
      setShowCancelModal(false);
      setSuccessText(
        "Your membership has been canceled. You'll keep your Herd features until the end of the current billing period."
      );
      setShowSuccessModal(true);
    } catch (error) {
      setShowCancelModal(false);
      setFailureText(
        error instanceof Error
          ? error.message
          : "Failed to cancel your membership. Please try again."
      );
      setShowFailureModal(true);
    } finally {
      setIsCancelling(false);
    }
  };

  const renderBody = () => {
    if (loading) {
      return (
        <div
          role="status"
          aria-label="Loading membership"
          className="flex min-h-32 flex-col gap-4 rounded-md border-2 border-gray-200 p-4 motion-safe:animate-pulse sm:flex-row sm:items-center"
        >
          <div className="flex-1 space-y-3">
            <div className="h-6 w-1/3 bg-gray-200" />
            <div className="h-4 w-4/5 bg-gray-100" />
            <div className="h-4 w-1/2 bg-gray-100" />
          </div>
          <div className="h-10 w-32 bg-gray-200" />
        </div>
      );
    }

    // Non-Pro sellers (never subscribed) see an upgrade nudge.
    if (membership.status === "free") {
      return (
        <Card className="shadow-neo rounded-md border-2 border-black bg-white">
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-base font-semibold text-black">
                You&apos;re on the Free plan
              </p>
              <p className="text-sm text-gray-600">
                Upgrade to Herd for advanced storefronts, custom domains, email
                flows with open &amp; click analytics, custom product pages,
                shipping labels, the MCP API, and the in-app AI assistant. Start
                with a 30-day free trial, no payment required, or go Wrangler
                for one-time lifetime access.
              </p>
            </div>
            <Button
              className={`${BLUEBUTTONCLASSNAMES} shrink-0`}
              onClick={() => void router.push("/pro")}
            >
              Upgrade to Herd
            </Button>
          </CardBody>
        </Card>
      );
    }

    const description = statusDescription(membership);
    const canCancel =
      membership.isPro &&
      !membership.isLifetime &&
      membership.billingMethod === "stripe" &&
      !membership.cancelAtPeriodEnd;
    const showResubscribe = membership.isReadOnly || membership.isHidden;

    return (
      <Card className="shadow-neo rounded-md border-2 border-black bg-white">
        <CardBody className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold text-black">
              {planLabel(membership)}
            </span>
            <ProBadge
              variant={
                membership.isLifetime
                  ? "lifetime"
                  : membership.isTrialing
                    ? "trial"
                    : "active"
              }
            />
          </div>

          {description && (
            <p className="text-sm text-gray-700">{description}</p>
          )}

          {membership.billingMethod === "manual" &&
            membership.isPro &&
            !membership.isLifetime && (
              <div className="flex items-start gap-2 text-sm text-gray-600">
                <InformationCircleIcon className="mt-0.5 h-5 w-5 shrink-0" />
                <p>
                  Your membership is paid manually (Bitcoin or fiat). Renew from
                  the plans page before it expires to keep your features.
                </p>
              </div>
            )}

          {membership.billingMethod === "apple" && !membership.isLifetime && (
            <div className="flex items-start gap-2 text-sm text-gray-600">
              <InformationCircleIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <p>
                Your membership is billed by Apple through the Self-sown iPhone
                app. To change or cancel it, open Settings on your iPhone, tap
                your name, then Subscriptions.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            {canCancel && (
              <Button
                color="danger"
                variant="light"
                onClick={() => setShowCancelModal(true)}
              >
                Cancel Membership
              </Button>
            )}
            {membership.isLifetime ? null : showResubscribe ? (
              <Button
                className={BLUEBUTTONCLASSNAMES}
                onClick={() => void router.push("/pro")}
              >
                Re-subscribe
              </Button>
            ) : (
              <Button
                className={WHITEBUTTONCLASSNAMES}
                onClick={() => void router.push("/pro")}
              >
                {membership.billingMethod === "manual"
                  ? "Renew membership"
                  : "View plans"}
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
    );
  };

  const renderHistory = () => {
    if (!hasBillingAccount) return null;

    return (
      <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold text-black">Billing history</h3>
          {!historyLoading && (
            <Button
              size="sm"
              variant="light"
              onClick={() => void loadHistory()}
            >
              Refresh
            </Button>
          )}
        </div>

        <Card className="shadow-neo rounded-md border-2 border-black bg-white">
          <CardBody className="flex flex-col gap-3">
            {historyLoading ? (
              <div
                role="status"
                aria-label="Loading charges"
                className="divide-y divide-gray-200 motion-safe:animate-pulse"
              >
                {[0, 1, 2].map((row) => (
                  <div
                    key={row}
                    className="grid h-10 grid-cols-6 items-center gap-4"
                  >
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="h-4 bg-gray-100" />
                    ))}
                  </div>
                ))}
              </div>
            ) : historyError ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-red-600">{historyError}</p>
                <Button
                  size="sm"
                  className={`${WHITEBUTTONCLASSNAMES} w-fit`}
                  onClick={() => void loadHistory()}
                >
                  Try Again
                </Button>
              </div>
            ) : history.length === 0 ? (
              <p className="text-sm text-gray-600">No charges yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b-2 border-black text-gray-700">
                      <th className="py-2 pr-4 font-semibold">Date</th>
                      <th className="py-2 pr-4 font-semibold">Covers</th>
                      <th className="py-2 pr-4 font-semibold">Amount</th>
                      <th className="py-2 pr-4 font-semibold">Term</th>
                      <th className="py-2 pr-4 font-semibold">Method</th>
                      <th className="py-2 font-semibold">Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr
                        key={`${item.source}-${item.id}`}
                        className={joinClassNames(
                          "relative border-b border-gray-200 last:border-b-0",
                          (item.receiptUrl || item.invoicePdfUrl) &&
                            "cursor-pointer transition-colors focus-within:bg-yellow-50 hover:bg-gray-50 active:bg-yellow-100"
                        )}
                      >
                        <td className="py-2 pr-4 text-black">
                          {formatDate(item.paidAt) ?? "—"}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap text-black">
                          {formatCoverage(
                            item.coverageStart,
                            item.coverageEnd
                          ) ?? "—"}
                        </td>
                        <td className="py-2 pr-4 text-black">
                          {formatMoney(item.amountCents, item.currency)}
                        </td>
                        <td className="py-2 pr-4 text-black">
                          {termLabel(item)}
                        </td>
                        <td className="py-2 pr-4 text-black">
                          {methodLabel(item.method)}
                        </td>
                        <td className="py-2">
                          {item.receiptUrl || item.invoicePdfUrl ? (
                            <div className="flex items-center gap-3">
                              {item.receiptUrl && item.invoicePdfUrl && (
                                <a
                                  href={item.invoicePdfUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="relative z-10 inline-flex items-center gap-1 underline"
                                >
                                  <ArrowDownTrayIcon className="size-4" />
                                  PDF
                                </a>
                              )}
                              <a
                                href={
                                  item.receiptUrl ||
                                  item.invoicePdfUrl ||
                                  undefined
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open ${item.receiptUrl ? "receipt" : "invoice PDF"} for ${formatDate(item.paidAt)}`}
                                className="ml-auto after:absolute after:inset-0"
                              >
                                <ChevronRightIcon
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              </a>
                            </div>
                          ) : (
                            <span className="text-gray-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    );
  };

  return (
    <div className="mb-8">
      <h2 className="mb-4 text-2xl font-bold">Membership</h2>

      {renderBody()}

      {!loading && renderHistory()}

      {/* Cancel confirmation modal */}
      <Modal
        backdrop="blur"
        isOpen={showCancelModal}
        onClose={() => {
          if (!isCancelling) setShowCancelModal(false);
        }}
        classNames={{
          body: "py-6 bg-white",
          backdrop: "bg-black/50 backdrop-opacity-60",
          header: "border-b-3 border-black bg-white rounded-t-xl",
          footer: "border-t-3 border-black bg-white rounded-b-xl",
          base: "border-3 border-black rounded-xl",
          closeButton: "hover:bg-gray-100 active:bg-gray-200",
        }}
        scrollBehavior={"outside"}
        size="2xl"
      >
        <ModalContent>
          <ModalHeader className="flex flex-col gap-1 font-bold text-black">
            Cancel Herd membership?
          </ModalHeader>
          <ModalBody className="text-black">
            <p>
              Your Herd features will stay active until the end of your current
              billing period
              {formatDate(membership.currentPeriodEnd)
                ? ` (${formatDate(membership.currentPeriodEnd)})`
                : ""}
              . After that, your shop will revert to the Free plan. You can
              re-subscribe at any time.
            </p>
          </ModalBody>
          <ModalFooter>
            <Button
              className={WHITEBUTTONCLASSNAMES}
              onClick={() => setShowCancelModal(false)}
              isDisabled={isCancelling}
            >
              Keep Membership
            </Button>
            <Button
              className={BLACKBUTTONCLASSNAMES}
              onClick={() => void handleCancel()}
              isLoading={isCancelling}
            >
              {isCancelling ? "Canceling…" : "Cancel Membership"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <SuccessModal
        bodyText={successText}
        isOpen={showSuccessModal}
        onClose={() => setShowSuccessModal(false)}
      />
      <FailureModal
        bodyText={failureText}
        isOpen={showFailureModal}
        onClose={() => setShowFailureModal(false)}
      />
    </div>
  );
};

export default ProMembershipSection;
