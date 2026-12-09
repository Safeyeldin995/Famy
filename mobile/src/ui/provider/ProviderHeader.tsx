import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight } from "lucide-react-native";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

export function ProviderHeader({
  title,
  action,
  onBack,
  hideBack = false,
}: {
  title: string;
  action?: ReactNode;
  onBack?: () => void;
  /** Hide back when the screen is a gated stack root (no history). */
  hideBack?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const Arrow = i18n.language.startsWith("ar") ? ArrowRight : ArrowLeft;
  return (
    <View style={styles.header}>
      {hideBack ? (
        <View style={styles.backSlot} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          onPress={onBack ?? (() => router.back())}
          style={styles.back}
        >
          <Arrow size={22} color={colors.foreground} />
        </Pressable>
      )}
      <Text weight="bold" size="h2" style={{ flex: 1 }} numberOfLines={1}>
        {title}
      </Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: 56,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    backgroundColor: colors.background,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  backSlot: { width: 44, height: 44 },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
});