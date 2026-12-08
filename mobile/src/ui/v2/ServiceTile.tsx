import type { ComponentType } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { HomeDoorId } from "@shared/catalog/homeCategories";
import { Text } from "../Text";
import {
  colors,
  radius,
  serviceColorForCategory,
  serviceOnColor,
  space,
} from "../theme";

type IconType = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

export function ServiceTile({
  doorId,
  title,
  subtitle,
  Icon,
  onPress,
  testID,
  fullWidth = false,
}: {
  doorId: HomeDoorId;
  title: string;
  subtitle?: string;
  Icon: IconType;
  onPress: () => void;
  testID: string;
  fullWidth?: boolean;
}) {
  const fill = serviceColorForCategory(doorId);
  const subtitleColor = serviceOnColor[doorId] ?? colors.muted;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={[
        styles.tile,
        fullWidth ? styles.tileWide : styles.tileHalf,
        { backgroundColor: fill },
      ]}
    >
      <View style={styles.iconCircle}>
        <Icon size={24} color={colors.ink} strokeWidth={2} />
      </View>
      <View>
        <Text size="h2" weight="bold" style={{ color: colors.ink }}>
          {title}
        </Text>
        {subtitle ? (
          <Text size="caption" style={{ color: subtitleColor, marginTop: space.xs }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: radius.tile,
    padding: space.lg,
    justifyContent: "space-between",
  },
  tileHalf: {
    width: "48%",
    minHeight: 128,
  },
  tileWide: {
    width: "100%",
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
});