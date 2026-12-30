import { formatWithCommas } from "@/components/utility-components/display-monetary-info";
import {
  HandThumbDownIcon,
  HandThumbUpIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { hexPattern, readableInk } from "@self-sown/domain";
import { ContrastWarning } from "./design-controls";
import { useDebounce } from "@/utils/hooks/useDebounce";
import { useState, useRef, useEffect, useContext } from "react";
import Link from "next/link";
import { Input, Textarea, Select, SelectItem } from "@heroui/react";
import {
  StorefrontSection,
  StorefrontSectionType,
  StorefrontBannerSlide,
  StorefrontFaqItem,
  StorefrontTestimonial,
  StorefrontIngredientItem,
  StorefrontComparisonColumn,
  StorefrontTimelineItem,
  StorefrontSpecificationItem,
  StorefrontSocialPost,
  StorefrontSocialPostPlatform,
  NostrEvent,
} from "@/utils/types/types";
import {
  parseBlogPostEvent,
  dedupeLatestBlogPosts,
  SECTION_DESIGN_OPTIONS,
  resolveSectionElements,
  STOREFRONT_SECTION_ELEMENTS,
  type StorefrontSectionElement,
  type StorefrontSectionButton,
  type BlogPost,
} from "@self-sown/domain";
import { FileUploaderButton } from "@/components/utility-components/file-uploader";
import { ProductData } from "@/utils/parsers/product-parser-functions";
import { ReviewsContext } from "@/utils/context/context";
import { useDragReorder } from "@/utils/hooks/useDragReorder";
import { joinClassNames } from "@/utils/class-names";

interface SectionEditorProps {
  palette?: import("@self-sown/domain").StorefrontColorScheme;
  section: StorefrontSection;
  onChange: (updated: StorefrontSection) => void;
  onDuplicate?: () => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  isFirst: boolean;
  isLast: boolean;
  sellerProducts?: ProductData[];
  shopPubkey?: string;
  isNew?: boolean;
  onFlashDone?: () => void;
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement> & {
    draggable?: boolean;
  };
  focusToken?: number;
}

const SECTION_LABELS: Record<StorefrontSectionType, string> = {
  hero: "Hero",
  about: "About",
  story: "Our Story",
  products: "Products",
  testimonials: "Testimonials",
  faq: "FAQ",
  ingredients: "Ingredients / Sourcing",
  comparison: "Comparison",
  text: "Text Block",
  image: "Image",
  banner_carousel: "Banner Carousel",
  announcement: "Announcement bar",
  claims: "Trust strip",
  collections: "Collection tiles",
  editorial: "Split editorial",
  marquee: "Moving Banner",
  contact: "Contact",
  contact_form: "Contact Form",
  reviews: "Customer Reviews",
  social_posts: "Social Posts",
  blog: "Blog",
  product_description: "Product Description",
  product_specifications: "Product Specifications",
  product_shipping_returns: "Shipping & Returns",
  product_gallery: "Product Gallery",
  related_products: "Related Products",
};

const inputWrapperClass =
  "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white";

const selectClassNames = {
  trigger:
    "border-3 border-black rounded-lg bg-white shadow-none hover:bg-white data-[hover=true]:bg-white",
  value: "text-base !text-black",
  popoverContent: "border-2 border-black rounded-lg bg-white",
  listbox: "!text-black",
  label: "text-black",
};

export default function SectionEditor({
  palette,
  section,
  onChange,
  onDuplicate,
  onRemove,
  onMoveUp,
  onMoveDown,
  isFirst,
  isLast,
  sellerProducts = [],
  shopPubkey,
  isNew,
  onFlashDone,
  dragHandleProps,
  focusToken,
}: SectionEditorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);
  const dragItemRef = useRef<number | null>(null);
  const dragOverItemRef = useRef<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isNew) {
      setIsFlashing(true);
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      const timer = setTimeout(() => {
        setIsFlashing(false);
        onFlashDone?.();
      }, 1500);
      return () => clearTimeout(timer);
    } else {
      setIsFlashing(false);
      return undefined;
    }
  }, [isNew]);

  const initialFocusTokenRef = useRef(focusToken);
  useEffect(() => {
    if (focusToken === undefined) return undefined;
    if (focusToken === initialFocusTokenRef.current) return undefined;
    setIsExpanded(true);
    setIsFlashing(true);
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setIsFlashing(false), 1500);
    return () => clearTimeout(timer);
  }, [focusToken]);

  const marquee = section.type === "marquee",
    hero = section.type === "hero";
  const bg = marquee
    ? section.marqueeBackgroundColor || palette?.primary
    : section.backgroundColor ||
      (hero
        ? palette?.secondary
        : ["announcement", "editorial"].includes(section.type)
          ? palette?.primary
          : palette?.background);
  const ink = marquee
    ? section.marqueeTextColor || section.headingColor || palette?.secondary
    : hero
      ? section.headingColor || palette?.background
      : section.textColor ||
        (["announcement", "editorial"].includes(section.type) && bg
          ? readableInk(bg)
          : palette?.text);
  const update = (fields: Partial<StorefrontSection>) => {
    if (
      hero &&
      !section.image &&
      fields.backgroundColor &&
      hexPattern.test(fields.backgroundColor)
    ) {
      fields.headingColor = fields.subheadingColor = readableInk(
        fields.backgroundColor
      );
    }
    if (
      fields.backgroundColor &&
      hexPattern.test(fields.backgroundColor) &&
      !section.textColor
    )
      fields.textColor = readableInk(fields.backgroundColor);
    onChange({ ...section, ...fields });
  };

  return (
    <div
      ref={cardRef}
      className={joinClassNames(
        "rounded-lg border-2 bg-white transition-all duration-500",
        isFlashing ? "border-blue-500 ring-2 ring-blue-500" : "border-gray-200"
      )}
    >
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {dragHandleProps && (
            <button
              type="button"
              {...dragHandleProps}
              className="text-base leading-none text-gray-400 select-none hover:text-black"
            >
              ⋮⋮
            </button>
          )}
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={isFirst}
              className="text-xs text-gray-400 hover:text-black disabled:opacity-30"
              aria-label="Move section up"
            >
              ▲
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={isLast}
              className="text-xs text-gray-400 hover:text-black disabled:opacity-30"
              aria-label="Move section down"
            >
              ▼
            </button>
          </div>
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex min-w-0 items-center gap-2 text-sm font-bold text-black"
          >
            <span className="text-xs">{isExpanded ? "▾" : "▸"}</span>
            <span className="truncate">
              {SECTION_LABELS[section.type] || section.type}
              {(section.marqueeText || section.heading) && (
                <span className="font-normal text-gray-400">
                  : {section.marqueeText || section.heading}
                </span>
              )}
            </span>
          </button>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-gray-500">
            <input
              type="checkbox"
              className="ss-toggle"
              checked={section.enabled !== false}
              onChange={(e) => update({ enabled: e.target.checked })}
            />
            Visible
          </label>
          <button
            type="button"
            onClick={onRemove}
            className="text-xs text-red-500 hover:text-red-700"
          >
            Remove
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="space-y-4 border-t border-gray-100 px-4 py-4">
          <p className="flex items-center gap-1.5 text-xs text-gray-400">
            <span>Formatting:</span>
            <code className="rounded bg-gray-100 px-1 py-0.5 text-xs text-gray-500">
              **bold**
            </code>
            <code className="rounded bg-gray-100 px-1 py-0.5 text-xs text-gray-500">
              *italic*
            </code>
            <code className="rounded bg-gray-100 px-1 py-0.5 text-xs text-gray-500">
              ***bold italic***
            </code>
          </p>
          {bg && ink && (
            <ContrastWarning
              bg={bg}
              text={ink}
              fix={(color) =>
                update(
                  marquee
                    ? { marqueeTextColor: color }
                    : hero
                      ? { headingColor: color, subheadingColor: color }
                      : { textColor: color }
                )
              }
            />
          )}
          <Input
            label={
              marquee
                ? "Marquee text"
                : section.type === "announcement"
                  ? "Announcement"
                  : "Heading"
            }
            classNames={{ inputWrapper: inputWrapperClass }}
            variant="bordered"
            value={
              marquee
                ? (section.marqueeText ?? section.heading ?? "")
                : section.heading || ""
            }
            onChange={(e) =>
              update(
                marquee
                  ? { marqueeText: e.target.value, heading: undefined }
                  : { heading: e.target.value }
              )
            }
          />

          {section.type === "announcement" && (
            <label className="flex gap-2">
              <input
                type="checkbox"
                className="ss-toggle"
                checked={!!section.dismissible}
                onChange={(e) => update({ dismissible: e.target.checked })}
              />
              Allow dismissal
            </label>
          )}
          {["claims", "collections"].includes(section.type) && (
            <BadgeTileEditor section={section} update={update} />
          )}
          {section.type === "editorial" && (
            <>
              <Input
                label="Button text"
                value={section.ctaText || ""}
                onChange={(e) => update({ ctaText: e.target.value })}
              />
              <Input
                label="Button link"
                value={section.ctaLink || ""}
                onChange={(e) => update({ ctaLink: e.target.value })}
              />
            </>
          )}
          {["hero", "editorial", "products", "blog", "social_posts"].includes(
            section.type
          ) && (
            <Input
              label="Subheading"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              value={section.subheading || ""}
              onChange={(e) => update({ subheading: e.target.value })}
            />
          )}

          {[
            "editorial",
            "about",
            "story",
            "text",
            "ingredients",
            "contact",
            "contact_form",
            "product_description",
            "blog",
          ].includes(section.type) && (
            <Textarea
              label="Body Text"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              minRows={3}
              value={section.body || ""}
              onChange={(e) => update({ body: e.target.value })}
            />
          )}

          {["hero", "about", "editorial", "image"].includes(section.type) && (
            <div>
              <div className="flex items-center gap-3">
                <Input
                  label="Image URL"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  value={section.image || ""}
                  onChange={(e) => update({ image: e.target.value })}
                  className="flex-1"
                />
                <FileUploaderButton
                  className="mt-5 rounded-lg border-2 border-black bg-white px-3 py-2 text-sm font-bold text-black"
                  imgCallbackOnUpload={(url) => update({ image: url })}
                >
                  Upload
                </FileUploaderButton>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                Recommended:{" "}
                {section.type === "hero"
                  ? "1600 × 600 px (wide banner)"
                  : section.type === "about"
                    ? "1200 × 800 px (3:2)"
                    : "1600 × 800 px (wide)"}
              </p>
            </div>
          )}

          {(section.type === "about" || section.type === "editorial") && (
            <Select
              label="Image Position"
              classNames={selectClassNames}
              variant="bordered"
              selectedKeys={[
                section.imagePosition ||
                  (section.type === "editorial" ? "left" : "right"),
              ]}
              onChange={(e) =>
                update({ imagePosition: e.target.value as "left" | "right" })
              }
            >
              <SelectItem key="left" className="text-black">
                Left
              </SelectItem>
              <SelectItem key="right" className="text-black">
                Right
              </SelectItem>
            </Select>
          )}

          {section.type === "hero" && (
            <>
              <Input
                label="Button Text"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.ctaText || ""}
                onChange={(e) => update({ ctaText: e.target.value })}
              />
              <Input
                label="Button Link"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.ctaLink || ""}
                onChange={(e) => update({ ctaLink: e.target.value })}
                placeholder="#products"
              />
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Overlay Opacity:{" "}
                  {Math.round((section.overlayOpacity ?? 0.35) * 100)}%
                </label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round((section.overlayOpacity ?? 0.35) * 100)}
                  onChange={(e) =>
                    update({ overlayOpacity: parseInt(e.target.value) / 100 })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Heading Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Heading text color"
                    value={section.headingColor || "#ffffff"}
                    onChange={(e) => update({ headingColor: e.target.value })}
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.headingColor || ""}
                    onChange={(e) =>
                      update({ headingColor: e.target.value || undefined })
                    }
                    placeholder="Default (theme background)"
                  />
                  {section.headingColor && (
                    <button
                      type="button"
                      onClick={() => update({ headingColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Subheading Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Subheading text color"
                    value={section.subheadingColor || "#ffffff"}
                    onChange={(e) =>
                      update({ subheadingColor: e.target.value })
                    }
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.subheadingColor || ""}
                    onChange={(e) =>
                      update({ subheadingColor: e.target.value || undefined })
                    }
                    placeholder="Default (theme background)"
                  />
                  {section.subheadingColor && (
                    <button
                      type="button"
                      onClick={() => update({ subheadingColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Text Outline Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Text outline color"
                    value={section.textOutlineColor || "#000000"}
                    onChange={(e) =>
                      update({ textOutlineColor: e.target.value })
                    }
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.textOutlineColor || ""}
                    onChange={(e) =>
                      update({ textOutlineColor: e.target.value || undefined })
                    }
                    placeholder="None (no outline)"
                  />
                  {section.textOutlineColor && (
                    <button
                      type="button"
                      onClick={() => update({ textOutlineColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {section.type === "image" && (
            <>
              <Input
                label="Caption"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.caption || ""}
                onChange={(e) => update({ caption: e.target.value })}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={section.fullWidth || false}
                  onChange={(e) => update({ fullWidth: e.target.checked })}
                />
                Full width
              </label>
            </>
          )}

          {section.type === "marquee" && (
            <>
              <p className="text-xs text-gray-500">
                The banner scrolls across your storefront. Leave the text blank
                to show your shop name.
              </p>
              <div>
                <div className="flex items-center gap-3">
                  <Input
                    label="Logo (optional)"
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.image || ""}
                    onChange={(e) => update({ image: e.target.value })}
                    className="flex-1"
                  />
                  <FileUploaderButton
                    className="mt-5 rounded-lg border-2 border-black bg-white px-3 py-2 text-sm font-bold text-black"
                    imgCallbackOnUpload={(url) => update({ image: url })}
                  >
                    Upload
                  </FileUploaderButton>
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  Shown inline with the text. Recommended: a small, wide logo
                  (e.g. 240 × 60 px).
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Background Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Banner background color"
                    value={section.marqueeBackgroundColor || "#000000"}
                    onChange={(e) =>
                      update({ marqueeBackgroundColor: e.target.value })
                    }
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.marqueeBackgroundColor || ""}
                    onChange={(e) =>
                      update({
                        marqueeBackgroundColor: e.target.value || undefined,
                      })
                    }
                    placeholder="Default (theme primary)"
                  />
                  {section.marqueeBackgroundColor && (
                    <button
                      type="button"
                      onClick={() =>
                        update({ marqueeBackgroundColor: undefined })
                      }
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Banner text color"
                    value={
                      (section.marqueeTextColor ?? section.headingColor) ||
                      "#ffffff"
                    }
                    onChange={(e) =>
                      update({
                        headingColor: undefined,
                        marqueeTextColor: e.target.value,
                      })
                    }
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={
                      (section.marqueeTextColor ?? section.headingColor) || ""
                    }
                    onChange={(e) =>
                      update({
                        headingColor: undefined,
                        marqueeTextColor: e.target.value || undefined,
                      })
                    }
                    placeholder="Default (theme secondary)"
                  />
                  {(section.marqueeTextColor ?? section.headingColor) && (
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          headingColor: undefined,
                          marqueeTextColor: undefined,
                        })
                      }
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Scroll Speed: {section.marqueeSpeed ?? 20}s per loop
                </label>
                <input
                  type="range"
                  min="5"
                  max="60"
                  value={section.marqueeSpeed ?? 20}
                  onChange={(e) =>
                    update({ marqueeSpeed: parseInt(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
              <Select
                label="Direction"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.marqueeDirection || "left"]}
                onChange={(e) =>
                  update({
                    marqueeDirection: e.target.value as "left" | "right",
                  })
                }
              >
                <SelectItem key="left" className="text-black">
                  Scroll left
                </SelectItem>
                <SelectItem key="right" className="text-black">
                  Scroll right
                </SelectItem>
              </Select>
            </>
          )}

          {section.type === "banner_carousel" && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={section.fullWidth || false}
                  onChange={(e) => update({ fullWidth: e.target.checked })}
                />
                Full-bleed (edge to edge; off = contained with borders)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={section.bannerAutoplay || false}
                  onChange={(e) => update({ bannerAutoplay: e.target.checked })}
                />
                Auto-advance slides
              </label>
              {section.bannerAutoplay && (
                <div>
                  <label className="mb-1 block text-xs text-gray-500">
                    Seconds per slide:{" "}
                    {Math.round((section.bannerInterval ?? 5000) / 1000)}s
                  </label>
                  <input
                    type="range"
                    min="2"
                    max="15"
                    value={Math.round((section.bannerInterval ?? 5000) / 1000)}
                    onChange={(e) =>
                      update({
                        bannerInterval: parseInt(e.target.value) * 1000,
                      })
                    }
                    className="w-full"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Overlay Opacity:{" "}
                  {Math.round((section.overlayOpacity ?? 0.4) * 100)}%
                </label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round((section.overlayOpacity ?? 0.4) * 100)}
                  onChange={(e) =>
                    update({ overlayOpacity: parseInt(e.target.value) / 100 })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Heading Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Heading text color"
                    value={section.headingColor || "#ffffff"}
                    onChange={(e) => update({ headingColor: e.target.value })}
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.headingColor || ""}
                    onChange={(e) =>
                      update({ headingColor: e.target.value || undefined })
                    }
                    placeholder="Default (theme background)"
                  />
                  {section.headingColor && (
                    <button
                      type="button"
                      onClick={() => update({ headingColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Subheading Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Subheading text color"
                    value={section.subheadingColor || "#ffffff"}
                    onChange={(e) =>
                      update({ subheadingColor: e.target.value })
                    }
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.subheadingColor || ""}
                    onChange={(e) =>
                      update({ subheadingColor: e.target.value || undefined })
                    }
                    placeholder="Default (theme background)"
                  />
                  {section.subheadingColor && (
                    <button
                      type="button"
                      onClick={() => update({ subheadingColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Text Outline Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Text outline color"
                    value={section.textOutlineColor || "#000000"}
                    onChange={(e) =>
                      update({ textOutlineColor: e.target.value })
                    }
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.textOutlineColor || ""}
                    onChange={(e) =>
                      update({ textOutlineColor: e.target.value || undefined })
                    }
                    placeholder="None (no outline)"
                  />
                  {section.textOutlineColor && (
                    <button
                      type="button"
                      onClick={() => update({ textOutlineColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <BannerSlidesEditor
                slides={section.bannerSlides || []}
                onChange={(bannerSlides) => update({ bannerSlides })}
              />
            </>
          )}

          {section.type === "products" && (
            <>
              <Select
                label="Product Layout"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.productLayout || "grid"]}
                onChange={(e) =>
                  update({
                    productLayout: e.target.value as
                      | "grid"
                      | "list"
                      | "featured",
                  })
                }
              >
                <SelectItem key="grid" className="text-black">
                  Grid
                </SelectItem>
                <SelectItem key="list" className="text-black">
                  List
                </SelectItem>
                <SelectItem key="featured" className="text-black">
                  Featured
                </SelectItem>
              </Select>
              <Input
                label="Product Limit (optional)"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                type="number"
                min="1"
                value={section.productLimit ? String(section.productLimit) : ""}
                onChange={(e) =>
                  update({
                    productLimit: e.target.value
                      ? parseInt(e.target.value)
                      : undefined,
                  })
                }
                placeholder="Show all"
              />

              {section.productLayout === "featured" &&
                sellerProducts.length > 0 && (
                  <div>
                    <label className="mb-1 block text-sm font-bold text-black">
                      Hero Product
                    </label>
                    <p className="mb-2 text-xs text-gray-500">
                      Select the product to feature prominently at the top.
                    </p>
                    <Select
                      classNames={selectClassNames}
                      variant="bordered"
                      selectedKeys={
                        section.heroProductId ? [section.heroProductId] : []
                      }
                      onChange={(e) =>
                        update({ heroProductId: e.target.value || undefined })
                      }
                      placeholder="First product (default)"
                    >
                      {sellerProducts.map((p) => (
                        <SelectItem key={p.id} className="text-black">
                          {p.title}{" "}
                          {p.price
                            ? `(${formatWithCommas(Number(p.price), p.currency)})`
                            : ""}
                        </SelectItem>
                      ))}
                    </Select>
                  </div>
                )}

              {sellerProducts.length > 0 && (
                <div>
                  <label className="mb-1 block text-sm font-bold text-black">
                    Product Order
                  </label>
                  <p className="mb-2 text-xs text-gray-500">
                    Drag to reorder how products appear. Leave empty for default
                    order.
                  </p>
                  <ProductOrderList
                    sellerProducts={sellerProducts}
                    productIds={section.productIds || []}
                    heroProductId={section.heroProductId}
                    layout={section.productLayout || "grid"}
                    onChange={(ids) =>
                      update({ productIds: ids.length > 0 ? ids : undefined })
                    }
                    dragItemRef={dragItemRef}
                    dragOverItemRef={dragOverItemRef}
                  />
                </div>
              )}
            </>
          )}

          {section.type === "contact" && (
            <>
              <Input
                label="Email"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.email || ""}
                onChange={(e) => update({ email: e.target.value })}
              />
              <Input
                label="Phone"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.phone || ""}
                onChange={(e) => update({ phone: e.target.value })}
              />
              <Textarea
                label="Address"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={2}
                value={section.address || ""}
                onChange={(e) => update({ address: e.target.value })}
              />
            </>
          )}

          {section.type === "contact_form" && (
            <>
              <p className="rounded border border-yellow-300 bg-yellow-50 p-2 text-xs text-yellow-900">
                Messages are delivered to your order notification email. Make
                sure it&apos;s set under Settings &rarr; Shop Profile, or
                visitors won&apos;t be able to submit this form.
              </p>
              <Input
                label="Button Text"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.ctaText || ""}
                onChange={(e) => update({ ctaText: e.target.value })}
                placeholder="Send Message"
              />
              <Textarea
                label="Success Message"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={2}
                value={section.successMessage || ""}
                onChange={(e) => update({ successMessage: e.target.value })}
                placeholder="Thanks for reaching out! We'll get back to you soon."
              />
              <Select
                label="Form Type"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.contactFormMode || "contact"]}
                onChange={(e) =>
                  update({
                    contactFormMode:
                      (e.target.value as "contact" | "subscription") ||
                      "contact",
                  })
                }
              >
                <SelectItem key="contact" className="text-black">
                  Contact form (emails you)
                </SelectItem>
                <SelectItem key="subscription" className="text-black">
                  Email subscription (adds to your list)
                </SelectItem>
              </Select>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Visitor Inputs
                </label>
                <p className="mb-2 text-xs text-gray-400">
                  Email is always shown and required. Turn the others on or off.
                </p>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="ss-toggle"
                      checked={section.showNameField !== false}
                      onChange={(e) =>
                        update({ showNameField: e.target.checked })
                      }
                    />
                    Name
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="ss-toggle"
                      checked={section.showPhoneField !== false}
                      onChange={(e) =>
                        update({ showPhoneField: e.target.checked })
                      }
                    />
                    Phone
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="ss-toggle"
                      checked={section.showMessageField !== false}
                      onChange={(e) =>
                        update({ showMessageField: e.target.checked })
                      }
                    />
                    Message
                  </label>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">
                  Heading Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Heading text color"
                    value={section.headingColor || "#000000"}
                    onChange={(e) => update({ headingColor: e.target.value })}
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
                  />
                  <Input
                    classNames={{ inputWrapper: inputWrapperClass }}
                    variant="bordered"
                    value={section.headingColor || ""}
                    onChange={(e) =>
                      update({ headingColor: e.target.value || undefined })
                    }
                    placeholder="Default (theme text color)"
                  />
                  {section.headingColor && (
                    <button
                      type="button"
                      onClick={() => update({ headingColor: undefined })}
                      className="shrink-0 text-xs text-gray-500 underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-gray-500">
                {section.contactFormMode === "subscription"
                  ? "Submissions add the visitor's email to your contacts list and enroll them in your active welcome email series (if you have one). You are not emailed."
                  : "Submissions are emailed to your configured contact email. Email is always required; the other inputs are optional based on the toggles above."}
              </p>
            </>
          )}

          {section.type === "reviews" && shopPubkey && (
            <ReviewOrderList
              shopPubkey={shopPubkey}
              reviewOrder={section.reviewOrder || []}
              onChange={(reviewOrder) =>
                update({
                  reviewOrder: reviewOrder.length > 0 ? reviewOrder : undefined,
                })
              }
              dragItemRef={dragItemRef}
              dragOverItemRef={dragOverItemRef}
            />
          )}

          {section.type === "faq" && (
            <FaqEditor
              items={section.items || []}
              onChange={(items) => update({ items })}
            />
          )}

          {section.type === "testimonials" && (
            <TestimonialEditor
              testimonials={section.testimonials || []}
              onChange={(testimonials) => update({ testimonials })}
            />
          )}

          {section.type === "ingredients" && (
            <IngredientEditor
              items={section.ingredientItems || []}
              onChange={(ingredientItems) => update({ ingredientItems })}
            />
          )}

          {section.type === "story" && (
            <TimelineEditor
              items={section.timelineItems || []}
              onChange={(timelineItems) => update({ timelineItems })}
            />
          )}

          {section.type === "product_specifications" && (
            <>
              <SpecificationEditor
                items={section.specifications || []}
                onChange={(specifications) => update({ specifications })}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={section.mergeAutoSpecs === true}
                  onChange={(e) => update({ mergeAutoSpecs: e.target.checked })}
                />
                Also include auto-detected specs from product fields (category,
                size, condition, etc.)
              </label>
            </>
          )}

          {section.type === "product_shipping_returns" && (
            <>
              <Textarea
                label="Shipping Information"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={3}
                value={section.shippingInfo || ""}
                onChange={(e) => update({ shippingInfo: e.target.value })}
                placeholder="Leave blank to use product's shipping settings"
              />
              <Textarea
                label="Returns & Exchanges Policy"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={3}
                value={section.returnsInfo || ""}
                onChange={(e) => update({ returnsInfo: e.target.value })}
              />
            </>
          )}

          {section.type === "product_gallery" && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={section.useProductImages !== false}
                  onChange={(e) =>
                    update({ useProductImages: e.target.checked })
                  }
                />
                Include product images
              </label>
              <GalleryImageEditor
                images={section.galleryImages || []}
                onChange={(galleryImages) => update({ galleryImages })}
              />
            </>
          )}

          {section.type === "related_products" && (
            <>
              <Input
                label="Limit"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                type="number"
                min="1"
                value={
                  section.productLimit ? String(section.productLimit) : "6"
                }
                onChange={(e) =>
                  update({
                    productLimit: e.target.value
                      ? parseInt(e.target.value)
                      : undefined,
                  })
                }
              />
              <Select
                label="Layout"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.productLayout || "grid"]}
                onChange={(e) =>
                  update({
                    productLayout: e.target.value as
                      | "grid"
                      | "list"
                      | "featured",
                  })
                }
              >
                <SelectItem key="grid" className="text-black">
                  Grid
                </SelectItem>
                <SelectItem key="list" className="text-black">
                  List
                </SelectItem>
              </Select>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={section.excludeCurrentProduct !== false}
                  onChange={(e) =>
                    update({ excludeCurrentProduct: e.target.checked })
                  }
                />
                Exclude the current product
              </label>
            </>
          )}

          {section.type === "social_posts" && (
            <>
              <Select
                label="Layout"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.socialPostsLayout || "grid"]}
                onChange={(e) =>
                  update({
                    socialPostsLayout: e.target.value as "grid" | "carousel",
                  })
                }
              >
                <SelectItem key="grid" className="text-black">
                  Static Grid
                </SelectItem>
                <SelectItem key="carousel" className="text-black">
                  Moving Carousel
                </SelectItem>
              </Select>

              {(section.socialPostsLayout || "grid") === "carousel" && (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="ss-toggle"
                      checked={section.socialPostsAutoplay !== false}
                      onChange={(e) =>
                        update({ socialPostsAutoplay: e.target.checked })
                      }
                    />
                    Auto-scroll the carousel
                  </label>
                  <div>
                    <label className="mb-1 block text-xs text-gray-500">
                      Scroll Speed: {section.socialPostsSpeed ?? 40}s per loop
                    </label>
                    <input
                      type="range"
                      min="10"
                      max="120"
                      value={section.socialPostsSpeed ?? 40}
                      onChange={(e) =>
                        update({
                          socialPostsSpeed: parseInt(e.target.value),
                        })
                      }
                      className="w-full"
                    />
                  </div>
                </>
              )}

              <SocialPostsEditor
                posts={section.socialPosts || []}
                onChange={(socialPosts) => update({ socialPosts })}
              />
            </>
          )}

          {section.type === "blog" && (
            <>
              <Link
                href="/settings/blog"
                className="text-primary-green inline-block text-sm font-bold underline underline-offset-2 hover:opacity-80"
              >
                Manage your blog posts
              </Link>
              <Select
                label="Blog Layout"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.blogLayout || "grid"]}
                onChange={(e) =>
                  update({
                    blogLayout: e.target.value as "grid" | "list" | "featured",
                  })
                }
              >
                <SelectItem key="grid" className="text-black">
                  Grid
                </SelectItem>
                <SelectItem key="list" className="text-black">
                  List
                </SelectItem>
                <SelectItem key="featured" className="text-black">
                  Featured
                </SelectItem>
              </Select>
              <Select
                label="Which posts to show"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.blogPostMode || "latest"]}
                onChange={(e) =>
                  update({
                    blogPostMode:
                      e.target.value === "selected" ? "selected" : "latest",
                  })
                }
              >
                <SelectItem key="latest" className="text-black">
                  Latest posts (automatic)
                </SelectItem>
                <SelectItem key="selected" className="text-black">
                  Choose specific posts
                </SelectItem>
              </Select>
              <Input
                label={
                  section.blogPostMode === "selected"
                    ? "Max posts (optional)"
                    : "Number of latest posts (optional)"
                }
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                type="number"
                min="1"
                value={
                  section.blogPostLimit ? String(section.blogPostLimit) : ""
                }
                onChange={(e) =>
                  update({
                    blogPostLimit: e.target.value
                      ? parseInt(e.target.value)
                      : undefined,
                  })
                }
                placeholder="Show all"
              />
              {shopPubkey && (
                <div>
                  <label className="mb-1 block text-sm font-bold text-black">
                    {section.blogPostMode === "selected"
                      ? "Choose Posts"
                      : "Post Order"}
                  </label>
                  <p className="mb-2 text-xs text-gray-500">
                    {section.blogPostMode === "selected"
                      ? "Check the posts you want to show. Drag to set their order."
                      : "Drag to reorder how posts appear. Leave untouched for newest first."}
                  </p>
                  <BlogPostOrderList
                    shopPubkey={shopPubkey}
                    postRefs={section.blogPostIds || []}
                    onChange={(refs) =>
                      update({
                        blogPostIds: refs.length > 0 ? refs : undefined,
                      })
                    }
                    dragItemRef={dragItemRef}
                    dragOverItemRef={dragOverItemRef}
                    selectable={section.blogPostMode === "selected"}
                  />
                </div>
              )}
            </>
          )}

          {section.type === "comparison" && (
            <ComparisonEditor
              features={section.comparisonFeatures || []}
              columns={section.comparisonColumns || []}
              onFeaturesChange={(comparisonFeatures) =>
                update({ comparisonFeatures })
              }
              onColumnsChange={(comparisonColumns) =>
                update({ comparisonColumns })
              }
            />
          )}

          {onDuplicate && (
            <button
              className="rounded-md border border-black px-3 py-2 text-sm font-bold"
              type="button"
              onClick={onDuplicate}
            >
              Duplicate section
            </button>
          )}
          <fieldset className="grid gap-3 rounded-lg border border-zinc-200 p-3 sm:grid-cols-2">
            <legend className="px-1 text-sm font-bold">
              Responsive layout
            </legend>
            {Object.entries({
              deviceVisibility: "Show only on",
              sectionFrame: "Section frame",
              sectionSpacing: "Vertical spacing",
              ...(section.type === "hero"
                ? { heroHeight: "Hero height", heroAlign: "Hero alignment" }
                : {}),
              ...(section.type === "products"
                ? {
                    productSort: "Sort before manual pins",
                    gridDensity: "Grid density (grid & featured)",
                  }
                : {}),
            }).map(([field, label]) => {
              const key = field as keyof typeof SECTION_DESIGN_OPTIONS;
              return (
                <label key={key} className="text-xs font-semibold">
                  {label}
                  <select
                    className="mt-1 block w-full rounded-md border border-zinc-400 bg-white p-2 text-sm"
                    value={section[key] ?? ""}
                    onChange={(e) =>
                      update({ [key]: e.target.value || undefined })
                    }
                  >
                    <option value="">
                      {key === "deviceVisibility" ? "All screens" : "Default"}
                    </option>
                    {SECTION_DESIGN_OPTIONS[key].map((v) => (
                      <option key={v} value={v}>
                        {v.charAt(0).toUpperCase() + v.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
            {section.type === "products" && (
              <label className="text-xs font-semibold">
                Category filter
                <input
                  className="mt-1 block w-full rounded-md border border-zinc-400 p-2 text-sm"
                  maxLength={120}
                  placeholder="All categories"
                  value={section.productCategory ?? ""}
                  onChange={(e) =>
                    update({ productCategory: e.target.value || undefined })
                  }
                />
              </label>
            )}
          </fieldset>
          <LayoutStyleControls section={section} update={update} />
        </div>
      )}
    </div>
  );
}

// Per-section layout & styling knobs (background/text color band, alignment,
// width, image sizing). All optional — leaving a control at its default keeps
// the section's historical rendering. The width/alignment/image controls only
// appear for section types whose renderer honors them.
const TEXT_ALIGN_TYPES = new Set(["text", "about"]);
const CONTENT_WIDTH_TYPES = new Set(["text", "image", "banner_carousel"]);
const IMAGE_SIZE_TYPES = new Set(["image", "banner_carousel", "about"]);

function LayoutStyleControls({
  section,
  update,
}: {
  section: StorefrontSection;
  update: (fields: Partial<StorefrontSection>) => void;
}) {
  const [open, setOpen] = useState(
    Boolean(
      section.backgroundColor ||
      section.textColor ||
      section.textAlign ||
      section.contentWidth ||
      section.imageHeight ||
      section.imageFit ||
      section.elementOrder?.length ||
      section.imagePlacement ||
      section.headingSize ||
      section.bodySize ||
      section.imageWidth ||
      section.buttons?.length
    )
  );
  const showTextAlign = TEXT_ALIGN_TYPES.has(section.type);
  const showContentWidth = CONTENT_WIDTH_TYPES.has(section.type);
  const showImageSize = IMAGE_SIZE_TYPES.has(section.type);
  const arrangeElements = STOREFRONT_SECTION_ELEMENTS[section.type];

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 text-sm font-bold text-black"
      >
        <span className="text-xs">{open ? "▾" : "▸"}</span>
        Layout &amp; Style
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          <div>
            <label className="mb-1 block text-xs text-gray-500">
              Background Color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Section background color"
                value={section.backgroundColor || "#ffffff"}
                onChange={(e) => update({ backgroundColor: e.target.value })}
                className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
              />
              <Input
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.backgroundColor || ""}
                onChange={(e) =>
                  update({ backgroundColor: e.target.value || undefined })
                }
                placeholder="Default (theme background)"
              />
              {section.backgroundColor && (
                <button
                  type="button"
                  onClick={() => update({ backgroundColor: undefined })}
                  className="shrink-0 text-xs text-gray-500 underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500">
              Text Color
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Section text color"
                value={section.textColor || "#000000"}
                onChange={(e) => update({ textColor: e.target.value })}
                className="h-10 w-12 shrink-0 cursor-pointer rounded-md border-2 border-black bg-white p-1"
              />
              <Input
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={section.textColor || ""}
                onChange={(e) =>
                  update({ textColor: e.target.value || undefined })
                }
                placeholder="Default (theme text)"
              />
              {section.textColor && (
                <button
                  type="button"
                  onClick={() => update({ textColor: undefined })}
                  className="shrink-0 text-xs text-gray-500 underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          {showTextAlign && (
            <Select
              label="Text Alignment"
              classNames={selectClassNames}
              variant="bordered"
              selectedKeys={[section.textAlign || "default"]}
              onChange={(e) =>
                update({
                  textAlign:
                    e.target.value === "default"
                      ? undefined
                      : (e.target.value as "left" | "center" | "right"),
                })
              }
            >
              <SelectItem key="default" className="text-black">
                Default
              </SelectItem>
              <SelectItem key="left" className="text-black">
                Left
              </SelectItem>
              <SelectItem key="center" className="text-black">
                Center
              </SelectItem>
              <SelectItem key="right" className="text-black">
                Right
              </SelectItem>
            </Select>
          )}
          {showContentWidth && (
            <Select
              label="Content Width"
              classNames={selectClassNames}
              variant="bordered"
              selectedKeys={[section.contentWidth || "default"]}
              onChange={(e) =>
                update({
                  contentWidth:
                    e.target.value === "default"
                      ? undefined
                      : (e.target.value as "narrow" | "normal" | "full"),
                })
              }
            >
              <SelectItem key="default" className="text-black">
                Default
              </SelectItem>
              <SelectItem key="narrow" className="text-black">
                Narrow
              </SelectItem>
              <SelectItem key="normal" className="text-black">
                Normal
              </SelectItem>
              <SelectItem key="full" className="text-black">
                Full Width (edge to edge)
              </SelectItem>
            </Select>
          )}
          {showImageSize && (
            <div className="flex gap-3">
              <Select
                label="Image Height"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.imageHeight || "default"]}
                onChange={(e) =>
                  update({
                    imageHeight:
                      e.target.value === "default"
                        ? undefined
                        : (e.target.value as
                            | "auto"
                            | "short"
                            | "medium"
                            | "tall"),
                  })
                }
                className="flex-1"
              >
                <SelectItem key="default" className="text-black">
                  Default
                </SelectItem>
                <SelectItem key="auto" className="text-black">
                  Auto (match image shape)
                </SelectItem>
                <SelectItem key="short" className="text-black">
                  Short
                </SelectItem>
                <SelectItem key="medium" className="text-black">
                  Medium
                </SelectItem>
                <SelectItem key="tall" className="text-black">
                  Tall
                </SelectItem>
              </Select>
              <Select
                label="Image Fit"
                classNames={selectClassNames}
                variant="bordered"
                selectedKeys={[section.imageFit || "cover"]}
                onChange={(e) =>
                  update({
                    imageFit:
                      e.target.value === "cover"
                        ? undefined
                        : (e.target.value as "contain"),
                  })
                }
                className="flex-1"
              >
                <SelectItem key="cover" className="text-black">
                  Fill (crop to fit)
                </SelectItem>
                <SelectItem key="contain" className="text-black">
                  Fit (show whole image)
                </SelectItem>
              </Select>
            </div>
          )}
          {arrangeElements && (
            <>
              <div className="border-t border-gray-200 pt-3">
                <label className="mb-1 block text-xs text-gray-500">
                  Arrange Elements
                </label>
                <p className="mb-2 text-xs text-gray-400">
                  Drag to change the order the pieces of this section appear in.
                </p>
                <ElementOrderList section={section} update={update} />
              </div>
              <div className="flex gap-3">
                <Select
                  label="Heading Size"
                  classNames={selectClassNames}
                  variant="bordered"
                  selectedKeys={[section.headingSize || "default"]}
                  onChange={(e) =>
                    update({
                      headingSize:
                        e.target.value === "default"
                          ? undefined
                          : (e.target.value as "sm" | "md" | "lg" | "xl"),
                    })
                  }
                  className="flex-1"
                >
                  <SelectItem key="default" className="text-black">
                    Default
                  </SelectItem>
                  <SelectItem key="sm" className="text-black">
                    Small
                  </SelectItem>
                  <SelectItem key="md" className="text-black">
                    Medium
                  </SelectItem>
                  <SelectItem key="lg" className="text-black">
                    Large
                  </SelectItem>
                  <SelectItem key="xl" className="text-black">
                    Extra Large
                  </SelectItem>
                </Select>
                <Select
                  label="Text Size"
                  classNames={selectClassNames}
                  variant="bordered"
                  selectedKeys={[section.bodySize || "default"]}
                  onChange={(e) =>
                    update({
                      bodySize:
                        e.target.value === "default"
                          ? undefined
                          : (e.target.value as "sm" | "md" | "lg" | "xl"),
                    })
                  }
                  className="flex-1"
                >
                  <SelectItem key="default" className="text-black">
                    Default
                  </SelectItem>
                  <SelectItem key="sm" className="text-black">
                    Small
                  </SelectItem>
                  <SelectItem key="md" className="text-black">
                    Medium
                  </SelectItem>
                  <SelectItem key="lg" className="text-black">
                    Large
                  </SelectItem>
                  <SelectItem key="xl" className="text-black">
                    Extra Large
                  </SelectItem>
                </Select>
              </div>
              {arrangeElements.includes("image") && (
                <div className="flex gap-3">
                  <Select
                    label="Image Placement"
                    classNames={selectClassNames}
                    variant="bordered"
                    selectedKeys={[section.imagePlacement || "default"]}
                    onChange={(e) =>
                      update({
                        imagePlacement:
                          e.target.value === "default"
                            ? undefined
                            : (e.target.value as
                                | "left"
                                | "right"
                                | "top"
                                | "bottom"
                                | "background"),
                      })
                    }
                    className="flex-1"
                  >
                    <SelectItem key="default" className="text-black">
                      Default
                    </SelectItem>
                    <SelectItem key="left" className="text-black">
                      Left of text
                    </SelectItem>
                    <SelectItem key="right" className="text-black">
                      Right of text
                    </SelectItem>
                    <SelectItem key="top" className="text-black">
                      Top
                    </SelectItem>
                    <SelectItem key="bottom" className="text-black">
                      Bottom
                    </SelectItem>
                    <SelectItem key="background" className="text-black">
                      Background
                    </SelectItem>
                  </Select>
                  <Select
                    label="Image Width"
                    classNames={selectClassNames}
                    variant="bordered"
                    selectedKeys={[
                      section.imageWidth
                        ? String(section.imageWidth)
                        : "default",
                    ]}
                    onChange={(e) =>
                      update({
                        imageWidth:
                          e.target.value === "default"
                            ? undefined
                            : (parseInt(e.target.value, 10) as NonNullable<
                                StorefrontSection["imageWidth"]
                              >),
                      })
                    }
                    className="flex-1"
                  >
                    <SelectItem key="default" className="text-black">
                      Default
                    </SelectItem>
                    <SelectItem key="25" className="text-black">
                      25%
                    </SelectItem>
                    <SelectItem key="33" className="text-black">
                      33%
                    </SelectItem>
                    <SelectItem key="50" className="text-black">
                      50%
                    </SelectItem>
                    <SelectItem key="66" className="text-black">
                      66%
                    </SelectItem>
                    <SelectItem key="75" className="text-black">
                      75%
                    </SelectItem>
                    <SelectItem key="100" className="text-black">
                      100%
                    </SelectItem>
                  </Select>
                </div>
              )}
              {arrangeElements.includes("buttons") && (
                <SectionButtonsEditor
                  buttons={section.buttons || []}
                  onChange={(buttons) => update({ buttons })}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const ELEMENT_LABELS: Record<StorefrontSectionElement, string> = {
  heading: "Heading",
  subheading: "Subheading",
  body: "Body Text",
  image: "Image",
  buttons: "Buttons",
  content: "Content Block",
};

// Drag-reorderable list of the section's elements. Always shows the effective
// order (seller's saved order merged with the type's supported elements) so
// legacy sections start from their historical default order.
function ElementOrderList({
  section,
  update,
}: {
  section: StorefrontSection;
  update: (fields: Partial<StorefrontSection>) => void;
}) {
  const order = resolveSectionElements(section);
  const { getItemProps } = useDragReorder(order, (next) =>
    update({ elementOrder: next })
  );

  return (
    <div className="space-y-1">
      {order.map((el, idx) => {
        const { rootProps, handleProps, isDragging, isDragOver } =
          getItemProps(idx);
        return (
          <div
            key={el}
            {...rootProps}
            className={joinClassNames(
              "flex items-center gap-2 rounded border bg-white px-2 py-1.5 text-sm text-black",
              isDragOver ? "border-black" : "border-gray-200",
              isDragging ? "opacity-50" : ""
            )}
          >
            <button
              type="button"
              {...handleProps}
              className="text-gray-400 hover:text-black"
            >
              ⠿
            </button>
            {ELEMENT_LABELS[el]}
          </div>
        );
      })}
    </div>
  );
}

function SectionButtonsEditor({
  buttons,
  onChange,
}: {
  buttons: StorefrontSectionButton[];
  onChange: (next: StorefrontSectionButton[] | undefined) => void;
}) {
  const set = (next: StorefrontSectionButton[]) =>
    onChange(next.length > 0 ? next : undefined);
  const edit = (idx: number, fields: Partial<StorefrontSectionButton>) => {
    const next = [...buttons];
    next[idx] = { ...next[idx]!, ...fields };
    set(next);
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs text-gray-500">Buttons</label>
      {buttons.map((btn, idx) => (
        <div
          key={idx}
          className="space-y-2 rounded border border-gray-200 bg-white p-2"
        >
          <div className="flex items-start gap-2">
            <div className="flex-1 space-y-2">
              <Input
                label="Label"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={btn.label}
                onChange={(e) => edit(idx, { label: e.target.value })}
              />
              <Input
                label="Link"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={btn.href || ""}
                onChange={(e) =>
                  edit(idx, { href: e.target.value || undefined })
                }
                placeholder="/marketplace or https://..."
              />
            </div>
            <button
              type="button"
              onClick={() => set(buttons.filter((_, i) => i !== idx))}
              className="text-xs text-red-500"
              aria-label="Remove button"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
          <div className="flex gap-2">
            <Select
              label="Style"
              size="sm"
              classNames={selectClassNames}
              variant="bordered"
              selectedKeys={[btn.variant || "primary"]}
              onChange={(e) =>
                edit(idx, {
                  variant:
                    e.target.value === "primary"
                      ? undefined
                      : (e.target.value as "secondary" | "outline"),
                })
              }
              className="flex-1"
            >
              <SelectItem key="primary" className="text-black">
                Primary
              </SelectItem>
              <SelectItem key="secondary" className="text-black">
                Secondary
              </SelectItem>
              <SelectItem key="outline" className="text-black">
                Outline
              </SelectItem>
            </Select>
            <Select
              label="Size"
              size="sm"
              classNames={selectClassNames}
              variant="bordered"
              selectedKeys={[btn.size || "md"]}
              onChange={(e) =>
                edit(idx, {
                  size:
                    e.target.value === "md"
                      ? undefined
                      : (e.target.value as "sm" | "lg"),
                })
              }
              className="flex-1"
            >
              <SelectItem key="sm" className="text-black">
                Small
              </SelectItem>
              <SelectItem key="md" className="text-black">
                Medium
              </SelectItem>
              <SelectItem key="lg" className="text-black">
                Large
              </SelectItem>
            </Select>
            <Select
              label="Align"
              size="sm"
              classNames={selectClassNames}
              variant="bordered"
              selectedKeys={[btn.align || "default"]}
              onChange={(e) =>
                edit(idx, {
                  align:
                    e.target.value === "default"
                      ? undefined
                      : (e.target.value as "left" | "center" | "right"),
                })
              }
              className="flex-1"
            >
              <SelectItem key="default" className="text-black">
                Default
              </SelectItem>
              <SelectItem key="left" className="text-black">
                Left
              </SelectItem>
              <SelectItem key="center" className="text-black">
                Center
              </SelectItem>
              <SelectItem key="right" className="text-black">
                Right
              </SelectItem>
            </Select>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => set([...buttons, { label: "Learn More" }])}
        className="text-xs font-bold text-black underline"
      >
        + Add Button
      </button>
    </div>
  );
}

function FaqEditor({
  items,
  onChange,
}: {
  items: StorefrontFaqItem[];
  onChange: (items: StorefrontFaqItem[]) => void;
}) {
  const add = () => onChange([...items, { question: "", answer: "" }]);
  const remove = (idx: number) => onChange(items.filter((_, i) => i !== idx));
  const edit = (idx: number, field: keyof StorefrontFaqItem, value: string) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx]!, [field]: value };
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">FAQ Items</label>
      {items.map((item, idx) => (
        <div key={idx} className="rounded border border-gray-200 p-3">
          <div className="flex items-start justify-between">
            <div className="flex-1 space-y-2">
              <Input
                label="Question"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={item.question}
                onChange={(e) => edit(idx, "question", e.target.value)}
              />
              <Textarea
                label="Answer"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={2}
                value={item.answer}
                onChange={(e) => edit(idx, "answer", e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={() => remove(idx)}
              className="ml-2 text-xs text-red-500"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add FAQ Item
      </button>
    </div>
  );
}

function TestimonialEditor({
  testimonials,
  onChange,
}: {
  testimonials: StorefrontTestimonial[];
  onChange: (testimonials: StorefrontTestimonial[]) => void;
}) {
  const add = () => onChange([...testimonials, { quote: "", author: "" }]);
  const remove = (idx: number) =>
    onChange(testimonials.filter((_, i) => i !== idx));
  const edit = (idx: number, fields: Partial<StorefrontTestimonial>) => {
    const updated = [...testimonials];
    updated[idx] = { ...updated[idx]!, ...fields };
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">
        Testimonials
      </label>
      {testimonials.map((t, idx) => (
        <div key={idx} className="rounded border border-gray-200 p-3">
          <div className="flex items-start justify-between">
            <div className="flex-1 space-y-2">
              <Textarea
                label="Quote"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={2}
                value={t.quote}
                onChange={(e) => edit(idx, { quote: e.target.value })}
              />
              <div className="flex gap-2">
                <Input
                  label="Author"
                  size="sm"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  value={t.author}
                  onChange={(e) => edit(idx, { author: e.target.value })}
                  className="flex-1"
                />
                <Input
                  label="Rating (1-5)"
                  size="sm"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  type="number"
                  min="1"
                  max="5"
                  value={t.rating ? String(t.rating) : ""}
                  onChange={(e) =>
                    edit(idx, {
                      rating: e.target.value
                        ? parseInt(e.target.value)
                        : undefined,
                    })
                  }
                  className="w-24"
                />
              </div>
              <Input
                label="Author image URL (optional)"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                placeholder="https://…"
                value={t.image || ""}
                onChange={(e) =>
                  edit(idx, { image: e.target.value || undefined })
                }
              />
            </div>
            <button
              type="button"
              onClick={() => remove(idx)}
              className="ml-2 text-xs text-red-500"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Testimonial
      </button>
    </div>
  );
}

function BannerSlidesEditor({
  slides,
  onChange,
}: {
  slides: StorefrontBannerSlide[];
  onChange: (slides: StorefrontBannerSlide[]) => void;
}) {
  const add = () => onChange([...slides, { image: "" }]);
  const remove = (idx: number) => onChange(slides.filter((_, i) => i !== idx));
  const edit = (idx: number, fields: Partial<StorefrontBannerSlide>) => {
    const updated = [...slides];
    updated[idx] = { ...updated[idx]!, ...fields };
    onChange(updated);
  };
  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= slides.length) return;
    const updated = [...slides];
    const [item] = updated.splice(idx, 1);
    updated.splice(target, 0, item!);
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">Slides</label>
      {slides.map((slide, idx) => (
        <div
          key={idx}
          className="space-y-2 rounded-lg border border-gray-200 p-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500">
              Slide {idx + 1}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => move(idx, -1)}
                disabled={idx === 0}
                className="text-xs text-gray-400 hover:text-black disabled:opacity-30"
                aria-label="Move slide up"
              >
                ▲
              </button>
              <button
                type="button"
                onClick={() => move(idx, 1)}
                disabled={idx === slides.length - 1}
                className="text-xs text-gray-400 hover:text-black disabled:opacity-30"
                aria-label="Move slide down"
              >
                ▼
              </button>
              <button
                type="button"
                onClick={() => remove(idx)}
                className="text-xs text-red-500"
              >
                <XMarkIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />
              </button>
            </div>
          </div>
          {slide.image && (
            <DelayedImage
              src={slide.image}
              alt=""
              className="h-24 w-full rounded-md object-cover"
            />
          )}
          <div className="flex items-center gap-2">
            <Input
              label="Image URL"
              size="sm"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              value={slide.image}
              onChange={(e) => edit(idx, { image: e.target.value })}
              className="flex-1"
            />
            <FileUploaderButton
              className="rounded-lg border-2 border-black bg-white px-3 py-2 text-xs font-bold text-black"
              imgCallbackOnUpload={(url) => edit(idx, { image: url })}
            >
              Upload
            </FileUploaderButton>
          </div>
          <Input
            label="Heading (optional)"
            size="sm"
            classNames={{ inputWrapper: inputWrapperClass }}
            variant="bordered"
            value={slide.heading || ""}
            onChange={(e) => edit(idx, { heading: e.target.value })}
          />
          <Input
            label="Subheading (optional)"
            size="sm"
            classNames={{ inputWrapper: inputWrapperClass }}
            variant="bordered"
            value={slide.subheading || ""}
            onChange={(e) => edit(idx, { subheading: e.target.value })}
          />
          <div className="flex items-center gap-2">
            <Input
              label="Button Text (optional)"
              size="sm"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              value={slide.ctaText || ""}
              onChange={(e) => edit(idx, { ctaText: e.target.value })}
              className="flex-1"
            />
            <Input
              label="Button Link"
              size="sm"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              value={slide.ctaLink || ""}
              onChange={(e) => edit(idx, { ctaLink: e.target.value })}
              placeholder="#products"
              className="flex-1"
            />
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Slide
      </button>
    </div>
  );
}

function IngredientEditor({
  items,
  onChange,
}: {
  items: StorefrontIngredientItem[];
  onChange: (items: StorefrontIngredientItem[]) => void;
}) {
  const add = () => onChange([...items, { name: "" }]);
  const remove = (idx: number) => onChange(items.filter((_, i) => i !== idx));
  const edit = (idx: number, fields: Partial<StorefrontIngredientItem>) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx]!, ...fields };
    onChange(updated);
  };

  const getVisualMode = (
    item: StorefrontIngredientItem
  ): "none" | "emoji" | "image" => {
    if (item.emoji !== undefined) return "emoji";
    if (item.image !== undefined) return "image";
    return "none";
  };

  const setVisualMode = (idx: number, mode: "none" | "emoji" | "image") => {
    if (mode === "emoji") {
      edit(idx, { emoji: items[idx]!.emoji || "🥛", image: undefined });
    } else if (mode === "image") {
      edit(idx, { image: items[idx]!.image || "", emoji: undefined });
    } else {
      edit(idx, { image: undefined, emoji: undefined });
    }
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">
        Ingredient Items
      </label>
      {items.map((item, idx) => {
        const mode = getVisualMode(item);
        return (
          <div key={idx} className="rounded-lg border border-gray-200 p-3">
            <div className="flex items-center gap-2">
              {mode === "emoji" && (
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-2xl">
                  {item.emoji}
                </span>
              )}
              {mode === "image" && item.image && (
                <DelayedImage
                  src={item.image}
                  alt={item.name}
                  className="h-10 w-10 rounded-full object-cover"
                />
              )}
              <Input
                label="Name"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={item.name}
                onChange={(e) => edit(idx, { name: e.target.value })}
                className="flex-1"
              />
              <Input
                label="Description"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={item.description || ""}
                onChange={(e) => edit(idx, { description: e.target.value })}
                className="flex-1"
              />
              <button
                type="button"
                onClick={() => remove(idx)}
                className="text-xs text-red-500"
              >
                <XMarkIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />
              </button>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xs text-gray-500">Visual:</span>
              <div className="flex rounded-md border border-gray-300">
                <button
                  type="button"
                  onClick={() => setVisualMode(idx, "none")}
                  className={joinClassNames(
                    "rounded-l-md px-2 py-1 text-xs font-medium",
                    mode === "none"
                      ? "bg-gray-800 text-white"
                      : "text-gray-500 hover:bg-gray-100"
                  )}
                >
                  None
                </button>
                <button
                  type="button"
                  onClick={() => setVisualMode(idx, "emoji")}
                  className={joinClassNames(
                    "border-x border-gray-300 px-2 py-1 text-xs font-medium",
                    mode === "emoji"
                      ? "bg-gray-800 text-white"
                      : "text-gray-500 hover:bg-gray-100"
                  )}
                >
                  Emoji
                </button>
                <button
                  type="button"
                  onClick={() => setVisualMode(idx, "image")}
                  className={joinClassNames(
                    "rounded-r-md px-2 py-1 text-xs font-medium",
                    mode === "image"
                      ? "bg-gray-800 text-white"
                      : "text-gray-500 hover:bg-gray-100"
                  )}
                >
                  Image
                </button>
              </div>
              {mode === "emoji" && (
                <Input
                  label="Emoji"
                  size="sm"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  value={item.emoji || ""}
                  onChange={(e) => edit(idx, { emoji: e.target.value })}
                  className="w-20"
                />
              )}
              {mode === "image" && (
                <div className="flex flex-1 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Input
                      label="Image URL"
                      size="sm"
                      classNames={{ inputWrapper: inputWrapperClass }}
                      variant="bordered"
                      value={item.image || ""}
                      onChange={(e) => edit(idx, { image: e.target.value })}
                      className="flex-1"
                    />
                    <FileUploaderButton
                      className="rounded-lg border-2 border-black bg-white px-3 py-2 text-xs font-bold text-black"
                      imgCallbackOnUpload={(url) => edit(idx, { image: url })}
                    >
                      Upload
                    </FileUploaderButton>
                  </div>
                  <p className="text-xs text-gray-500">
                    Recommended: 400 × 400 px (square, fits the circle)
                  </p>
                </div>
              )}
            </div>
          </div>
        );
      })}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Item
      </button>
    </div>
  );
}

function TimelineEditor({
  items,
  onChange,
}: {
  items: StorefrontTimelineItem[];
  onChange: (items: StorefrontTimelineItem[]) => void;
}) {
  const add = () => onChange([...items, { heading: "", body: "" }]);
  const remove = (idx: number) => onChange(items.filter((_, i) => i !== idx));
  const edit = (idx: number, fields: Partial<StorefrontTimelineItem>) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx]!, ...fields };
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">
        Timeline Items
      </label>
      {items.map((item, idx) => (
        <div key={idx} className="rounded border border-gray-200 p-3">
          <div className="flex items-start justify-between">
            <div className="flex-1 space-y-2">
              <Input
                label="Year / Label"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={item.year || ""}
                onChange={(e) => edit(idx, { year: e.target.value })}
              />
              <Input
                label="Heading"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={item.heading}
                onChange={(e) => edit(idx, { heading: e.target.value })}
              />
              <Textarea
                label="Body"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={2}
                value={item.body}
                onChange={(e) => edit(idx, { body: e.target.value })}
              />
              <Input
                label="Image URL (optional)"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                placeholder="https://…"
                value={item.image || ""}
                onChange={(e) =>
                  edit(idx, { image: e.target.value || undefined })
                }
              />
            </div>
            <button
              type="button"
              onClick={() => remove(idx)}
              className="ml-2 text-xs text-red-500"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Timeline Entry
      </button>
    </div>
  );
}

function ComparisonEditor({
  features,
  columns,
  onFeaturesChange,
  onColumnsChange,
}: {
  features: string[];
  columns: StorefrontComparisonColumn[];
  onFeaturesChange: (features: string[]) => void;
  onColumnsChange: (columns: StorefrontComparisonColumn[]) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <label className="mb-2 block text-sm font-bold text-gray-700">
          Features (Rows)
        </label>
        {features.map((f, idx) => (
          <div key={idx} className="mb-2 flex items-center gap-2">
            <Input
              size="sm"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              value={f}
              onChange={(e) => {
                const updated = [...features];
                updated[idx] = e.target.value;
                onFeaturesChange(updated);
              }}
              className="flex-1"
            />
            <button
              type="button"
              onClick={() =>
                onFeaturesChange(features.filter((_, i) => i !== idx))
              }
              className="text-xs text-red-500"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => onFeaturesChange([...features, ""])}
          className="text-sm font-bold text-blue-600 hover:underline"
        >
          + Add Feature
        </button>
      </div>
      <div>
        <label className="mb-2 block text-sm font-bold text-gray-700">
          Columns
        </label>
        {columns.map((col, colIdx) => (
          <div key={colIdx} className="mb-3 rounded border border-gray-200 p-3">
            <div className="mb-2 flex items-center justify-between">
              <Input
                label="Column Heading"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={col.heading}
                onChange={(e) => {
                  const updated = [...columns];
                  updated[colIdx] = {
                    ...updated[colIdx]!,
                    heading: e.target.value,
                  };
                  onColumnsChange(updated);
                }}
                className="flex-1"
              />
              <button
                type="button"
                onClick={() =>
                  onColumnsChange(columns.filter((_, i) => i !== colIdx))
                }
                className="ml-2 text-xs text-red-500"
              >
                <XMarkIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />
              </button>
            </div>
            {features.map((f, rowIdx) => (
              <Input
                key={rowIdx}
                label={f || `Row ${rowIdx + 1}`}
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                value={col.values[rowIdx] || ""}
                onChange={(e) => {
                  const updated = [...columns];
                  const vals = [...(updated[colIdx]!.values || [])];
                  vals[rowIdx] = e.target.value;
                  updated[colIdx] = { ...updated[colIdx]!, values: vals };
                  onColumnsChange(updated);
                }}
                className="mb-1"
              />
            ))}
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            onColumnsChange([...columns, { heading: "", values: [] }])
          }
          className="text-sm font-bold text-blue-600 hover:underline"
        >
          + Add Column
        </button>
      </div>
    </div>
  );
}

function ProductOrderList({
  sellerProducts,
  productIds,
  heroProductId,
  layout,
  onChange,
  dragItemRef,
  dragOverItemRef,
}: {
  sellerProducts: ProductData[];
  productIds: string[];
  heroProductId?: string;
  layout: "grid" | "list" | "featured";
  onChange: (ids: string[]) => void;
  dragItemRef: React.MutableRefObject<number | null>;
  dragOverItemRef: React.MutableRefObject<number | null>;
}) {
  const orderedProducts = (() => {
    if (productIds.length === 0) return sellerProducts;
    const idMap = new Map(sellerProducts.map((p) => [p.id, p]));
    const ordered: ProductData[] = [];
    for (const id of productIds) {
      const p = idMap.get(id);
      if (p) ordered.push(p);
    }
    for (const p of sellerProducts) {
      if (!productIds.includes(p.id)) ordered.push(p);
    }
    return ordered;
  })();

  const handleDragStart = (idx: number) => {
    dragItemRef.current = idx;
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    dragOverItemRef.current = idx;
  };

  const handleDrop = () => {
    if (dragItemRef.current === null || dragOverItemRef.current === null)
      return;
    if (dragItemRef.current === dragOverItemRef.current) return;
    const items = [...orderedProducts];
    const [dragged] = items.splice(dragItemRef.current, 1);
    items.splice(dragOverItemRef.current, 0, dragged!);
    onChange(items.map((p) => p.id));
    dragItemRef.current = null;
    dragOverItemRef.current = null;
  };

  const moveProduct = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= orderedProducts.length) return;
    const items = [...orderedProducts];
    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved!);
    onChange(items.map((p) => p.id));
  };

  if (orderedProducts.length === 0) {
    return <p className="text-xs text-gray-400 italic">No products found.</p>;
  }

  return (
    <div className="max-h-64 space-y-1 overflow-y-auto rounded border border-gray-200 p-2">
      {orderedProducts.map((product, idx) => {
        const isHero =
          layout === "featured" &&
          (heroProductId ? product.id === heroProductId : idx === 0);
        return (
          <div
            key={product.id}
            draggable
            onDragStart={() => handleDragStart(idx)}
            onDragOver={(e) => handleDragOver(e, idx)}
            onDrop={handleDrop}
            className={joinClassNames(
              "flex cursor-grab items-center gap-2 rounded px-2 py-1.5 text-sm transition-colors active:cursor-grabbing",
              isHero
                ? "border border-blue-300 bg-blue-50"
                : "border border-transparent hover:bg-gray-50"
            )}
          >
            <span className="flex flex-col gap-0.5 text-xs text-gray-400">
              <button
                type="button"
                onClick={() => moveProduct(idx, idx - 1)}
                disabled={idx === 0}
                className="leading-none hover:text-black disabled:opacity-30"
              >
                &#9650;
              </button>
              <button
                type="button"
                onClick={() => moveProduct(idx, idx + 1)}
                disabled={idx === orderedProducts.length - 1}
                className="leading-none hover:text-black disabled:opacity-30"
              >
                &#9660;
              </button>
            </span>
            <span className="text-xs text-gray-400">&#9776;</span>
            {product.images?.[0] && (
              <img
                src={product.images[0]}
                alt={product.title}
                className="h-8 w-8 shrink-0 rounded object-cover"
              />
            )}
            <span className="flex-1 truncate font-medium text-black">
              {product.title}
            </span>
            {isHero && (
              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-bold text-blue-700">
                HERO
              </span>
            )}
            <span className="text-xs text-gray-500">
              {product.price
                ? formatWithCommas(Number(product.price), product.currency)
                : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function BlogPostOrderList({
  shopPubkey,
  postRefs,
  onChange,
  dragItemRef,
  dragOverItemRef,
  selectable = false,
}: {
  shopPubkey: string;
  postRefs: string[];
  onChange: (refs: string[]) => void;
  dragItemRef: React.MutableRefObject<number | null>;
  dragOverItemRef: React.MutableRefObject<number | null>;
  selectable?: boolean;
}) {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!shopPubkey) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/storefront/blog-posts?pubkey=${encodeURIComponent(shopPubkey)}`
        );
        if (!res.ok) {
          if (!cancelled) setLoaded(true);
          return;
        }
        const events = (await res.json()) as NostrEvent[];
        const parsed = (Array.isArray(events) ? events : [])
          .map((e) => parseBlogPostEvent(e))
          .filter((p): p is BlogPost => p !== null);
        if (!cancelled) {
          setPosts(dedupeLatestBlogPosts(parsed));
          setLoaded(true);
        }
      } catch {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shopPubkey]);

  const orderedPosts = (() => {
    if (postRefs.length === 0) return posts;
    const ordered: BlogPost[] = [];
    const used = new Set<string>();
    for (const ref of postRefs) {
      const match = posts.find((p) => p.dTag === ref || p.id === ref);
      if (match && !used.has(match.id)) {
        ordered.push(match);
        used.add(match.id);
      }
    }
    for (const p of posts) {
      if (!used.has(p.id)) ordered.push(p);
    }
    return ordered;
  })();

  const isSelected = (post: BlogPost) =>
    postRefs.includes(post.dTag) || postRefs.includes(post.id);

  // In ordering mode emit the full ordered list; in selection mode emit only
  // the chosen posts (their order within the list is preserved).
  const emitOrder = (items: BlogPost[]) => {
    if (selectable) {
      onChange(items.filter(isSelected).map((p) => p.dTag));
    } else {
      onChange(items.map((p) => p.dTag));
    }
  };

  const toggleSelected = (post: BlogPost) => {
    if (isSelected(post)) {
      onChange(postRefs.filter((r) => r !== post.dTag && r !== post.id));
    } else {
      onChange([...postRefs, post.dTag]);
    }
  };

  const handleDrop = () => {
    if (dragItemRef.current === null || dragOverItemRef.current === null)
      return;
    if (dragItemRef.current === dragOverItemRef.current) return;
    const items = [...orderedPosts];
    const [dragged] = items.splice(dragItemRef.current, 1);
    items.splice(dragOverItemRef.current, 0, dragged!);
    emitOrder(items);
    dragItemRef.current = null;
    dragOverItemRef.current = null;
  };

  const movePost = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= orderedPosts.length) return;
    const items = [...orderedPosts];
    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved!);
    emitOrder(items);
  };

  if (!loaded) {
    return <p className="text-xs text-gray-400 italic">Loading posts…</p>;
  }
  if (orderedPosts.length === 0) {
    return (
      <p className="text-xs text-gray-400 italic">
        No blog posts yet. Publish a post first.
      </p>
    );
  }

  return (
    <div className="max-h-64 space-y-1 overflow-y-auto rounded border border-gray-200 p-2">
      {orderedPosts.map((post, idx) => (
        <div
          key={post.id}
          draggable
          onDragStart={() => {
            dragItemRef.current = idx;
          }}
          onDragOver={(e) => {
            e.preventDefault();
            dragOverItemRef.current = idx;
          }}
          onDrop={handleDrop}
          className="flex cursor-grab items-center gap-2 rounded border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-gray-50 active:cursor-grabbing"
        >
          {selectable && (
            <input
              type="checkbox"
              checked={isSelected(post)}
              onChange={() => toggleSelected(post)}
              onClick={(e) => e.stopPropagation()}
              className="h-4 w-4 shrink-0 rounded border-gray-300"
            />
          )}
          <span className="flex flex-col gap-0.5 text-xs text-gray-400">
            <button
              type="button"
              onClick={() => movePost(idx, idx - 1)}
              disabled={idx === 0}
              className="leading-none hover:text-black disabled:opacity-30"
            >
              &#9650;
            </button>
            <button
              type="button"
              onClick={() => movePost(idx, idx + 1)}
              disabled={idx === orderedPosts.length - 1}
              className="leading-none hover:text-black disabled:opacity-30"
            >
              &#9660;
            </button>
          </span>
          <span className="text-xs text-gray-400">&#9776;</span>
          {post.image && (
            <DelayedImage
              src={post.image}
              alt={post.title}
              className="h-8 w-8 shrink-0 rounded object-cover"
            />
          )}
          <span className="flex-1 truncate font-medium text-black">
            {post.title}
          </span>
        </div>
      ))}
    </div>
  );
}

interface ReviewItem {
  key: string;
  reviewerPubkey: string;
  productDTag: string;
  comment: string;
  isPositive: boolean;
}

function ReviewOrderList({
  shopPubkey,
  reviewOrder,
  onChange,
  dragItemRef,
  dragOverItemRef,
}: {
  shopPubkey: string;
  reviewOrder: string[];
  onChange: (keys: string[]) => void;
  dragItemRef: React.MutableRefObject<number | null>;
  dragOverItemRef: React.MutableRefObject<number | null>;
}) {
  const reviewsContext = useContext(ReviewsContext);

  const allReviews: ReviewItem[] = (() => {
    const merchantProducts =
      reviewsContext?.productReviewsData?.get(shopPubkey);
    if (!merchantProducts) return [];

    const reviews: ReviewItem[] = [];
    for (const [productDTag, productReviews] of merchantProducts.entries()) {
      for (const [reviewerPubkey, reviewData] of productReviews.entries()) {
        const commentEntry = reviewData.find(([cat]) => cat === "comment");
        const thumbEntry = reviewData.find(([_, __, cat]) => cat === "thumb");
        reviews.push({
          key: `${productDTag}:${reviewerPubkey}`,
          reviewerPubkey,
          productDTag,
          comment: commentEntry?.[1] || "",
          isPositive: thumbEntry?.[1] === "1",
        });
      }
    }
    return reviews;
  })();

  const orderedReviews = (() => {
    if (reviewOrder.length === 0) return allReviews;
    const reviewMap = new Map(allReviews.map((r) => [r.key, r]));
    const ordered: ReviewItem[] = [];
    for (const key of reviewOrder) {
      const review = reviewMap.get(key);
      if (review) {
        ordered.push(review);
        reviewMap.delete(key);
      }
    }
    for (const review of reviewMap.values()) {
      ordered.push(review);
    }
    return ordered;
  })();

  const handleDragStart = (idx: number) => {
    dragItemRef.current = idx;
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    dragOverItemRef.current = idx;
  };

  const handleDrop = () => {
    if (dragItemRef.current === null || dragOverItemRef.current === null)
      return;
    if (dragItemRef.current === dragOverItemRef.current) return;
    const items = [...orderedReviews];
    const [dragged] = items.splice(dragItemRef.current, 1);
    items.splice(dragOverItemRef.current, 0, dragged!);
    onChange(items.map((r) => r.key));
    dragItemRef.current = null;
    dragOverItemRef.current = null;
  };

  const moveReview = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= orderedReviews.length) return;
    const items = [...orderedReviews];
    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved!);
    onChange(items.map((r) => r.key));
  };

  if (orderedReviews.length === 0) {
    return (
      <p className="text-xs text-gray-400 italic">
        No reviews yet. Reviews will appear here once customers leave feedback.
      </p>
    );
  }

  return (
    <div>
      <label className="mb-1 block text-sm font-bold text-black">
        Review Order
      </label>
      <p className="mb-2 text-xs text-gray-500">
        Drag to reorder how reviews appear on your storefront.
      </p>
      <div className="max-h-64 space-y-1 overflow-y-auto rounded border border-gray-200 p-2">
        {orderedReviews.map((review, idx) => (
          <div
            key={review.key}
            draggable
            onDragStart={() => handleDragStart(idx)}
            onDragOver={(e) => handleDragOver(e, idx)}
            onDrop={handleDrop}
            className="flex cursor-grab items-center gap-2 rounded border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-gray-50 active:cursor-grabbing"
          >
            <span className="flex flex-col gap-0.5 text-xs text-gray-400">
              <button
                type="button"
                onClick={() => moveReview(idx, idx - 1)}
                disabled={idx === 0}
                className="leading-none hover:text-black disabled:opacity-30"
              >
                &#9650;
              </button>
              <button
                type="button"
                onClick={() => moveReview(idx, idx + 1)}
                disabled={idx === orderedReviews.length - 1}
                className="leading-none hover:text-black disabled:opacity-30"
              >
                &#9660;
              </button>
            </span>
            <span className="text-xs text-gray-400">&#9776;</span>
            <span
              className={joinClassNames(
                "shrink-0 rounded px-1.5 py-0.5 text-xs font-bold",
                review.isPositive
                  ? "bg-green-100 text-green-700"
                  : "bg-red-100 text-red-700"
              )}
            >
              {review.isPositive ? (
                <HandThumbUpIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />
              ) : (
                <HandThumbDownIcon
                  aria-hidden="true"
                  className="inline h-[1em] w-[1em] align-[-0.125em]"
                />
              )}
            </span>
            <span className="flex-1 truncate text-black">
              {review.comment
                ? `"${review.comment.slice(0, 60)}${
                    review.comment.length > 60 ? "..." : ""
                  }"`
                : "(no comment)"}
            </span>
            <span className="shrink-0 text-xs text-gray-400">
              {review.reviewerPubkey.slice(0, 8)}...
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SpecificationEditor({
  items,
  onChange,
}: {
  items: StorefrontSpecificationItem[];
  onChange: (items: StorefrontSpecificationItem[]) => void;
}) {
  const add = () => onChange([...items, { label: "", value: "" }]);
  const remove = (idx: number) => onChange(items.filter((_, i) => i !== idx));
  const edit = (idx: number, fields: Partial<StorefrontSpecificationItem>) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx]!, ...fields };
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">
        Specifications
      </label>
      <p className="text-xs text-gray-500">
        Leave empty to auto-generate from product fields (condition, location,
        categories, sizes, etc.).
      </p>
      {items.map((item, idx) => (
        <div key={idx} className="flex items-start gap-2">
          <Input
            label="Label"
            size="sm"
            classNames={{ inputWrapper: inputWrapperClass }}
            variant="bordered"
            value={item.label}
            onChange={(e) => edit(idx, { label: e.target.value })}
            className="flex-1"
          />
          <Input
            label="Value"
            size="sm"
            classNames={{ inputWrapper: inputWrapperClass }}
            variant="bordered"
            value={item.value}
            onChange={(e) => edit(idx, { value: e.target.value })}
            className="flex-1"
          />
          <button
            type="button"
            onClick={() => remove(idx)}
            className="mt-2 text-xs text-red-500"
          >
            <XMarkIcon
              aria-hidden="true"
              className="inline h-[1em] w-[1em] align-[-0.125em]"
            />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Specification
      </button>
    </div>
  );
}

function GalleryImageEditor({
  images,
  onChange,
}: {
  images: string[];
  onChange: (images: string[]) => void;
}) {
  const add = (url: string) => onChange([...images, url]);
  const remove = (idx: number) => onChange(images.filter((_, i) => i !== idx));
  const dnd = useDragReorder(images, onChange);

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">
        Additional Gallery Images
      </label>
      {images.map((url, idx) => {
        const drag = dnd.getItemProps(idx);
        return (
          <div
            key={idx}
            {...drag.rootProps}
            className={joinClassNames(
              "flex items-center gap-2 rounded transition-all",
              drag.isDragging ? "opacity-40" : "",
              drag.isDragOver ? "ring-2 ring-blue-400 ring-offset-1" : ""
            )}
          >
            <button
              type="button"
              {...drag.handleProps}
              className="text-base leading-none text-gray-400 select-none hover:text-black"
            >
              ⋮⋮
            </button>
            {url && /^https?:\/\/|^data:image\//i.test(url) && (
              <DelayedImage
                src={url}
                alt=""
                className="h-10 w-10 shrink-0 rounded object-cover"
              />
            )}
            <Input
              size="sm"
              classNames={{ inputWrapper: inputWrapperClass }}
              variant="bordered"
              value={url}
              onChange={(e) => {
                const updated = [...images];
                updated[idx] = e.target.value;
                onChange(updated);
              }}
              className="flex-1"
            />
            <button
              type="button"
              onClick={() => remove(idx)}
              className="text-xs text-red-500"
              aria-label="Remove image"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
        );
      })}
      <FileUploaderButton
        className="rounded-lg border-2 border-black bg-white px-3 py-2 text-sm font-bold text-black"
        imgCallbackOnUpload={(url) => add(url)}
      >
        Upload Image
      </FileUploaderButton>
      <p className="text-xs text-gray-500">
        Recommended: 1200 × 1200 px (square) for the product gallery grid.
      </p>
    </div>
  );
}

const SOCIAL_POST_PLATFORMS: {
  value: StorefrontSocialPostPlatform;
  label: string;
}[] = [
  { value: "instagram", label: "Instagram" },
  { value: "x", label: "X (Twitter)" },
  { value: "facebook", label: "Facebook" },
  { value: "youtube", label: "YouTube" },
  { value: "tiktok", label: "TikTok" },
  { value: "telegram", label: "Telegram" },
  { value: "website", label: "Website / Blog" },
  { value: "other", label: "Other" },
];

function SocialPostsEditor({
  posts,
  onChange,
}: {
  posts: StorefrontSocialPost[];
  onChange: (posts: StorefrontSocialPost[]) => void;
}) {
  const add = () => onChange([...posts, { platform: "instagram", url: "" }]);
  const remove = (idx: number) => onChange(posts.filter((_, i) => i !== idx));
  const edit = (idx: number, fields: Partial<StorefrontSocialPost>) => {
    const updated = [...posts];
    updated[idx] = { ...updated[idx]!, ...fields };
    onChange(updated);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-gray-700">
        Social Posts
      </label>
      <p className="text-xs text-gray-500">
        Add links to your posts on Instagram, TikTok, X, YouTube, etc. Each card
        links out to the original post.
      </p>
      {posts.map((post, idx) => (
        <div key={idx} className="rounded border border-gray-200 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 space-y-2">
              <div className="flex gap-2">
                <Select
                  label="Platform"
                  size="sm"
                  classNames={selectClassNames}
                  variant="bordered"
                  selectedKeys={[post.platform]}
                  onChange={(e) =>
                    edit(idx, {
                      platform: e.target.value as StorefrontSocialPostPlatform,
                    })
                  }
                  className="w-40"
                >
                  {SOCIAL_POST_PLATFORMS.map((p) => (
                    <SelectItem key={p.value} className="text-black">
                      {p.label}
                    </SelectItem>
                  ))}
                </Select>
                <Input
                  label="Post URL"
                  size="sm"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  value={post.url}
                  onChange={(e) => edit(idx, { url: e.target.value })}
                  placeholder="https://instagram.com/p/..."
                  className="flex-1"
                />
              </div>
              <Textarea
                label="Caption (optional)"
                size="sm"
                classNames={{ inputWrapper: inputWrapperClass }}
                variant="bordered"
                minRows={2}
                value={post.caption || ""}
                onChange={(e) => edit(idx, { caption: e.target.value })}
              />
              <div className="flex gap-2">
                <Input
                  label="Author / Handle (optional)"
                  size="sm"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  value={post.author || ""}
                  onChange={(e) => edit(idx, { author: e.target.value })}
                  placeholder="@yourfarm"
                  className="flex-1"
                />
                <Input
                  label="Thumbnail URL (optional)"
                  size="sm"
                  classNames={{ inputWrapper: inputWrapperClass }}
                  variant="bordered"
                  value={post.image || ""}
                  onChange={(e) => edit(idx, { image: e.target.value })}
                  className="flex-1"
                />
                <FileUploaderButton
                  className="mt-5 rounded-lg border-2 border-black bg-white px-3 py-2 text-xs font-bold text-black"
                  imgCallbackOnUpload={(url) => edit(idx, { image: url })}
                >
                  Upload
                </FileUploaderButton>
              </div>
            </div>
            <button
              type="button"
              onClick={() => remove(idx)}
              className="text-xs text-red-500"
              aria-label="Remove post"
            >
              <XMarkIcon
                aria-hidden="true"
                className="inline h-[1em] w-[1em] align-[-0.125em]"
              />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-sm font-bold text-blue-600 hover:underline"
      >
        + Add Social Post
      </button>
    </div>
  );
}

function DelayedImage({
  src,
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement>) {
  const url = useDebounce(src, 300);
  return <img {...props} src={url} />;
}
function BadgeTileEditor({
  section: s,
  update,
}: {
  section: StorefrontSection;
  update: (v: Partial<StorefrontSection>) => void;
}) {
  const claims = s.claims || [],
    tiles = s.tiles || [];
  if (s.type === "claims")
    return (
      <div className="space-y-3">
        <p className="text-sm">Add 3–5 short claims with an icon or symbol.</p>
        {claims.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              className="max-w-24"
              label="Icon"
              maxLength={16}
              value={item.icon}
              onValueChange={(icon) =>
                update({
                  claims: claims.map((c, j) => (i === j ? { ...c, icon } : c)),
                })
              }
            />
            <Input
              label="Claim"
              maxLength={64}
              value={item.label}
              onValueChange={(label) =>
                update({
                  claims: claims.map((c, j) => (i === j ? { ...c, label } : c)),
                })
              }
            />
            <button
              type="button"
              onClick={() =>
                update({ claims: claims.filter((_, j) => j !== i) })
              }
            >
              Remove
            </button>
          </div>
        ))}
        {claims.length < 5 && (
          <button
            type="button"
            className="text-sm font-bold underline"
            onClick={() =>
              update({ claims: [...claims, { icon: "✓", label: "" }] })
            }
          >
            Add claim
          </button>
        )}
      </div>
    );
  return (
    <div className="space-y-3">
      <label>
        Tile aspect ratio{" "}
        <select
          value={s.tileRatio || "1:1"}
          onChange={(e) =>
            update({
              tileRatio: e.target.value as StorefrontSection["tileRatio"],
            })
          }
        >
          {["1:1", "4:5", "16:9"].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      <p className="text-sm">
        Add 2–4 photos. Match each category to your product listings.
      </p>
      {tiles.map((tile, i) => {
        const patch = (image: string) =>
          update({
            tiles: tiles.map((t, j) => (i === j ? { ...t, image } : t)),
          });
        return (
          <div key={i} className="space-y-2 rounded-lg border p-3">
            <Input
              label="Category"
              maxLength={120}
              value={tile.category}
              onValueChange={(category) =>
                update({
                  tiles: tiles.map((t, j) =>
                    i === j ? { ...t, category } : t
                  ),
                })
              }
            />
            <Input label="Photo URL" value={tile.image} onValueChange={patch} />
            <div className="flex justify-between">
              <FileUploaderButton
                className="font-bold"
                imgCallbackOnUpload={patch}
              >
                Upload photo
              </FileUploaderButton>
              <button
                type="button"
                onClick={() =>
                  update({ tiles: tiles.filter((_, j) => j !== i) })
                }
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
      {tiles.length < 4 && (
        <button
          type="button"
          className="text-sm font-bold underline"
          onClick={() =>
            update({ tiles: [...tiles, { category: "", image: "" }] })
          }
        >
          Add collection
        </button>
      )}
    </div>
  );
}
