import { Pressable, StyleSheet, View } from "react-native";
import type { ComponentType } from "react";
import { Text } from "./Text";
import { colors, radius, shadow, space } from "./theme";

type IconType = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** Two-option pill switch (same look as the web login). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  brandSelection = false,
  inkSelection = false,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: IconType; badgeCount?: number }[];
  brandSelection?: boolean;
  /** Bookings tabs: white track, ink fill on the active segment. */
  inkSelection?: boolean;
}) {
  const pill = brandSelection || inkSelection;
  return (
    <View
      style={[
        styles.track,
        pill && { borderRadius: radius.pill, padding: space.xs, gap: space.xs },
        inkSelection && { backgroundColor: colors.surface },
      ]}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.item,
              pill && { borderRadius: radius.pill, minHeight: 40 },
              inkSelection && !active && { backgroundColor: "transparent" },
              active && (inkSelection ? styles.inkActive : styles.active),
              pressed && { opacity: 0.75 },
            ]}
          >
            {Icon ? (
              <Icon
                size={16}
                strokeWidth={2.4}
                color={active ? (inkSelection ? colors.brandForeground : colors.brand) : colors.muted}
              />
            ) : null}
            <Text
              size={pill ? "label" : "md"}
              weight="heavy"
              tone={
                active && inkSelection ? "inverse" : active && !brandSelection ? "default" : "muted"
              }
              style={active && brandSelection ? { color: colors.brand } : undefined}
            >
              {option.label}
            </Text>
            {option.badgeCount != null && option.badgeCount > 0 ? (
              <View
                style={{
                  minWidth: 22,
                  paddingHorizontal: space.sm,
                  paddingVertical: space.xs,
                  borderRadius: 999,
                  backgroundColor: colors.brand,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text size="xs" weight="heavy" tone="inverse">
                  {String(option.badgeCount)}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    gap: space.xs,
    padding: space.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
  },
  item: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  active: { backgroundColor: colors.surface, ...shadow.card, shadowOpacity: 0.06 },
  inkActive: { backgroundColor: colors.ink },
});
