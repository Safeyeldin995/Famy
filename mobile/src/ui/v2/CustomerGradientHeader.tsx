import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, space } from "../theme";

/** Soft brand-to-cream header band (account, help, home-adjacent chrome). */
export function CustomerGradientHeader({ children }: { children: ReactNode }) {
  return (
    <LinearGradient
      colors={[colors.brandTint, colors.background]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={styles.root}
    >
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingBottom: space.md,
  },
});