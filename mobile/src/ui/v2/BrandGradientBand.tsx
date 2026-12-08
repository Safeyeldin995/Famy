import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, radius } from "../theme";

/** Pink brand gradient band (Home, Account, Help headers — app v4). */
export function BrandGradientBand({
  children,
  testID,
}: {
  children: ReactNode;
  testID?: string;
}) {
  return (
    <LinearGradient
      testID={testID}
      colors={[colors.brand, colors.brandGradientEnd]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.band}
    >
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  band: {
    borderBottomLeftRadius: radius.headerCurve,
    borderBottomRightRadius: radius.headerCurve,
    paddingBottom: 24,
  },
});