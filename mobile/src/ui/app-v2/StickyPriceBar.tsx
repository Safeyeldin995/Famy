import { View, type ViewStyle } from "react-native";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, metrics, radius, shadow, space } from "@/ui/theme";

export function StickyPriceBar({
  lead,
  price,
  priceHint,
  buttonLabel,
  onPress,
  buttonDisabled,
  style,
}: {
  lead?: string;
  price: string;
  priceHint?: string;
  buttonLabel: string;
  onPress: () => void;
  buttonDisabled?: boolean;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: space.lg,
          paddingTop: space.md + 2,
          paddingBottom: metrics.stickyBarPaddingBottom,
          backgroundColor: colors.surface,
          borderTopStartRadius: radius.stickyTop,
          borderTopEndRadius: radius.stickyTop,
          ...shadow.sticky,
        },
        style,
      ]}
    >
      <View style={{ flex: 1, gap: space.xs }}>
        {lead ? (
          <Text size="caption" tone="muted">
            {lead}
          </Text>
        ) : null}
        <View
          style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: space.xs }}
        >
          <Text size="h2" weight="bold">
            {price}
          </Text>
          {priceHint ? (
            <Text size="caption" tone="muted">
              {priceHint}
            </Text>
          ) : null}
        </View>
      </View>
      <Button
        label={buttonLabel}
        onPress={onPress}
        disabled={buttonDisabled}
        style={{ minWidth: 190, flexShrink: 0 }}
      />
    </View>
  );
}
