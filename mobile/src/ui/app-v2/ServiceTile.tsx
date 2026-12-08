import type { ComponentType } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Text } from "@/ui/Text";
import { LessonIllustration } from "@/ui/lessons/LessonIllustration";
import {
  colors,
  metrics,
  radius,
  serviceAccents,
  shadow,
  space,
} from "@/ui/theme";
import type { HomeDoorId as DoorId } from "@shared/catalog/homeCategories";

type IconType = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

export function ServiceTile({
  doorId,
  title,
  subtitle,
  surfaceColor,
  icon: Icon,
  lessonSlug,
  testID,
  onPress,
  compact,
  style,
}: {
  doorId: DoorId;
  title: string;
  subtitle: string;
  surfaceColor: string;
  icon?: IconType;
  lessonSlug?: string | null;
  testID: string;
  onPress: () => void;
  compact?: boolean;
  style?: ViewStyle;
}) {
  const accent = serviceAccents[doorId] ?? colors.brand;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        compact ? styles.compact : null,
        { backgroundColor: surfaceColor },
        style,
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
      ]}
    >
      <View pointerEvents="none" style={styles.decorCircle} />
      <View style={[styles.iconSquare, shadow.serviceIcon]}>
        {lessonSlug ? (
          <LessonIllustration serviceSlug={lessonSlug} width={28} height={28} />
        ) : Icon ? (
          <Icon size={28} color={accent} strokeWidth={2.1} />
        ) : null}
      </View>
      {compact ? (
        <View style={styles.compactText}>
          <Text size="h2" weight="bold" numberOfLines={1}>
            {title}
          </Text>
          <Text size="caption" style={{ opacity: 0.7 }} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      ) : (
        <View style={styles.stackText}>
          <Text size="h2" weight="bold" numberOfLines={2}>
            {title}
          </Text>
          <Text size="caption" style={{ opacity: 0.7 }} numberOfLines={2}>
            {subtitle}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexGrow: 1,
    flexBasis: "45%",
    minHeight: metrics.serviceTileHeight,
    borderRadius: radius.tile,
    padding: space.lg,
    justifyContent: "space-between",
    overflow: "hidden",
    position: "relative",
  },
  compact: {
    flexBasis: "100%",
    flexGrow: 0,
    minHeight: metrics.musicTileHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md + 2,
    justifyContent: "flex-start",
  },
  decorCircle: {
    position: "absolute",
    start: -26,
    bottom: -34,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: colors.tileDecorCircle,
  },
  iconSquare: {
    width: 52,
    height: 52,
    borderRadius: radius.serviceIcon,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
  stackText: { gap: space.xs, zIndex: 1 },
  compactText: { flex: 1, gap: space.xs, zIndex: 1 },
});