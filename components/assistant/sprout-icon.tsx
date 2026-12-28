import { useEffect, useState } from "react";
import {
  SPROUT_FRAME_MS,
  SPROUT_ICON_SVG,
  SPROUT_WORKING_FRAMES,
} from "@self-sown/domain";

const toSrc = (svg: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

// Decorative: the surrounding text or control already says "Sprout".
// `working` makes it bounce, look around and blink.
export default function SproutIcon({
  className = "h-6 w-6",
  working = false,
}: {
  className?: string;
  working?: boolean;
}) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!working) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(
      () => setFrame((current) => current + 1),
      SPROUT_FRAME_MS
    );
    return () => clearInterval(timer);
  }, [working]);
  const svg = working
    ? SPROUT_WORKING_FRAMES[frame % SPROUT_WORKING_FRAMES.length]!
    : SPROUT_ICON_SVG;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={toSrc(svg)}
      alt=""
      draggable={false}
      className={working ? `${className} sprout-working` : className}
    />
  );
}
