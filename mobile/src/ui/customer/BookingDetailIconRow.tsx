import type { LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Text } from "../Text";
import { colors, space } from "../theme";

export function BookingDetailIconRow({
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
        paddingVertical: space.sm,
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
            minHeight: 72,
            alignItems: "center",
            justifyContent: "center",
            gap: space.xs,
          }}
        >
          <Icon size={22} color={colors.ink} />
          <Text size="caption" weight="bold" style={{ textAlign: "center" }}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}