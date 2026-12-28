import { useEffect, useState } from "react";
import { Spinner } from "@heroui/react";
import {
  SPROUT_LOADING_INTERVAL_MS,
  sproutLoadingLine,
  type SproutAudience,
} from "@self-sown/domain";

export default function SproutThinking({
  audience,
}: {
  audience: SproutAudience;
}) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setStep((current) => current + 1),
      SPROUT_LOADING_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex justify-start">
      <div
        role="status"
        aria-label="Sprout is replying"
        className="flex items-center gap-2 rounded-lg border-2 border-black bg-white px-3 py-2 text-sm text-zinc-500"
      >
        <Spinner size="sm" />
        <span aria-hidden="true">{sproutLoadingLine(audience, step)}</span>
      </div>
    </div>
  );
}
