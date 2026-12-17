import { useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import {
  applyStallTemplate,
  STALL_TEMPLATES,
  TEMPLATE_GROUPS,
  TEMPLATE_MODES,
  TEMPLATE_WARNING,
  MODE_DETAILS,
  type TemplateMode,
  type StorefrontConfig,
} from "@self-sown/domain";
import { DesignScreen } from "@/components/design-screen";
import { OptionChips, DesignHint } from "@/components/design-controls";
import { ActionButton, SellerCard } from "@/components/seller-ui";
import { useSellerProfile } from "@/hooks/use-seller-bootstrap";
import { useSessionStore } from "@/stores/session-store";
import { useStorefrontDesignStore } from "@/lib/storefront-design-store";

export default function TemplateScreen() {
  const session = useSessionStore((s) => s.session);
  const profile = useSellerProfile(session?.pubkey).data?.content;
  const { draft, update, saving } = useStorefrontDesignStore();
  const [group, setGroup] = useState("All");
  const [theme, setTheme] = useState(STALL_TEMPLATES[0]!);
  const [palette, setPalette] = useState(theme);
  const [mode, setMode] = useState<TemplateMode>("style");
  const [undo, setUndo] = useState<{
    before: StorefrontConfig;
    after: StorefrontConfig;
    name: string;
  }>();
  const preview = applyStallTemplate(
    draft,
    {
      name: profile?.name ?? "",
      about: profile?.about ?? "",
      banner: profile?.ui?.banner ?? "",
      picture: profile?.ui?.picture ?? "",
    },
    theme,
    palette,
    mode
  );
  function apply() {
    if (
      useStorefrontDesignStore.getState().draft !== draft ||
      useStorefrontDesignStore.getState().saving
    )
      return;
    setUndo({
      before: draft,
      after: preview,
      name: mode === "palette" ? palette.name : theme.name,
    });
    update(() => preview);
  }
  return (
    <DesignScreen
      title="Template gallery"
      description="Try a style in your draft. Only Save design publishes your changes."
    >
      <SellerCard>
        <OptionChips
          label="Collection"
          value={group}
          options={TEMPLATE_GROUPS.map((value) => ({ value, label: value }))}
          allowUnset={false}
          onChange={(v) => setGroup(v ?? "All")}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {STALL_TEMPLATES.filter(
            (t) => group === "All" || t.group === group
          ).map((t) => {
            const [primary, secondary, , background, text] = t.palette;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: t === theme }}
                accessibilityLabel={t.name}
                key={t.name}
                onPress={() => {
                  setTheme(t);
                  setPalette(t);
                }}
                style={{
                  width: "48%",
                  padding: 6,
                  borderRadius: 10,
                  borderWidth: 2,
                  borderColor: t === theme ? "#161616" : "#DDD",
                  backgroundColor: background,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontWeight: "bold",
                    color: background,
                    backgroundColor: secondary,
                    paddingVertical: 16,
                    paddingHorizontal: 5,
                    textAlign:
                      t.sections[0] === "heroLeft"
                        ? "left"
                        : t.sections[0] === "heroRight"
                          ? "right"
                          : "center",
                  }}
                >
                  {profile?.name || t.name}
                </Text>
                <View
                  style={{
                    flexDirection: t.layout === "list" ? "column" : "row",
                    height: 30,
                    gap: 3,
                    marginVertical: 5,
                  }}
                >
                  {[1, 2, 3].map((n) => (
                    <View
                      key={n}
                      style={{
                        backgroundColor: n === 1 ? primary : secondary + "33",
                        flex: n === 1 && t.layout === "featured" ? 3 : 1,
                      }}
                    />
                  ))}
                </View>
                <Text style={{ color: text, fontWeight: "bold" }}>
                  {t.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text>
          {theme.name} · {theme.description}
        </Text>
        <DesignHint text={theme.fonts.join(" / ") + " · " + theme.layout} />
        <Text style={{ fontWeight: "bold" }}>Palette · {palette.name}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {STALL_TEMPLATES.map((t) => (
            <Pressable
              key={t.name}
              accessibilityRole="button"
              accessibilityLabel={t.name + " palette"}
              accessibilityState={{ selected: t === palette }}
              onPress={() => setPalette(t)}
              style={{
                flexDirection: "row",
                padding: 2,
                borderWidth: 2,
                borderRadius: 6,
                borderColor: t === palette ? "black" : "#DDD",
              }}
            >
              {t.palette.slice(0, 3).map((c) => (
                <View
                  key={c}
                  style={{ backgroundColor: c, width: 17, height: 34 }}
                />
              ))}
            </Pressable>
          ))}
        </View>
        <OptionChips
          label="Apply"
          options={[...TEMPLATE_MODES]}
          value={mode}
          allowUnset={false}
          onChange={(v) => setMode(v ?? "style")}
        />
        <DesignHint text={MODE_DETAILS[mode]} />
        {mode === "home" ? (
          <Text>
            {preview.sections
              ?.map((s) => s.heading || s.type.replace("_", " "))
              .join(" → ")}
          </Text>
        ) : null}
        <ActionButton
          label="Apply to draft"
          disabled={!profile || saving}
          onPress={() => {
            if (mode !== "home") apply();
            else
              Alert.alert("Replace homepage?", TEMPLATE_WARNING, [
                { text: "Cancel", style: "cancel" },
                { text: "Replace draft", style: "destructive", onPress: apply },
              ]);
          }}
        />
        {undo && draft === undo.after ? (
          <ActionButton
            label={"Undo " + undo.name}
            disabled={saving}
            variant="secondary"
            onPress={() => {
              update(() => undo.before);
              setUndo(undefined);
            }}
          />
        ) : null}
      </SellerCard>
    </DesignScreen>
  );
}
