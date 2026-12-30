import { useContext, type PropsWithChildren, type ReactNode } from "react";
import { CatalogAppearance, catalogTheme } from "./catalog-appearance";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type KeyboardTypeOptions,
} from "react-native";

import {
  neoShadow,
  neoShadowPressed,
  sellerFonts,
  sellerThemeTokens,
} from "@/theme/tokens";

export function ScreenScrollView({
  children,
  catalog = false,
  adjustForKeyboard = false,
}: PropsWithChildren<{ catalog?: boolean; adjustForKeyboard?: boolean }>) {
  return (
    <CatalogAppearance.Provider value={catalog}>
      <ScrollView
        style={
          catalog ? { backgroundColor: catalogTheme.background } : undefined
        }
        contentContainerStyle={[
          styles.screen,
          catalog && { backgroundColor: catalogTheme.background },
        ]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={adjustForKeyboard}
      >
        {children}
      </ScrollView>
    </CatalogAppearance.Provider>
  );
}

export function ScreenTitle({
  eyebrow,
  title,
  description,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
}) {
  const catalog = useContext(CatalogAppearance);
  return (
    <View style={styles.titleBlock}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Text style={[styles.title, catalog && { color: catalogTheme.text }]}>
        {title}
      </Text>
      {description ? (
        <Text style={styles.description}>{description}</Text>
      ) : null}
    </View>
  );
}

export function SellerCard({
  title,
  description,
  children,
}: PropsWithChildren<{
  title?: string;
  description?: string;
}>) {
  const catalog = useContext(CatalogAppearance);
  return (
    <View
      style={[
        styles.card,
        catalog && {
          borderColor: catalogTheme.border,
          borderWidth: 2,
          borderRadius: 8,
          backgroundColor: catalogTheme.surface,
        },
      ]}
    >
      <View style={styles.cardHeader}>
        <Text
          style={[styles.cardTitle, catalog && { color: catalogTheme.text }]}
        >
          {title}
        </Text>
        {description ? (
          <Text style={styles.cardDescription}>{description}</Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function SellerField({
  label,
  value,
  placeholder,
  onChangeText,
  multiline = false,
  keyboardType = "default",
  autoCapitalize = "sentences",
  secureTextEntry = false,
  maxLength,
  editable = true,
  error,
  onFocus,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  secureTextEntry?: boolean;
  maxLength?: number;
  editable?: boolean;
  error?: string;
  onFocus?: () => void;
}) {
  const catalog = useContext(CatalogAppearance);
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[
          styles.fieldInput,
          catalog && {
            color: catalogTheme.text,
            borderColor: catalogTheme.border,
            borderWidth: 2,
            backgroundColor: catalogTheme.surface,
            borderRadius: 6,
          },
          multiline ? styles.fieldTextarea : null,
          error ? styles.fieldError : null,
        ]}
        accessibilityLabel={label}
        editable={editable}
        accessibilityState={{ disabled: !editable }}
        value={value}
        onChangeText={onChangeText}
        onFocus={onFocus}
        placeholder={placeholder}
        placeholderTextColor={sellerThemeTokens.mutedText}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        secureTextEntry={secureTextEntry}
        maxLength={maxLength}
        textAlignVertical={multiline ? "top" : "center"}
      />
      {error ? <Text style={styles.fieldErrorText}>{error}</Text> : null}
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  leadingIcon,
  variant = "primary",
  disabled = false,
  loading = false,
}: {
  label: string;
  onPress: () => void;
  leadingIcon?: ReactNode;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  loading?: boolean;
}) {
  const catalog = useContext(CatalogAppearance);
  const isPrimary = variant === "primary";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        isPrimary ? styles.buttonPrimary : styles.buttonSecondary,
        catalog && {
          borderColor: catalogTheme.border,
          borderWidth: 2,
          borderRadius: 6,
          backgroundColor: isPrimary
            ? catalogTheme.primary
            : catalogTheme.surface,
        },
        disabled || loading ? styles.buttonDisabled : null,
        pressed && !(disabled || loading) ? styles.buttonPressed : null,
      ]}
      disabled={disabled || loading}
      onPress={onPress}
    >
      {loading ? (
        <ActivityIndicator
          color={
            isPrimary ? sellerThemeTokens.surface : sellerThemeTokens.primary
          }
        />
      ) : (
        <View style={styles.buttonContent}>
          {leadingIcon}
          <Text
            style={[
              styles.buttonLabel,
              isPrimary
                ? styles.buttonLabelPrimary
                : styles.buttonLabelSecondary,
              catalog && {
                color: isPrimary ? catalogTheme.surface : catalogTheme.text,
              },
            ]}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function StatusPill({
  tone,
  label,
}: {
  tone: "success" | "warning" | "danger" | "neutral";
  label: string;
}) {
  if (tone === "neutral" || tone === "success")
    return <Text style={styles.plainStatus}>{label}</Text>;
  const toneStyle = tone === "warning" ? styles.pillWarning : styles.pillDanger;
  return (
    <View style={[styles.pill, toneStyle]}>
      <Text style={styles.pillLabel}>{label}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDescription}>{description}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    padding: 20,
    gap: 16,
    backgroundColor: sellerThemeTokens.background,
  },
  titleBlock: {
    gap: 8,
  },
  eyebrow: {
    color: sellerThemeTokens.primary,
    fontSize: 13,
    fontFamily: sellerFonts.semibold,
  },
  title: {
    color: sellerThemeTokens.text,
    fontSize: 30,
    fontFamily: sellerFonts.extrabold,
    lineHeight: 36,
  },
  description: {
    color: sellerThemeTokens.mutedText,
    fontSize: 16,
    fontFamily: sellerFonts.regular,
    lineHeight: 24,
  },
  card: {
    gap: 14,
    padding: 18,
    backgroundColor: sellerThemeTokens.surface,
    borderColor: sellerThemeTokens.border,
    borderWidth: 2,
    borderRadius: 6,
    ...neoShadow,
  },
  cardHeader: {
    gap: 6,
  },
  cardTitle: {
    color: sellerThemeTokens.text,
    fontSize: 19,
    fontFamily: sellerFonts.bold,
  },
  cardDescription: {
    color: sellerThemeTokens.mutedText,
    fontSize: 14,
    fontFamily: sellerFonts.regular,
    lineHeight: 20,
  },
  fieldWrap: {
    gap: 8,
  },
  fieldLabel: {
    color: sellerThemeTokens.text,
    fontSize: 14,
    fontFamily: sellerFonts.bold,
  },
  fieldInput: {
    minHeight: 52,
    borderWidth: 2,
    borderColor: sellerThemeTokens.border,
    borderRadius: 6,
    backgroundColor: sellerThemeTokens.surface,
    paddingHorizontal: 14,
    color: sellerThemeTokens.text,
    fontSize: 15,
    fontFamily: sellerFonts.regular,
  },
  fieldTextarea: {
    minHeight: 132,
    paddingTop: 14,
  },
  fieldError: {
    borderColor: sellerThemeTokens.danger,
  },
  fieldErrorText: {
    color: sellerThemeTokens.danger,
    fontSize: 13,
  },
  button: {
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: sellerThemeTokens.black,
    alignItems: "center",
    justifyContent: "center",
    ...neoShadow,
  },
  buttonContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  buttonPrimary: {
    backgroundColor: sellerThemeTokens.primary,
  },
  buttonSecondary: {
    backgroundColor: sellerThemeTokens.surface,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonPressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
    ...neoShadowPressed,
  },
  buttonLabel: {
    fontSize: 15,
    fontFamily: sellerFonts.bold,
  },
  buttonLabelPrimary: {
    color: sellerThemeTokens.surface,
  },
  buttonLabelSecondary: {
    color: sellerThemeTokens.text,
  },
  pill: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: sellerThemeTokens.black,
  },
  pillWarning: {
    backgroundColor: "#F8EFD9",
  },
  pillDanger: {
    backgroundColor: "#FBE8E6",
  },
  plainStatus: {
    color: sellerThemeTokens.text,
    fontSize: 14,
    fontFamily: sellerFonts.regular,
  },
  pillLabel: {
    color: sellerThemeTokens.text,
    fontSize: 12,
    fontFamily: sellerFonts.bold,
  },
  emptyState: {
    gap: 8,
    padding: 18,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: sellerThemeTokens.border,
    backgroundColor: sellerThemeTokens.subduedSurface,
    ...neoShadow,
  },
  emptyTitle: {
    color: sellerThemeTokens.text,
    fontSize: 18,
    fontFamily: sellerFonts.bold,
  },
  emptyDescription: {
    color: sellerThemeTokens.mutedText,
    fontSize: 15,
    fontFamily: sellerFonts.regular,
    lineHeight: 22,
  },
});
