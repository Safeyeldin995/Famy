import type { ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, radius, space } from "@/ui/theme";

/** Customer Home / Account / Help header band (app-v4). */
export function BrandGradientHeader({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <LinearGradient
      colors={[colors.brandGradientStart, colors.brandGradientEnd]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.gradient, style]}
    >
      <SafeAreaView edges={["top"]}>{children}</SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  gradient: {
    paddingBottom: space.xxxl + space.md,
    borderBottomStartRadius: radius.sheet,
    borderBottomEndRadius: radius.sheet,
  },
});