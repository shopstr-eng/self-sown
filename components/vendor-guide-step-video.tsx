import { useEffect, useRef, useState } from "react";

// Durations are ffprobe format.duration values from the committed MP4s.
// Desktop and mobile cuts of the same step share one length. The SEO follow-up
// can read these fields for VideoObject markup; this module does not emit it.
export const VENDOR_GUIDE_STEP_VIDEOS = {
  1: {
    slug: "step-01-create-your-account",
    label: "Step 1: Create Your Account walkthrough",
    durationSeconds: 47.72,
    durationIso8601: "PT47.72S",
  },
  2: {
    slug: "step-02-choose-your-membership",
    label: "Step 2: Choose Your Membership walkthrough",
    durationSeconds: 24.72,
    durationIso8601: "PT24.72S",
  },
  3: {
    slug: "step-03-list-your-first-product",
    label: "Step 3: List Your First Product walkthrough",
    durationSeconds: 50.92,
    durationIso8601: "PT50.92S",
  },
  4: {
    slug: "step-04-manage-orders-and-communication",
    label: "Step 4: Manage Orders and Communication walkthrough",
    durationSeconds: 43.04,
    durationIso8601: "PT43.04S",
  },
  5: {
    slug: "step-05-customize-your-stall",
    label: "Step 5: Customize Your Stall walkthrough",
    durationSeconds: 23.08,
    durationIso8601: "PT23.08S",
  },
  6: {
    slug: "step-06-self-host-your-store",
    label: "Step 6: Self-Host Your Store walkthrough",
    durationSeconds: 13.92,
    durationIso8601: "PT13.92S",
  },
  7: {
    slug: "step-07-automate-your-email-flows",
    label: "Step 7: Automate Your Email Flows walkthrough",
    durationSeconds: 20,
    durationIso8601: "PT20S",
  },
  8: {
    slug: "step-08-connect-ai-agents-with-mcp",
    label: "Step 8: Connect AI Agents with MCP walkthrough",
    durationSeconds: 25.72,
    durationIso8601: "PT25.72S",
  },
  9: {
    slug: "step-09-grow-your-business",
    label: "Step 9: Grow Your Business walkthrough",
    durationSeconds: 31.84,
    durationIso8601: "PT31.84S",
  },
} as const;

export type VendorGuideStep = keyof typeof VENDOR_GUIDE_STEP_VIDEOS;

export function vendorGuideVideoAssetPath(
  slug: string,
  kind: "desktop" | "mobile",
  ext: "mp4" | "jpg" | "vtt"
) {
  return `/vendor-guide/${slug}-${kind}.${ext}`;
}

/** Videos were published with the vendor-guide walkthrough on 2026-12-31. */
export const VENDOR_GUIDE_VIDEO_UPLOAD_DATE = "2026-12-31";

export function vendorGuideVideoObject(step: VendorGuideStep, siteUrl: string) {
  const video = VENDOR_GUIDE_STEP_VIDEOS[step];
  const origin = siteUrl.replace(/\/$/, "");
  return {
    "@type": "VideoObject" as const,
    name: video.label,
    description: `${video.label} on the Self-sown vendor guide.`,
    thumbnailUrl: `${origin}${vendorGuideVideoAssetPath(video.slug, "desktop", "jpg")}`,
    contentUrl: `${origin}${vendorGuideVideoAssetPath(video.slug, "desktop", "mp4")}`,
    uploadDate: VENDOR_GUIDE_VIDEO_UPLOAD_DATE,
    duration: video.durationIso8601,
  };
}

export function vendorGuideVideoObjects(siteUrl: string) {
  return ([1, 2, 3, 4, 5, 6, 7, 8, 9] as VendorGuideStep[]).map((step) =>
    vendorGuideVideoObject(step, siteUrl)
  );
}

const COMPACT_QUERY = "(max-width: 767px)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function mediaMatches(query: string) {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(query).matches
    : false;
}

export default function VendorGuideStepVideo({
  step,
}: {
  step: VendorGuideStep;
}) {
  const { slug, label, durationSeconds, durationIso8601 } =
    VENDOR_GUIDE_STEP_VIDEOS[step];
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [compact, setCompact] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const compactMq =
      typeof window.matchMedia === "function"
        ? window.matchMedia(COMPACT_QUERY)
        : null;
    const motionMq =
      typeof window.matchMedia === "function"
        ? window.matchMedia(REDUCED_MOTION_QUERY)
        : null;
    const sync = () => {
      setCompact(mediaMatches(COMPACT_QUERY));
      setReducedMotion(mediaMatches(REDUCED_MOTION_QUERY));
    };
    sync();
    compactMq?.addEventListener("change", sync);
    motionMq?.addEventListener("change", sync);
    return () => {
      compactMq?.removeEventListener("change", sync);
      motionMq?.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        const visible = Boolean(entry?.isIntersecting);
        setInView(visible);
        if (visible) setShouldLoad(true);
      },
      { rootMargin: "240px 0px", threshold: 0.01 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !shouldLoad) return;
    video.muted = true;
    video.load();
  }, [shouldLoad, compact]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !shouldLoad) return;
    if (inView && !reducedMotion) {
      try {
        void Promise.resolve(video.play()).catch(() => undefined);
      } catch {
        // Autoplay can throw in older engines; the poster and controls remain.
      }
    } else {
      video.pause();
    }
  }, [inView, reducedMotion, shouldLoad]);

  const kind = compact ? "mobile" : "desktop";

  return (
    <div
      ref={containerRef}
      className="relative aspect-video w-full overflow-hidden rounded-lg border-3 border-black bg-gray-700"
    >
      <video
        ref={videoRef}
        className="h-full w-full"
        muted
        playsInline
        loop={!reducedMotion}
        preload="none"
        poster={vendorGuideVideoAssetPath(slug, kind, "jpg")}
        data-duration-seconds={durationSeconds}
        data-duration={durationIso8601}
        width={compact ? 1280 : 1920}
        height={compact ? 720 : 1080}
        controls
        aria-label={label}
      >
        {shouldLoad ? (
          <>
            <source
              media={COMPACT_QUERY}
              src={vendorGuideVideoAssetPath(slug, "mobile", "mp4")}
              type="video/mp4"
            />
            <source
              src={vendorGuideVideoAssetPath(slug, "desktop", "mp4")}
              type="video/mp4"
            />
            <track
              kind="captions"
              srcLang="en"
              label="English"
              src={vendorGuideVideoAssetPath(slug, kind, "vtt")}
            />
          </>
        ) : null}
      </video>
    </div>
  );
}
