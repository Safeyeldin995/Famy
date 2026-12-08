import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react-native";
import { router, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";
import { colors, space, radius } from "./theme";

/** Customer chrome header — 56px bar; booking flow may show a service-coloured progress bar. */
export function CustomerPageHeader({
  title,
  subtitle,
  backTo,
  onBack,
  right,
  hero = false,
  bookingProgress,
  serviceColor,
}: {
  title: string;
  subtitle?: string;
  backTo?: Href;
  onBack?: () => void;
  right?: ReactNode;
  hero?: boolean;
  bookingProgress?: { step: number; total: number; color: string };
  /** Category list / discovery: coloured band behind the title row. */
  serviceColor?: string;
}) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "ar";
  const Icon = hero ? (rtl ? ChevronRight : ChevronLeft) : rtl ? ArrowRight : ArrowLeft;
  const back = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      onPress={() => (onBack ? onBack() : backTo && router.navigate(backTo))}
      style={styles.back}
    >
      <Icon size={22} color={hero ? colors.brandForeground : colors.foreground} />
    </Pressable>
  );
  if (hero)
    return (
      <View style={[styles.header, { backgroundColor: colors.plum, borderBottomWidth: 0 }]}>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          {back}
          {right}
        </View>
        <Text size="h1" weight="bold" tone="inverse" style={{ marginTop: space.md }}>
          {title}
        </Text>
        {subtitle ? (
          <Text tone="inverse" style={{ marginTop: space.sm, opacity: 0.8 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    );
  const progress = bookingProgress
    ? Math.min(1, Math.max(0, bookingProgress.step / bookingProgress.total))
    : 0;
  return (
    <View
      style={[
        styles.header,
        serviceColor ? { backgroundColor: serviceColor, paddingBottom: space.lg } : null,
      ]}
    >
      {bookingProgress ? (
        <View
          testID="booking-progress-bar"
          style={[styles.progressTrack, { backgroundColor: colors.border }]}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: bookingProgress.total, now: bookingProgress.step }}
        >
          <View
            style={[
              styles.progressFill,
              {
                width: `${progress * 100}%`,
                backgroundColor: bookingProgress.color,
              },
            ]}
          />
        </View>
      ) : null}
      <View style={styles.row}>
        {backTo || onBack ? back : null}
        <View style={{ flex: 1 }}>
          <Text size="h2" weight="bold">
            {title}
          </Text>
          {subtitle && !bookingProgress ? (
            <Text
              size="caption"
              tone="muted"
              style={{ marginTop: space.xs }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.background,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    minHeight: 56,
    justifyContent: "center",
    gap: space.sm,
  },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  back: {
    height: 44,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  progressTrack: {
    height: 4,
    borderRadius: radius.pill,
    overflow: "hidden",
    marginBottom: space.xs,
  },
  progressFill: { height: 4, borderRadius: radius.pill },
});