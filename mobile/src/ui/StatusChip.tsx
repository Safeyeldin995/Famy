import { StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { radius, space } from "./theme";
import { statusChipStyle } from "./customer/statusChipStyle";

export function StatusChip({ label, status }: { label: string; status: string }) {
  const tone = statusChipStyle(status);
  return (
    <View style={[styles.chip, { backgroundColor: tone.backgroundColor }]}>
      <Text size="caption" weight="bold" style={{ color: tone.color }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: "flex-start",
    minHeight: 28,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    justifyContent: "center",
  },
});