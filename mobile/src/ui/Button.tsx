import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { Text } from "./Text";
import { colors, radius, shadow, space } from "./theme";

type Variant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  label,
  accessibilityLabel,
  onPress,
  variant = "primary",
  disabled,
  loading,
  icon,
  style,
  testID,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  style?: ViewStyle;
  testID?: string;
}) {
  const inactive = disabled || loading;
  const labelTone = inactive
    ? "muted"
    : variant === "primary"
      ? "inverse"
      : variant === "danger"
        ? "danger"
        : variant === "ghost"
          ? "link"
          : "default";
  return (
    <Pressable
      testID={testID}
      disabled={!!inactive}
      aria-disabled={!!inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        styles.base,
        variant === "primary" && styles.primary,
        variant === "secondary" && styles.secondary,
        variant === "danger" && styles.danger,
        inactive && variant === "primary" && styles.disabled,
        inactive && variant === "secondary" && styles.secondaryDisabled,
        pressed && !inactive && variant === "primary" && styles.primaryPressed,
        pressed && !inactive && variant !== "primary" && styles.pressed,
        style,
      ]}
    >
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator
            color={variant === "primary" ? colors.brandForeground : colors.ink}
            style={{ marginEnd: space.sm }}
          />
        ) : null}
        {icon}
        <Text size="label" weight="bold" tone={labelTone}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
  },
  primary: { backgroundColor: colors.brand, ...shadow.primaryButton },
  primaryPressed: { backgroundColor: colors.brandPressed },
  secondary: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  danger: { backgroundColor: "transparent" },
  disabled: {
    backgroundColor: colors.disabledFill,
    borderWidth: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  secondaryDisabled: {
    backgroundColor: colors.disabledFill,
    borderColor: colors.disabledFill,
  },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    flexShrink: 1,
  },
});