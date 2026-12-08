import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react-native";
import { router, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { ProgressSteps } from "./app-v2/ProgressSteps";
import { Text } from "./Text";
import { colors, space } from "./theme";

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
  subtitleColor,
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
  /** Caption on a service-coloured band (app-v2 discovery). */
  subtitleColor?: string;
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
  return (
    <View
      style={[
        styles.header,
        serviceColor ? { backgroundColor: serviceColor, paddingBottom: space.lg } : null,
      ]}
    >
      <View style={styles.row}>
        {backTo || onBack ? back : null}
        {bookingProgress ? (
          <View
            testID="booking-progress-bar"
            style={styles.progressWrap}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: bookingProgress.total, now: bookingProgress.step }}
          >
            <ProgressSteps
              total={bookingProgress.total}
              step={bookingProgress.step}
              accentColor={bookingProgress.color}
            />
          </View>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Text size={serviceColor ? "h1" : "h2"} weight="bold">
                {title}
              </Text>
              {subtitle ? (
                <Text
                  size="caption"
                  tone="muted"
                  style={{
                    marginTop: space.xs,
                    ...(subtitleColor ? { color: subtitleColor } : null),
                  }}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {right}
          </>
        )}
      </View>
      {bookingProgress ? (
        <View style={{ gap: space.xs }}>
          <Text size="caption" tone="muted">
            {t("bookFlow.stepLabel", {
              current: bookingProgress.step,
              total: bookingProgress.total,
            })}
          </Text>
          <View style={[styles.row, { alignItems: "flex-start" }]}>
            <Text size="h1" weight="bold" style={{ flex: 1 }}>
              {title}
            </Text>
            {right}
          </View>
        </View>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.background,
    paddingHorizontal: space.md,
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
  progressWrap: {
    flex: 1,
    paddingStart: space.md,
    justifyContent: "center",
  },
});
