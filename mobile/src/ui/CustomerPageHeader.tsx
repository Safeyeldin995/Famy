import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react-native";
import { router, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";
import { colors, space, radius, shadow } from "./theme";
import { ProgressSteps } from "./v2/ProgressSteps";
import { LessonIllustration } from "./lessons/LessonIllustration";

/** Customer chrome header — 56px bar; booking flow may show a service-coloured progress bar. */
export function CustomerPageHeader({
  title,
  subtitle,
  backTo,
  onBack,
  right,
  hero = false,
  onGradient = false,
  largeTitle = false,
  bookingProgress,
  serviceColor,
  serviceIcon: ServiceIcon,
  serviceIconColor,
  serviceLessonSlug,
}: {
  title: string;
  subtitle?: string;
  backTo?: Href;
  onBack?: () => void;
  right?: ReactNode;
  hero?: boolean;
  /** Header sits on a brand gradient band; bar background stays transparent. */
  onGradient?: boolean;
  /** Tab root page title: large and bold (28 on white, 24 on the brand band). */
  largeTitle?: boolean;
  bookingProgress?: { step: number; total: number; color: string };
  /** Category list / discovery: coloured band behind the title row. */
  serviceColor?: string;
  /** Icon tile beside the title on a service band (v5 service list). */
  serviceIcon?: LucideIcon;
  serviceIconColor?: string;
  /** Lesson group (quran, music, languages): same illustration as the home tile. */
  serviceLessonSlug?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "ar";
  const Icon = hero ? (rtl ? ChevronRight : ChevronLeft) : rtl ? ArrowRight : ArrowLeft;
  const back = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("common.back")}
      onPress={() => (onBack ? onBack() : backTo && router.navigate(backTo))}
      style={[
        styles.back,
        hero ? styles.backHero : styles.backSoft,
        serviceColor ? styles.backOnService : null,
        onGradient ? styles.backOnGradient : null,
      ]}
    >
      <Icon size={22} color={hero || onGradient ? colors.brandForeground : colors.foreground} />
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
        onGradient && !serviceColor ? styles.headerGradient : null,
        serviceColor
          ? {
              backgroundColor: serviceColor,
              paddingBottom: space.xl,
              borderBottomStartRadius: radius.headerCurve,
              borderBottomEndRadius: radius.headerCurve,
              overflow: "hidden",
            }
          : null,
      ]}
    >
      {serviceColor ? <View pointerEvents="none" style={styles.bandCircle} /> : null}
      <View style={styles.row}>
        {backTo || onBack ? back : null}
        {bookingProgress ? (
          <ProgressSteps
            step={bookingProgress.step}
            total={bookingProgress.total}
            accentColor={bookingProgress.color}
          />
        ) : (
          <View style={{ flex: 1, gap: space.xs }}>
            <Text
              size={largeTitle ? (onGradient ? "h1" : "display") : serviceColor ? "h1" : "h2"}
              weight="bold"
              tone={onGradient ? "inverse" : "default"}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                size="caption"
                tone={onGradient ? "inverse" : "muted"}
                style={onGradient ? { opacity: 0.9 } : undefined}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        )}
        {serviceColor && serviceLessonSlug ? (
          <View style={[styles.iconTile, shadow.iconTile]}>
            <LessonIllustration serviceSlug={serviceLessonSlug} width={32} height={32} />
          </View>
        ) : serviceColor && ServiceIcon ? (
          <View style={[styles.iconTile, shadow.iconTile]}>
            <ServiceIcon size={28} color={serviceIconColor ?? colors.ink} strokeWidth={2.1} />
          </View>
        ) : null}
        {right}
      </View>
      {bookingProgress ? (
        <View style={{ paddingStart: backTo || onBack ? 44 + space.md : 0 }}>
          <Text size="h1" weight="bold">
            {title}
          </Text>
        </View>
      ) : null}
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
  headerGradient: {
    backgroundColor: "transparent",
  },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  back: {
    height: 44,
    width: 44,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  bandCircle: {
    position: "absolute",
    start: -40,
    top: 20,
    width: 180,
    height: 180,
    borderRadius: radius.pill,
    backgroundColor: colors.overlayWhite35,
  },
  iconTile: {
    width: 56,
    height: 56,
    borderRadius: radius.iconTile,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  backSoft: { backgroundColor: colors.surface2 },
  backHero: { backgroundColor: "rgba(255,255,255,0.2)" },
  backOnService: { backgroundColor: colors.overlayWhite70 },
  backOnGradient: { backgroundColor: "rgba(255,255,255,0.22)" },
});
