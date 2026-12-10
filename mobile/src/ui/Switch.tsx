import { Pressable, View } from "react-native";
import { colors, space } from "./theme";

/**
 * Single toggle look for the whole app: brand track when on, knob toward the
 * logical end (alignSelf flex-end mirrors with the layout direction, so RTL
 * puts the knob on the left when on, like the platform switch).
 */
export function SwitchTrack({
  on,
  disabled,
  onColor = colors.brand,
}: {
  on: boolean;
  disabled?: boolean;
  /** Track colour when on. Brand by default; the provider availability switch is green. */
  onColor?: string;
}) {
  return (
    <View
      style={{
        width: 48,
        height: 28,
        borderRadius: 14,
        padding: space.xs,
        backgroundColor: on ? onColor : colors.border,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          backgroundColor: colors.surface,
          alignSelf: on ? "flex-end" : "flex-start",
        }}
      />
    </View>
  );
}

export function Switch({
  value,
  onValueChange,
  disabled,
  accessibilityLabel,
  testID,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={{ minHeight: 44, minWidth: 48, justifyContent: "center" }}
    >
      <SwitchTrack on={value} disabled={disabled} />
    </Pressable>
  );
}
