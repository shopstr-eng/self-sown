import { useContext, useState } from "react";
import { useRouter } from "next/router";
import { Button } from "@heroui/react";
import { nip19 } from "nostr-tools";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { ProductContext, ShopMapContext } from "@/utils/context/context";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";

// Shown once on the seller's own listings when onboarding finishes: one result
// and one next action. Neutral button, so the page keeps one primary action.
export default function OnboardingNextStep() {
  const router = useRouter();
  const { pubkey } = useContext(SignerContext);
  const { productEvents } = useContext(ProductContext);
  const { shopData } = useContext(ShopMapContext);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle"
  );

  if (router.query.onboarded !== "1" || !pubkey) return null;

  const hasProduct = productEvents.some(
    (event: { pubkey: string }) => event.pubkey === pubkey
  );
  const slug = shopData.get(pubkey)?.content?.storefront?.shopSlug;
  const path = slug
    ? `/stall/${slug}`
    : `/marketplace/${nip19.npubEncode(pubkey)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopyState("copied");
    } catch {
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
        <p className="text-sm break-all text-black">
          {`${window.location.origin}${path}`}
        </p>
      )}
      <Button
        className={WHITEBUTTONCLASSNAMES}
        onClick={() =>
          hasProduct ? void copyLink() : void router.push("?addNewListing")
        }
      >
        {!hasProduct
          ? "Add your first product"
          : copyState === "copied"
            ? "Link copied"
            : "Share your stall link"}
      </Button>
    </div>
  );
}
