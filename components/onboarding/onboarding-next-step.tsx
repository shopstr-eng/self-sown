import { useContext, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Button } from "@heroui/react";
import { nip19 } from "nostr-tools";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { ProductContext, ShopMapContext } from "@/utils/context/context";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import {
  getCachedSellerCustomDomainBaseUrl,
  prefetchSellerCustomDomainBaseUrl,
} from "@/utils/storefront/seller-share-url";

// Shown once on the seller's own listings when onboarding finishes: one result
// and one next action. Neutral button, so the page keeps one primary action.
export default function OnboardingNextStep() {
  const router = useRouter();
  const { pubkey } = useContext(SignerContext);
  const { productEvents } = useContext(ProductContext);
  const { shopData } = useContext(ShopMapContext);
  const hasProduct = productEvents.some(
    (event: { pubkey: string }) => event.pubkey === pubkey
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle"
  );
  const [domainLookupComplete, setDomainLookupComplete] = useState(false);
  const [failedUrl, setFailedUrl] = useState("");

  useEffect(() => {
    if (router.query.onboarded !== "1" || !pubkey || !hasProduct) {
      setDomainLookupComplete(false);
      return;
    }
    let active = true;
    setDomainLookupComplete(false);
    // This read starts a retry if a previous negative result expired.
    getCachedSellerCustomDomainBaseUrl(pubkey);
    void prefetchSellerCustomDomainBaseUrl(pubkey).then(() => {
      if (active) setDomainLookupComplete(true);
    });
    return () => {
      active = false;
    };
  }, [hasProduct, pubkey, router.query.onboarded]);

  if (router.query.onboarded !== "1" || !pubkey) return null;

  const slug = shopData.get(pubkey)?.content?.storefront?.shopSlug;
  const platformPath = slug
    ? `/stall/${slug}`
    : `/marketplace/${nip19.npubEncode(pubkey)}`;

  const copyLink = async () => {
    // The button stays disabled until the shared lookup settles, so a verified
    // custom domain is never missed by a fast first click.
    const customDomainBase = getCachedSellerCustomDomainBaseUrl(pubkey);
    const url = customDomainBase
      ? `${customDomainBase}/`
      : `${window.location.origin}${platformPath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
    } catch {
      setFailedUrl(url);
      setCopyState("failed");
    }
  };

  return (
    <div className="mx-auto mb-4 flex w-full flex-col gap-3 px-4 sm:flex-row sm:items-center sm:justify-between lg:w-[90%] lg:max-w-[1600px]">
      <p className="font-bold text-black">
        {hasProduct
          ? "Your first product is listed."
          : "Your stall has no products yet."}
      </p>
      {copyState === "failed" && (
        <p className="text-sm break-all text-black">{failedUrl}</p>
      )}
      <Button
        className={WHITEBUTTONCLASSNAMES}
        isDisabled={hasProduct && !domainLookupComplete}
        onClick={() =>
          hasProduct ? void copyLink() : void router.push("?addNewListing")
        }
      >
        {!hasProduct
          ? "Add your first product"
          : !domainLookupComplete
            ? "Preparing stall link..."
            : copyState === "copied"
              ? "Link copied"
              : "Share your stall link"}
      </Button>
    </div>
  );
}
