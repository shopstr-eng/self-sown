import { useState } from "react";
import {
  applyStallTemplate,
  STALL_TEMPLATES,
  TEMPLATE_GROUPS,
  TEMPLATE_MODES,
  TEMPLATE_WARNING,
  MODE_DETAILS,
  type TemplateMode,
  type StorefrontConfig,
  type StallBrand,
} from "@self-sown/domain";

export default function TemplateGallery({
  draft,
  brand,
  onChange,
}: {
  draft: StorefrontConfig;
  brand: StallBrand;
  onChange: (draft: StorefrontConfig) => void;
}) {
  const [group, setGroup] = useState("All");
  const [theme, setTheme] = useState(STALL_TEMPLATES[0]!);
  const [palette, setPalette] = useState(theme);
  const [mode, setMode] = useState<TemplateMode>("style");
  const [undo, setUndo] = useState<{
    before: StorefrontConfig;
    after: StorefrontConfig;
    name: string;
  }>();
  const preview = applyStallTemplate(draft, brand, theme, palette, mode);
  // Undo only while the fields this application touched are still unchanged.
  const canUndo =
    undo &&
    (Object.keys(undo.after) as (keyof StorefrontConfig)[]).every(
      (key) => draft[key] === undo.after[key]
    );
  return (
    <details className="mb-6 rounded-lg border-2 border-black bg-white p-4 text-black">
      <summary className="cursor-pointer text-base font-bold">
        Template gallery ({STALL_TEMPLATES.length} designs)
      </summary>
      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap gap-2">
          {TEMPLATE_GROUPS.map((g) => (
            <button
              type="button"
              key={g}
              aria-pressed={group === g}
              onClick={() => setGroup(g)}
              className="rounded-full border border-black px-3 py-1 text-sm font-semibold aria-pressed:bg-black aria-pressed:text-white"
            >
              {g}
            </button>
          ))}
        </div>
        <div className="grid max-h-80 grid-cols-2 gap-3 overflow-y-auto p-1 lg:grid-cols-3">
          {STALL_TEMPLATES.filter(
            (t) => group === "All" || t.group === group
          ).map((t) => {
            const [primary, secondary, , background, text] = t.palette;
            return (
              <button
                type="button"
                key={t.name}
                aria-pressed={theme === t}
                onClick={() => {
                  setTheme(t);
                  setPalette(t);
                }}
                className="overflow-hidden rounded-lg border border-zinc-300 text-left aria-pressed:ring-2 aria-pressed:ring-black"
              >
                <span
                  aria-hidden
                  className="block p-2"
                  style={{ background, color: text }}
                >
                  <span
                    className="mb-2 block h-1 w-1/3 rounded"
                    style={{
                      background: text,
                      marginInline: t.logo === "left" ? 0 : "auto",
                    }}
                  />
                  <span
                    className="block truncate px-2 py-4 text-sm font-bold"
                    style={{
                      background: secondary,
                      color: background,
                      fontFamily: [
                        "Playfair Display",
                        "Bitter",
                        "Merriweather",
                        "PT Serif",
                        "Crimson Text",
                      ].includes(t.fonts[0])
                        ? "Georgia,serif"
                        : "sans-serif",
                      textAlign:
                        t.sections[0] === "heroLeft"
                          ? "left"
                          : t.sections[0] === "heroRight"
                            ? "right"
                            : "center",
                    }}
                  >
                    {brand.name || t.name}
                  </span>
                  <span
                    className={
                      t.layout === "list"
                        ? "mt-1 grid h-8 gap-1"
                        : "mt-1 flex h-8 gap-1"
                    }
                  >
                    {[1, 2, 3].map((n) => (
                      <span
                        key={n}
                        className="flex-1 rounded-xs"
                        style={{
                          background: n === 1 ? primary : secondary + "33",
                          flexGrow: n === 1 && t.layout === "featured" ? 3 : 1,
                        }}
                      />
                    ))}
                  </span>
                </span>
                <span className="block px-2 py-2 text-xs font-bold">
                  {t.name}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-sm">
          <strong>{theme.name}</strong>
          <span className="mt-1 block">{theme.description}</span>
          <span className="mt-1 block">
            {theme.fonts.join(" / ")}
            <span className="ml-3">{theme.layout}</span>
          </span>
        </p>
        <div>
          <p className="mb-2 text-sm font-bold">Palette {palette.name}</p>
          <div className="flex flex-wrap gap-2">
            {STALL_TEMPLATES.map((t) => (
              <button
                key={t.name}
                type="button"
                aria-label={t.name + " palette"}
                title={t.name}
                aria-pressed={palette === t}
                onClick={() => setPalette(t)}
                className="flex overflow-hidden rounded border border-zinc-200 aria-pressed:ring-2 aria-pressed:ring-black"
              >
                {t.palette.slice(0, 3).map((c) => (
                  <span key={c} style={{ background: c }} className="h-7 w-4" />
                ))}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {TEMPLATE_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
              className="aria-pressed:bg-primary-yellow rounded-md border border-black px-3 py-2 text-xs font-bold"
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-sm">{MODE_DETAILS[mode]}</p>
        {mode === "home" && (
          <p className="text-xs font-medium capitalize">
            {preview.sections
              ?.map((s) => s.heading || s.type.replace("_", " "))
              .join(" → ")}
          </p>
        )}
        <button
          type="button"
          className="rounded-md bg-black px-4 py-2 text-sm font-bold text-white"
          onClick={() => {
            if (mode === "home" && !window.confirm(TEMPLATE_WARNING)) return;
            setUndo({
              before: draft,
              after: {
                ...preview,
                landingPageMode: preview.landingPageMode ?? "default",
                landingProductDTag: preview.landingProductDTag ?? "",
              },
              name: mode === "palette" ? palette.name : theme.name,
            });
            onChange(preview);
          }}
        >
          Apply to draft
        </button>
        {canUndo && (
          <p role="status" className="text-sm">
            {undo.name} applied.{" "}
            <button
              type="button"
              className="font-bold underline"
              onClick={() => {
                onChange(undo.before);
                setUndo(undefined);
              }}
            >
              Undo template
            </button>
          </p>
        )}
      </div>
    </details>
  );
}
