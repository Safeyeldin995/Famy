import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Check } from "lucide-react-native";
import { Text } from "../Text";
import { colors, radius, selectionControl, shadow, space } from "../theme";
export function BookingServiceCard({
  selected,
  title,
  subtitle,
  icon,
  trailing,
  children,
  onPress,
}: {
  selected: boolean;
  title: string;
  subtitle: string;
  icon: ReactNode;
  trailing?: string;
  children?: ReactNode;
  onPress: () => void;
}) {
  return (
    <View
      style={{
        borderRadius: radius.card,
        padding: space.lg,
        gap: space.lg,
        ...(selected ? selectionControl.selected : { backgroundColor: colors.surface, borderWidth: 2, borderColor: "transparent", ...shadow.card }),
      }}
    >
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={title}
        accessibilityState={{ checked: selected }}
        onPress={onPress}
        style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 44 }}
      >
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            backgroundColor: selected ? colors.brandTint : colors.surface2,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {icon}
        </View>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text weight="bold">{title}</Text>
          <Text size="xs" tone="muted">
            {subtitle}
          </Text>
        </View>
        {trailing ? (
          <Text weight="heavy" tone="brand">
            {trailing}
          </Text>
        ) : null}
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 8,
            borderWidth: 2,
            borderColor: selected ? colors.brand : colors.border,
            backgroundColor: selected ? colors.brandTint : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {selected && <Check size={14} color={colors.brand} />}
        </View>
      </Pressable>
      {selected && children}
    </View>
  );
}
