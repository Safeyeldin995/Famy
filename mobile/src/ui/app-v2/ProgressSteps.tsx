import { View } from "react-native";
import { colors, space } from "../theme";

/** Four-segment booking progress (app-v2). `step` is 1-based; filled segments are `index < step`. */
export function ProgressSteps({
  total,
  step,
  accentColor,
}: {
  total: number;
  step: number;
  accentColor: string;
}) {
  return (
    <View style={{ flexDirection: "row", gap: space.sm - 2, flex: 1 }}>
      {Array.from({ length: total }, (_, index) => (
        <View
          key={index}
          style={{
            flex: 1,
            height: 4,
            borderRadius: 2,
            backgroundColor: index < step ? accentColor : colors.border,
          }}
        />
      ))}
    </View>
  );
}
