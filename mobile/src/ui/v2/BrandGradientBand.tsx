import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, radius } from "../theme";

/**
 * Pink brand band (Home, Account, Help headers). White text sits on the solid pink; the
 * light end glows below it, where white text would not be readable.
 */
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
      colors={[colors.brand, colors.brand, colors.brandGradientEnd]}
      locations={[0, 0.7, 1]}
      style={styles.band}
    >
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  band: {
    borderBottomStartRadius: radius.headerCurve,
    borderBottomEndRadius: radius.headerCurve,
    paddingBottom: 24,
  },
});