import type { LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

export function ActionIconRow({
  items,
}: {
  items: { key: string; Icon: LucideIcon; label: string; onPress: () => void; testID?: string }[];
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        gap: space.sm,
      }}
    >
      {items.map(({ key, Icon, label, onPress, testID }) => (
        <Pressable
          key={key}
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          style={{
            flex: 1,
            alignItems: "center",
            gap: space.xs,
          }}
        >
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: radius.pill,
              backgroundColor: colors.surface,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon size={22} color={colors.ink} />
          </View>
          <Text size="caption" tone="muted" style={{ textAlign: "center" }}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
