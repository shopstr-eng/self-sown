import { useContext, useEffect, useState } from "react";
import { CheckIcon } from "@heroicons/react/24/outline";
import { SignerContext } from "@/components/utility-components/nostr-context-provider";
import { readDoneSteps, type OnboardingStep } from "@/utils/onboarding/storage";
import { joinClassNames } from "@/utils/class-names";

export type OnboardingCurrent = "account" | "plan" | OnboardingStep;

// Seller onboarding progress. The account counts as the first finished step;
// later steps are only marked done when something was really saved.
export default function OnboardingProgress({
  current,
}: {
  current: OnboardingCurrent;
}) {
  const { pubkey } = useContext(SignerContext) ?? {};
  const [done, setDone] = useState<OnboardingStep[]>([]);

  useEffect(() => {
    setDone(pubkey ? readDoneSteps(pubkey) : []);
  }, [pubkey, current]);

  const hasAccount = current !== "account";
  const rows = [
    {
      id: "account",
      label: hasAccount ? "Account created" : "Create your account",
      done: hasAccount,
    },
    { id: "stall", label: "Set up your stall", done: done.includes("stall") },
    {
      id: "product",
      label: "Add your first product",
      done: done.includes("product"),
    },
    {
      id: "payments",
      label: "Card payments (optional)",
      done: done.includes("payments"),
    },
  ];
  // The next useful task is the first product until the seller is on it.
  const next =
    current === "product" || current === "payments" ? "payments" : "product";

  return (
    <ol
      aria-label="Setup progress"
      className="mb-6 divide-y divide-gray-200 text-sm text-black"
    >
      {rows.map((row) => {
        const status = row.done
          ? "Done"
          : row.id === current
            ? "Now"
            : row.id === next
              ? "Next"
              : "";
        return (
          <li
            key={row.id}
            aria-current={row.id === current ? "step" : undefined}
            className="flex items-center gap-3 py-2"
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center">
              {row.done && <CheckIcon aria-hidden="true" className="h-4 w-4" />}
            </span>
            <span
              className={joinClassNames(
                "flex-1",
                row.id === current ? "font-bold" : "font-medium"
              )}
            >
              {row.label}
            </span>
            <span className="w-10 text-right text-gray-500">{status}</span>
          </li>
        );
      })}
    </ol>
  );
}
