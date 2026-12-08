import { StyleSheet } from "react-native";
import { colors, radius, shadow, space } from "@/ui/theme";

export const proCard = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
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