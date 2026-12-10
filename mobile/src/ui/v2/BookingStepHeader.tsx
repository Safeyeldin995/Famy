import { Pressable, View } from "react-native";
import { ArrowLeft, ArrowRight } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Text } from "../Text";
import { colors, radius, space } from "../theme";
import { ProgressSteps } from "./ProgressSteps";

/** Booking steps header: back button and the service-coloured progress bar (title lives in the page). */
export function BookingStepHeader({
  step,
  total,
  color,
  onBack,
}: {
  step: number;
  total: number;
  color: string;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const Icon = i18n.language === "ar" ? ArrowRight : ArrowLeft;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingHorizontal: space.xl,
        paddingVertical: space.md,
        minHeight: 56,
        backgroundColor: colors.background,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.back")}
        onPress={onBack}
        style={{
          height: 44,
          width: 44,
          borderRadius: radius.pill,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.surface2,
        }}
      >
        <Icon size={22} color={colors.foreground} />
      </Pressable>
      <ProgressSteps step={step} total={total} accentColor={color} />
    </View>
  );
}

/** Start-aligned step title with a small service chip above it. */
export function BookingStepTitle({
  title,
  chip,
  chipColor,
  chipTextColor,
}: {
  title: string;
  chip?: string;
  chipColor: string;
  chipTextColor: string;
}) {
  return (
    <View style={{ gap: space.sm, alignItems: "flex-start" }}>
      {chip ? (
        <View
          style={{
            paddingHorizontal: space.md,
            paddingVertical: space.xs,
            borderRadius: radius.pill,
            backgroundColor: chipColor,
          }}
        >
          <Text size="caption" weight="bold" style={{ color: chipTextColor }}>
            {chip}
          </Text>
        </View>
      ) : null}
      <Text size="h1" weight="bold" accessibilityRole="header" style={{ alignSelf: "stretch" }}>
        {title}
      </Text>
    </View>
  );
}
