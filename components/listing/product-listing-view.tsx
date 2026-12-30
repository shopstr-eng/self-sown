import { useState, useEffect, useRef, useContext } from "react";
import { useRouter } from "next/router";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  Dropdown,
  DropdownTrigger,
  DropdownMenu,
  DropdownItem,
  Button,
} from "@heroui/react";
import { XCircleIcon, EllipsisVerticalIcon } from "@heroicons/react/24/outline";
import { BLUEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { ProductData } from "@/utils/parsers/product-parser-functions";
import CheckoutCard from "@/components/utility-components/checkout-card";
import ZapsnagButton from "@/components/ZapsnagButton";
import {
  RawEventModal,
  EventIdModal,
} from "@/components/utility-components/modals/event-modals";
import ProductPageRenderer from "@/components/storefront/product-page-renderer";
import FormattedText from "@/components/storefront/formatted-text";
import SelfSownSpinner from "@/components/utility-components/ss-spinner";
import { NostrEvent } from "@/utils/types/types";
import SellerFollowButton from "@/components/utility-components/seller-follow-button";
import { ProfileMapContext } from "@/utils/context/context";
import { isDeletedNostrProfile } from "@/utils/profile-display";

interface ProductListingViewProps {
  productData: ProductData | undefined;
  rawEvent: NostrEvent | undefined;
  isZapsnag: boolean;
  isListingNotFound?: boolean;
  sellerAccountDeleted?: boolean;
  // Top padding to clear the fixed nav. The standalone listing page uses the
  // global navbar (pt-20); embedded in a storefront chrome it should match that
  // chrome's nav height (e.g. pt-14).
  topPaddingClass?: string;
}

// The full product experience — CheckoutCard plus the customizable
// ProductPageRenderer sections, with all payment state, post-payment redirect,
// and zapsnag/raw-event handling. Rendered both by the standalone listing page
// and by a storefront root that serves a product as its landing page.
export default function ProductListingView({
  productData,
  rawEvent,
  isZapsnag,
  isListingNotFound = false,
  sellerAccountDeleted: sellerAccountDeletedProp = false,
  topPaddingClass = "pt-20",
}: ProductListingViewProps) {
  const router = useRouter();
  // Keep the latest router in a ref so the post-payment redirect can fire
  // without listing `router` as an effect dependency (its identity churns on
  // every render, which previously re-armed the timer and looped the GIF).
  const routerRef = useRef(router);
  routerRef.current = router;
  // Guards the redirect so it is scheduled exactly once, immune to re-renders.
  const redirectScheduledRef = useRef(false);

  const [showRawEventModal, setShowRawEventModal] = useState(false);
  const [showEventIdModal, setShowEventIdModal] = useState(false);

  const [fiatOrderIsPlaced, setFiatOrderIsPlaced] = useState(false);
  const [fiatOrderFailed, setFiatOrderFailed] = useState(false);
  const [invoiceIsPaid, setInvoiceIsPaid] = useState(false);
  const [invoiceGenerationFailed, setInvoiceGenerationFailed] = useState(false);
  const [cashuPaymentSent, setCashuPaymentSent] = useState(false);
  const [cashuPaymentFailed, setCashuPaymentFailed] = useState(false);

  // Once payment lands, let the inline confirmation render briefly and then
  // push straight to the order summary (or storefront confirmation if the
  // listing was opened from a custom storefront). Avoids the prior friction
  // of a "click X to dismiss" success modal.
  useEffect(() => {
    if (!fiatOrderIsPlaced && !invoiceIsPaid && !cashuPaymentSent) return;
    if (redirectScheduledRef.current) return;
    redirectScheduledRef.current = true;
    const timer = setTimeout(() => {
      setFiatOrderIsPlaced(false);
      setInvoiceIsPaid(false);
      setCashuPaymentSent(false);
      const sfSlug =
        typeof window !== "undefined"
          ? sessionStorage.getItem("sf_shop_slug")
          : null;
      const sfPk =
        typeof window !== "undefined"
          ? sessionStorage.getItem("sf_seller_pubkey")
          : null;
      if (sfPk && sfSlug) {
        routerRef.current.push(`/stall/${sfSlug}/order-confirmation`);
      } else {
        routerRef.current.push("/order-summary");
      }
    }, 2100);
    return () => clearTimeout(timer);
  }, [fiatOrderIsPlaced, invoiceIsPaid, cashuPaymentSent]);

  const sellerPubkey = productData?.pubkey || "";
  const profileContext = useContext(ProfileMapContext);
  const sellerAccountDeleted =
    sellerAccountDeletedProp ||
    isDeletedNostrProfile(
      profileContext.profileData.get(sellerPubkey)?.content
    );

  return (
    <>
      <div
        className={`flex h-full min-h-screen flex-col bg-white pb-28 lg:pb-0 ${topPaddingClass}`}
      >
        {productData ? (
          <>
            <div className="mx-auto flex w-full max-w-6xl justify-end px-6 pt-4">
              {sellerAccountDeleted ? null : (
                <SellerFollowButton
                  sellerPubkey={sellerPubkey}
                  tone="secondary"
                />
              )}
            </div>
            {sellerAccountDeleted ? (
              <p className="mx-auto w-full max-w-6xl px-6 pb-2 text-sm text-black">
                This seller&apos;s account is no longer available.
              </p>
            ) : null}
            {isZapsnag ? (
              <div className="mx-auto w-full max-w-2xl p-6">
                <div className="overflow-hidden rounded-xl bg-white shadow-lg">
                  <img
                    src={productData.images[0]}
                    className="h-96 w-full object-cover"
                  />
                  <div className="p-6">
                    <div className="justify-dark mb-2 flex items-start">
                      <h1 className="text-2xl font-bold text-black">
                        {productData.title}
                      </h1>
                      {rawEvent && (
                        <Dropdown>
                          <DropdownTrigger>
                            <Button isIconOnly variant="light" size="sm">
                              <EllipsisVerticalIcon className="h-6 w-6 text-gray-500" />
                            </Button>
                          </DropdownTrigger>
                          <DropdownMenu aria-label="Event Actions">
                            <DropdownItem
                              key="view-raw"
                              onPress={() => setShowRawEventModal(true)}
                            >
                              View Raw Event
                            </DropdownItem>
                            <DropdownItem
                              key="view-id"
                              onPress={() => setShowEventIdModal(true)}
                            >
                              View Event ID
                            </DropdownItem>
                          </DropdownMenu>
                        </Dropdown>
                      )}
                    </div>
                    <FormattedText
                      as="p"
                      text={productData.summary || ""}
                      className="mb-6 whitespace-pre-wrap text-gray-600"
                    />
                    {sellerAccountDeleted ? null : (
                      <ZapsnagButton product={productData} />
                    )}
                  </div>
                </div>

                {/* Raw Event Modal */}
                <RawEventModal
                  isOpen={showRawEventModal}
                  onClose={() => setShowRawEventModal(false)}
                  rawEvent={rawEvent}
                />

                {/* Event ID Modal */}
                <EventIdModal
                  isOpen={showEventIdModal}
                  onClose={() => setShowEventIdModal(false)}
                  rawEvent={rawEvent}
                />
              </div>
            ) : (
              <>
                <CheckoutCard
                  key={productData.id}
                  productData={productData}
                  setFiatOrderIsPlaced={setFiatOrderIsPlaced}
                  setFiatOrderFailed={setFiatOrderFailed}
                  setInvoiceIsPaid={setInvoiceIsPaid}
                  setInvoiceGenerationFailed={setInvoiceGenerationFailed}
                  setCashuPaymentSent={setCashuPaymentSent}
                  setCashuPaymentFailed={setCashuPaymentFailed}
                  rawEvent={rawEvent}
                  sellerAccountDeleted={sellerAccountDeleted}
                />
                <ProductPageRenderer
                  product={productData}
                  sellerPubkey={sellerPubkey}
                />
              </>
            )}
          </>
        ) : isListingNotFound ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center px-4">
            <div className="shadow-neo w-full max-w-2xl rounded-md border-2 border-black bg-white px-8 pt-8 pb-8 text-center">
              <h1 className="mb-2 text-5xl font-bold text-black">404</h1>
              <h2 className="mb-6 text-2xl font-medium text-black md:text-3xl">
                Listing Not Found
              </h2>
              <p className="mb-8 text-black">
                This listing doesn&apos;t exist, hasn&apos;t synced yet, or is
                no longer available from your current data sources.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-4">
                <Button
                  className={BLUEBUTTONCLASSNAMES}
                  onPress={() => router.back()}
                >
                  Go Back
                </Button>
                <Button
                  className={BLUEBUTTONCLASSNAMES}
                  onPress={() => void router.push("/marketplace")}
                >
                  View Marketplace
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[60vh] items-center justify-center">
            <SelfSownSpinner />
          </div>
        )}
        {invoiceGenerationFailed ? (
          <>
            <Modal
              backdrop="blur"
              isOpen={invoiceGenerationFailed}
              onClose={() => setInvoiceGenerationFailed(false)}
              classNames={{
                body: "py-6 bg-white",
                backdrop: "bg-black/50 backdrop-opacity-60",
                header: "border-b-4 border-black bg-white rounded-t-lg",
                footer: "border-t-4 border-black bg-white rounded-b-lg",
                closeButton: "hover:bg-gray-100 active:bg-gray-200",
                base: "border-4 border-black shadow-neo rounded-lg",
              }}
              isDismissable={true}
              scrollBehavior={"normal"}
              placement={"center"}
              size="2xl"
            >
              <ModalContent>
                <ModalHeader className="flex items-center justify-center text-black">
                  <XCircleIcon className="h-6 w-6 text-red-600" />
                  <div className="ml-2 font-bold">
                    Invoice generation failed!
                  </div>
                </ModalHeader>
                <ModalBody className="flex flex-col overflow-hidden text-black">
                  <div className="flex items-center justify-center font-medium">
                    The price and/or currency set for this listing was invalid.
                  </div>
                </ModalBody>
              </ModalContent>
            </Modal>
          </>
        ) : null}
        {cashuPaymentFailed ? (
          <>
            <Modal
              backdrop="blur"
              isOpen={cashuPaymentFailed}
              onClose={() => setCashuPaymentFailed(false)}
              classNames={{
                body: "py-6 bg-white",
                backdrop: "bg-black/50 backdrop-opacity-60",
                header: "border-b-4 border-black bg-white rounded-t-lg",
                footer: "border-t-4 border-black bg-white rounded-b-lg",
                closeButton: "hover:bg-gray-100 active:bg-gray-200",
                base: "border-4 border-black shadow-neo rounded-lg",
              }}
              isDismissable={true}
              scrollBehavior={"normal"}
              placement={"center"}
              size="2xl"
            >
              <ModalContent>
                <ModalHeader className="flex items-center justify-center text-black">
                  <XCircleIcon className="h-6 w-6 text-red-600" />
                  <div className="ml-2 font-bold">Purchase failed!</div>
                </ModalHeader>
                <ModalBody className="flex flex-col overflow-hidden text-black">
                  <div className="flex items-center justify-center font-medium">
                    You didn&apos;t have enough balance in your wallet to pay.
                  </div>
                </ModalBody>
              </ModalContent>
            </Modal>
          </>
        ) : null}
        {fiatOrderFailed ? (
          <>
            <Modal
              backdrop="blur"
              isOpen={fiatOrderFailed}
              onClose={() => setFiatOrderFailed(false)}
              classNames={{
                body: "py-6 bg-white",
                backdrop: "bg-black/50 backdrop-opacity-60",
                header: "border-b-4 border-black bg-white rounded-t-lg",
                footer: "border-t-4 border-black bg-white rounded-b-lg",
                closeButton: "hover:bg-gray-100 active:bg-gray-200",
                base: "border-4 border-black shadow-neo rounded-lg",
              }}
              isDismissable={true}
              scrollBehavior={"normal"}
              placement={"center"}
              size="2xl"
            >
              <ModalContent>
                <ModalHeader className="flex items-center justify-center text-black">
                  <XCircleIcon className="h-6 w-6 text-red-600" />
                  <div className="ml-2 font-bold">Order failed!</div>
                </ModalHeader>
                <ModalBody className="flex flex-col overflow-hidden text-black">
                  <div className="flex items-center justify-center font-medium">
                    Your order information was not delivered to the seller.
                    Please try again.
                  </div>
                </ModalBody>
              </ModalContent>
            </Modal>
          </>
        ) : null}
      </div>
    </>
  );
}
