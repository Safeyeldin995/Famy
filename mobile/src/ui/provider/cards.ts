import { StyleSheet } from "react-native";
import { colors, shadow, space } from "@/ui/theme";

export const proCard = StyleSheet.create({
  card: {
    borderRadius: 20,
    backgroundColor: colors.surface,
    padding: space.lg,
    gap: space.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 44,
    paddingVertical: space.xs,
  },
  dock: {
    backgroundColor: colors.surface,
    padding: space.lg,
    gap: space.sm,
    ...shadow.sticky,
  },
});