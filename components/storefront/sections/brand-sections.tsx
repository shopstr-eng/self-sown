import { CheckIcon } from "@heroicons/react/24/outline";
import { useState, useEffect, useRef } from "react";
import {
  readableInk,
  type StorefrontColorScheme,
  type StorefrontSection,
  sanitizeStorefrontSectionLink,
} from "@self-sown/domain";
import { safeCssColor } from "./section-style";
import FormattedText from "../formatted-text";

type Props = {
  section: StorefrontSection;
  colors: StorefrontColorScheme;
  shopPath?: string;
  mobile?: boolean;
  preview?: boolean;
};
function photo(value?: string) {
  return typeof value === "string" && /^https?:\/\//i.test(value)
    ? value
    : undefined;
}
export function AnnouncementStack({
  sections,
  colors,
  device,
}: {
  sections?: StorefrontSection[];
  colors: StorefrontColorScheme;
  device?: "mobile" | "desktop";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const bars = sections?.filter(
    (s) =>
      s.type === "announcement" &&
      s.enabled !== false &&
      s.heading &&
      (!device || !s.deviceVisibility || s.deviceVisibility === device)
  );
  useEffect(() => {
    const el = ref.current;
    if (!el || device) return;
    const parent = el.parentElement!;
    const measure = () =>
      parent.style.setProperty("--sf-bars", `${el.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      parent.style.removeProperty("--sf-bars");
    };
  }, [device, bars?.length]);
  if (!bars?.length) return null;
  return (
    <div
      ref={ref}
      className={device ? "relative" : "fixed inset-x-0 top-0 z-[51]"}
    >
      {bars.map((s) => (
        <div
          key={s.id}
          className={
            device
              ? ""
              : s.deviceVisibility === "mobile"
                ? "md:hidden"
                : s.deviceVisibility === "desktop"
                  ? "hidden md:block"
                  : ""
          }
        >
          <BrandSection section={s} colors={colors} />
        </div>
      ))}
    </div>
  );
}
export default function BrandSection({
  section: s,
  colors,
  shopPath = "/shop",
  mobile,
  preview,
}: Props) {
  const [hidden, setHidden] = useState("");
  const image = photo(s.image);
  const bg = safeCssColor(s.backgroundColor) || colors.primary;
  const ink = safeCssColor(s.textColor) || readableInk(bg);
  const heading = s.heading && (
    <h2 className="font-heading text-3xl font-bold break-words">{s.heading}</h2>
  );
  if (s.type === "announcement")
    return !s.heading || hidden === s.heading ? null : (
      <div
        className="relative px-12 py-2 text-center text-sm font-semibold break-words"
        style={{ backgroundColor: bg, color: ink }}
      >
        {s.heading}
        {s.dismissible && (
          <button
            type="button"
            aria-label="Dismiss announcement"
            className="absolute inset-y-0 right-0 w-11 text-xl"
            onClick={() => setHidden(s.heading!)}
          >
            ×
          </button>
        )}
      </div>
    );
  if (s.type === "editorial")
    return (
      <section
        className={mobile || !image ? "grid" : "grid md:grid-cols-2"}
        style={{ backgroundColor: bg, color: ink }}
      >
        {image && (
          <div
            className="relative"
            style={{
              minHeight: "18rem",
              order: s.imagePosition === "right" ? 2 : 0,
            }}
          >
            <img
              src={image}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          </div>
        )}
        <div className="flex min-w-0 flex-col items-start justify-center gap-4 p-8 md:p-12">
          {s.subheading && (
            <span className="sf-eyebrow text-sm font-semibold tracking-wider">
              {s.subheading}
            </span>
          )}
          {heading}
          {s.body && (
            <FormattedText
              as="p"
              className="font-body whitespace-pre-line"
              text={s.body}
            />
          )}
          {s.ctaText && (
            <a
              className="sf-cta rounded-lg px-6 py-3 font-bold"
              style={{ backgroundColor: ink, color: bg }}
              href={sanitizeStorefrontSectionLink(s.ctaLink)}
              onClick={(e) => {
                if (preview) e.preventDefault();
              }}
            >
              {s.ctaText}
            </a>
          )}
        </div>
      </section>
    );
  if (s.type === "claims")
    return (
      <section className="space-y-4 px-4 py-7 text-center">
        {heading}
        <div className="flex flex-wrap justify-center gap-3">
          {Array.isArray(s.claims) &&
            s.claims.slice(0, 5).map(
              (c, i) =>
                typeof c?.label === "string" &&
                c.label && (
                  <span
                    key={i}
                    className="inline-flex items-center gap-2 rounded-full border border-current px-4 py-2 text-sm font-semibold"
                  >
                    <span aria-hidden>
                      {(typeof c.icon === "string" && c.icon) || (
                        <CheckIcon
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      )}
                    </span>
                    {c.label}
                  </span>
                )
            )}
        </div>
      </section>
    );
  const tiles = Array.isArray(s.tiles) ? s.tiles.slice(0, 4) : [];
  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-10 text-center">
      {heading}
      <div
        className={
          mobile || tiles.length < 3
            ? "grid grid-cols-2 gap-4"
            : tiles.length === 3
              ? "grid grid-cols-2 gap-4 md:grid-cols-3"
              : "grid grid-cols-2 gap-4 md:grid-cols-4"
        }
      >
        {tiles.map(
          (t, i) =>
            typeof t?.category === "string" &&
            t.category && (
              <a
                key={i}
                className="sf-surface group overflow-hidden rounded-xl border"
                href={`${shopPath}?category=${encodeURIComponent(t.category)}`}
                onClick={(e) => {
                  if (preview) e.preventDefault();
                }}
              >
                <div
                  className="overflow-hidden"
                  style={{
                    aspectRatio:
                      s.tileRatio === "16:9"
                        ? "16/9"
                        : s.tileRatio === "4:5"
                          ? "4/5"
                          : "1",
                    backgroundColor: bg,
                  }}
                >
                  {photo(t.image) && (
                    <img
                      alt=""
                      src={photo(t.image)}
                      className="size-full object-cover transition-transform group-hover:scale-105"
                    />
                  )}
                </div>
                <span className="block p-3 font-semibold break-words">
                  {t.category}
                </span>
              </a>
            )
        )}
      </div>
    </section>
  );
}
