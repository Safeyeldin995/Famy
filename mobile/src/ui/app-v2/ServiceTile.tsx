import type { ComponentType } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Text } from "@/ui/Text";
import { LessonIllustration } from "@/ui/lessons/LessonIllustration";
import { colors, metrics, radius, serviceTileSubtitleColors, space } from "@/ui/theme";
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
  /** Full-width music row (76px). */
  compact?: boolean;
  style?: ViewStyle;
}) {
  const captionColor = serviceTileSubtitleColors[doorId] ?? colors.muted;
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
      <View style={styles.iconCircle}>
        {lessonSlug ? (
          <LessonIllustration serviceSlug={lessonSlug} width={24} height={24} />
        ) : Icon ? (
          <Icon size={24} color={colors.ink} strokeWidth={2.4} />
        ) : null}
      </View>
      {compact ? (
        <View style={styles.compactText}>
          <Text size="tileTitle" weight="bold" numberOfLines={1}>
            {title}
          </Text>
          <Text size="caption" weight="bold" style={{ color: captionColor }} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      ) : (
        <View style={styles.stackText}>
          <Text size="tileTitle" weight="bold" numberOfLines={2}>
            {title}
          </Text>
          <Text size="caption" weight="bold" style={{ color: captionColor }} numberOfLines={2}>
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
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.iconWashOnTile,
    alignItems: "center",
    justifyContent: "center",
  },
  stackText: { gap: space.xs, marginTop: space.sm },
  compactText: { flex: 1, gap: space.xs },
});
