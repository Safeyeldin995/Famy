import { View } from "react-native";
import { colors, radius, space } from "../theme";

/** Four-segment booking progress (app v2). */
export function ProgressSteps({
  step,
  total,
  accentColor,
  testID = "booking-progress-bar",
}: {
  step: number;
  total: number;
  accentColor: string;
  testID?: string;
}) {
  const segments = Math.max(1, total);
  const filled = Math.min(segments, Math.max(0, step));
  return (
    <View
      testID={testID}
      style={{ flex: 1, flexDirection: "row", gap: space.sm, paddingStart: space.md }}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: total, now: step }}
    >
      {Array.from({ length: segments }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 4,
            borderRadius: radius.sm,
            backgroundColor: i < filled ? accentColor : colors.border,
          }}
        />
      ))}
    </View>
  );
}
