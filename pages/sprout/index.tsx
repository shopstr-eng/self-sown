import { useContext } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@heroui/react";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import AssistantChat from "@/components/assistant/assistant-chat";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { AI_FEATURES_DISCLOSURE } from "@self-sown/domain";

// Public home of Sprout: the marketplace-wide shopping chat, open to everyone.
export default function SproutPage() {
  const router = useRouter();
  const { isLoggedIn, pubkey } = useContext(SignerContext);

  return (
    <main className="bg-earth-cream min-h-screen px-4 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <Button
          className={WHITEBUTTONCLASSNAMES}
          onPress={() => void router.push("/")}
          startContent={<ArrowLeftIcon className="h-4 w-4" />}
        >
          Back to home
        </Button>
        <h1 className="text-3xl font-bold text-black">
          Sprout: find local food
        </h1>
        <AssistantChat
          // Remount per viewer so one person's chat never carries to another.
          key={pubkey ?? "guest"}
          buyerMode={{ marketplace: true }}
        />
        <p className="text-sm text-zinc-600">
          Sprout is an AI and can make mistakes. {AI_FEATURES_DISCLOSURE}{" "}
          <Link href="/privacy" className="underline">
            Privacy policy
          </Link>
        </p>
        {isLoggedIn && (
          <Link
            href="/settings/assistant"
            className="inline-block text-sm font-bold text-black underline"
          >
            Manage your stall with Sprout
          </Link>
        )}
      </div>
    </main>
  );
}
