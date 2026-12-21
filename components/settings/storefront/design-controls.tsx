import { useState, useEffect, useRef } from "react";
import {
  TOKEN_CHOICES,
  TOKEN_FLAGS,
  TOKEN_COLORS,
  cleanTokens,
  familyPattern,
  contrastRatio,
  readableInk,
  type DesignTokens,
  type StorefrontSection,
} from "@self-sown/domain";
const control =
  "mt-1 w-full rounded-lg border-2 border-black bg-white px-3 py-2 text-sm text-black";
export function InsertPosition({
  sections,
  value,
  onChange,
}: {
  sections: StorefrontSection[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="mb-3 block text-sm font-semibold">
      Insert section
      <select
        className={control}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Default position</option>
        <option value="0">At the start</option>
        {sections.map((s, i) => (
          <option key={s.id} value={i + 1}>
            After {i + 1}. {s.heading || s.type}
          </option>
        ))}
      </select>
    </label>
  );
}
export function ContrastWarning({
  bg,
  text,
  fix,
}: {
  bg: string;
  text: string;
  fix: (v: string) => void;
}) {
  const ratio = contrastRatio(bg, text);
  return ratio < 4.5 ? (
    <div
      role="status"
      className="my-2 rounded-md border border-amber-700 bg-amber-50 p-3 text-sm text-amber-950"
    >
      Low contrast: {ratio.toFixed(2)}:1. WCAG AA needs 4.5:1 for normal text.{" "}
      <button
        type="button"
        className="font-bold underline"
        onClick={() => fix(readableInk(bg))}
      >
        Auto-fix text color
      </button>
    </div>
  ) : null;
}
export function FontPicker({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (font: string) => void;
}) {
  const [name, setName] = useState(value),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const previous = useRef(value);
  useEffect(() => {
    input.current?.setCustomValidity(
      error ||
        (name.trim() !== value ? "Wait for Google Fonts verification." : "")
    );
  }, [name, value, error]);
  useEffect(() => {
    if (previous.current !== value) {
      previous.current = value;
      setName(value);
      setError("");
      return;
    }
    const font = name.trim();
    setError("");
    if (font === value) return;
    if (!font || options.includes(font)) {
      onChange(font);
      return;
    }
    if (!familyPattern.test(font)) {
      setError("Use a Google Fonts family name, without a URL.");
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void fetch(
        `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}&display=swap`,
        { signal: abort.signal }
      )
        .then(async (r) => {
          if (!r.ok || !(await r.text()).includes("@font-face")) throw Error();
          if (!abort.signal.aborted) onChange(font);
        })
        .catch(() => {
          if (!abort.signal.aborted)
            setError(
              "Could not verify this family. Check its Google Fonts spelling or choose a preset. The previous font is still active."
            );
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [name, value, options, onChange]);
  return (
    <label className="block text-sm font-medium">
      {label} Google Font
      <input
        className={control}
        ref={input}
        list={label + "-families"}
        placeholder="Choose or type a family"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <datalist id={label + "-families"}>
        {options.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <span role="status" className="text-xs text-red-800">
        {error || (name.trim() !== value ? "Checking family…" : "")}
      </span>
    </label>
  );
}
export function TokenEditor({
  value = {},
  onChange,
}: {
  value?: DesignTokens;
  onChange: (v?: DesignTokens) => void;
}) {
  function set(key: string, v: unknown) {
    onChange(cleanTokens({ ...value, [key]: v }));
  }
  const sections = {
    "Surfaces & spacing": [
      "cardRadius",
      "cardBorderWidth",
      "cardBorderColor",
      "shadowStyle",
      "shadowColor",
      "layoutWidth",
      "sectionRhythm",
    ],
    "Button style": [
      "buttonShape",
      "buttonVariant",
      "buttonWeight",
      "buttonUppercase",
    ],
    Typography: [
      "headingWeight",
      "headingTracking",
      "typeScale",
      "eyebrowUppercase",
      "marqueeUppercase",
    ],
  } as const;
  return (
    <div className="mb-6 space-y-3">
      {Object.entries(sections).map(([title, keys]) => (
        <details
          className="rounded-lg border-2 border-black bg-white p-4 text-black"
          key={title}
        >
          <summary className="cursor-pointer font-bold">{title}</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {keys.map((k) => (
              <label key={k} className="text-sm font-semibold capitalize">
                {k.replace(/([A-Z])/g, " $1")}
                {TOKEN_COLORS.some((c) => c === k) ? (
                  <span className="flex items-center gap-2">
                    <input
                      className="mt-1 h-10 w-16"
                      type="color"
                      value={String(value[k] || "#000000")}
                      onChange={(e) => set(k, e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => set(k, undefined)}
                      className="text-xs underline"
                    >
                      Reset
                    </button>
                  </span>
                ) : (
                  <select
                    className={control}
                    value={String(value[k] ?? "")}
                    onChange={(e) =>
                      set(
                        k,
                        e.target.value && TOKEN_FLAGS.some((c) => c === k)
                          ? e.target.value === "true"
                          : e.target.value
                      )
                    }
                  >
                    <option value="">Inherit</option>
                    {k in TOKEN_CHOICES ? (
                      TOKEN_CHOICES[k as keyof typeof TOKEN_CHOICES].map(
                        (v) => <option key={v}>{v}</option>
                      )
                    ) : (
                      <>
                        <option value="true">On</option>
                        <option value="false">Off</option>
                      </>
                    )}
                  </select>
                )}
              </label>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
