/** @jest-environment jsdom */
import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import { readFileSync } from "fs";
import { join } from "path";
import VendorGuideStepVideo, {
  VENDOR_GUIDE_STEP_VIDEOS,
  vendorGuideVideoAssetPath,
  vendorGuideVideoObject,
  vendorGuideVideoObjects,
} from "@/components/vendor-guide-step-video";

type ObserverCallback = IntersectionObserverCallback;

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  callback: ObserverCallback;
  constructor(callback: ObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
  trigger(isIntersecting: boolean) {
    this.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    );
  }
}

function mockMatchMedia(matches: Record<string, boolean>) {
  window.matchMedia = ((query: string) =>
    ({
      matches: Boolean(matches[query]),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
      onchange: null,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
}

describe("VendorGuideStepVideo", () => {
  const play = jest.fn(() => Promise.resolve());
  const pause = jest.fn();
  const load = jest.fn();

  beforeEach(() => {
    MockIntersectionObserver.instances = [];
    play.mockClear();
    pause.mockClear();
    load.mockClear();
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: MockIntersectionObserver,
    });
    HTMLMediaElement.prototype.play = play;
    HTMLMediaElement.prototype.pause = pause;
    HTMLMediaElement.prototype.load = load;
    mockMatchMedia({
      "(max-width: 767px)": false,
      "(prefers-reduced-motion: reduce)": false,
    });
  });

  it("keeps the reserved slot and accessible label before the clip loads", () => {
    const { container } = render(<VendorGuideStepVideo step={3} />);
    const slot = container.firstElementChild;
    expect(slot).toHaveClass("aspect-video", "rounded-lg", "border-3");
    const video = screen.getByLabelText(
      "Step 3: List Your First Product walkthrough"
    );
    expect(video).toHaveAttribute("preload", "none");
    expect(video).toHaveAttribute("poster");
    expect(video.querySelector("source")).toBeNull();
    expect(play).not.toHaveBeenCalled();
  });

  it("loads desktop and mobile sources with captions when near the viewport", () => {
    render(<VendorGuideStepVideo step={1} />);
    act(() => {
      MockIntersectionObserver.instances[0]?.trigger(true);
    });
    const video = screen.getByLabelText(
      "Step 1: Create Your Account walkthrough"
    ) as HTMLVideoElement;
    const sources = Array.from(video.querySelectorAll("source"));
    expect(sources).toHaveLength(2);
    expect(sources[0]).toHaveAttribute("media", "(max-width: 767px)");
    expect(sources[0]).toHaveAttribute(
      "src",
      "/vendor-guide/step-01-create-your-account-mobile.mp4"
    );
    expect(sources[1]).toHaveAttribute(
      "src",
      "/vendor-guide/step-01-create-your-account-desktop.mp4"
    );
    const track = video.querySelector("track");
    expect(track).toHaveAttribute("kind", "captions");
    expect(track).toHaveAttribute(
      "src",
      "/vendor-guide/step-01-create-your-account-desktop.vtt"
    );
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video).toHaveAttribute("playsinline");
    expect(play).toHaveBeenCalled();
  });

  it("pauses when the slot leaves the viewport", () => {
    render(<VendorGuideStepVideo step={2} />);
    act(() => {
      MockIntersectionObserver.instances[0]?.trigger(true);
    });
    pause.mockClear();
    act(() => {
      MockIntersectionObserver.instances[0]?.trigger(false);
    });
    expect(pause).toHaveBeenCalled();
  });

  it("shows the poster with controls and does not autoplay when motion is reduced", () => {
    mockMatchMedia({
      "(max-width: 767px)": true,
      "(prefers-reduced-motion: reduce)": true,
    });
    render(<VendorGuideStepVideo step={9} />);
    act(() => {
      MockIntersectionObserver.instances[0]?.trigger(true);
    });
    const video = screen.getByLabelText(
      "Step 9: Grow Your Business walkthrough"
    ) as HTMLVideoElement;
    expect(video).toHaveAttribute("controls");
    expect(video.loop).toBe(false);
    expect(video).toHaveAttribute(
      "poster",
      "/vendor-guide/step-09-grow-your-business-mobile.jpg"
    );
    expect(play).not.toHaveBeenCalled();
  });

  it("exposes measured durations and stable poster and MP4 URLs for each step", () => {
    render(<VendorGuideStepVideo step={1} />);
    const video = screen.getByLabelText(
      "Step 1: Create Your Account walkthrough"
    );
    expect(video).toHaveAttribute("data-duration-seconds", "47.72");
    expect(video).toHaveAttribute("data-duration", "PT47.72S");
    expect(video).toHaveAttribute(
      "poster",
      "/vendor-guide/step-01-create-your-account-desktop.jpg"
    );

    for (const step of Object.keys(VENDOR_GUIDE_STEP_VIDEOS).map(
      Number
    ) as Array<keyof typeof VENDOR_GUIDE_STEP_VIDEOS>) {
      const clip = VENDOR_GUIDE_STEP_VIDEOS[step];
      expect(clip.durationIso8601).toBe(
        clip.durationSeconds === 20 ? "PT20S" : `PT${clip.durationSeconds}S`
      );
      for (const kind of ["desktop", "mobile"] as const) {
        const mp4 = vendorGuideVideoAssetPath(clip.slug, kind, "mp4");
        const poster = vendorGuideVideoAssetPath(clip.slug, kind, "jpg");
        expect(mp4).toBe(`/vendor-guide/${clip.slug}-${kind}.mp4`);
        expect(poster).toBe(`/vendor-guide/${clip.slug}-${kind}.jpg`);
        const file = join(process.cwd(), "public", mp4);
        expect(readMp4DurationSeconds(file)).toBeCloseTo(
          clip.durationSeconds,
          2
        );
      }
    }
  });
});

describe("vendor guide VideoObject JSON-LD", () => {
  it("builds absolute VideoObject fields from the committed step videos", () => {
    const videos = vendorGuideVideoObjects("https://self-sown.com");
    expect(videos).toHaveLength(9);
    const first = vendorGuideVideoObject(1, "https://self-sown.com");
    expect(first).toEqual({
      "@type": "VideoObject",
      name: "Step 1: Create Your Account walkthrough",
      description:
        "Step 1: Create Your Account walkthrough on the Self-sown vendor guide.",
      thumbnailUrl:
        "https://self-sown.com/vendor-guide/step-01-create-your-account-desktop.jpg",
      contentUrl:
        "https://self-sown.com/vendor-guide/step-01-create-your-account-desktop.mp4",
      uploadDate: "2026-12-31",
      duration: "PT47.72S",
    });
    for (const video of videos) {
      expect(video.thumbnailUrl.startsWith("https://self-sown.com/")).toBe(
        true
      );
      expect(video.contentUrl.startsWith("https://self-sown.com/")).toBe(true);
      expect(video.duration).toMatch(/^PT/);
    }
    const guide = readFileSync(
      join(process.cwd(), "pages/vendor-guide/index.tsx"),
      "utf8"
    );
    expect(guide).toContain("vendorGuideVideoObject(1, SITE_URL)");
    expect(guide).toContain("vendorGuideVideoObjects(SITE_URL)");
  });
});

function readMp4DurationSeconds(file: string) {
  const buf = readFileSync(file);
  const marker = buf.indexOf(Buffer.from("mvhd"));
  if (marker < 0) {
    throw new Error(`No mvhd box in ${file}`);
  }
  const version = buf[marker + 4];
  if (version === 1) {
    const timescale = buf.readUInt32BE(marker + 24);
    const duration = Number(buf.readBigUInt64BE(marker + 28));
    return duration / timescale;
  }
  const timescale = buf.readUInt32BE(marker + 16);
  const duration = buf.readUInt32BE(marker + 20);
  return duration / timescale;
}
