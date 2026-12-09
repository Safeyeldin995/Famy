import { View } from "react-native";
import { Check } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import {
  PROVIDER_JOURNEY_STEPS,
  journeyStepTimestamps,
  journeyTimelineIndex,
  type BookingJourneySnapshot,
  type StatusHistoryRow,
} from "@shared/booking/journeyTimestamps";
import { dateTime } from "@/lib/presentation";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

type LabelNamespace = "proRound2" | "bookingJourney";

export function BookingJourneyStepper({
  status,
  booking,
  history,
  labelNamespace,
}: {
  status: string;
  booking: BookingJourneySnapshot;
  history: StatusHistoryRow[];
  labelNamespace: LabelNamespace;
}) {
  const { t, i18n } = useTranslation();
  const index = journeyTimelineIndex(status);
  const stepTimes = journeyStepTimestamps(history, booking);

  if (["cancelled", "no_show", "disputed"].includes(status)) return null;

  return (
    <View accessibilityRole="list">
      {PROVIDER_JOURNEY_STEPS.map((step: (typeof PROVIDER_JOURNEY_STEPS)[number], position: number) => {
        const done = index >= 0 && position <= index;
        const at = stepTimes[step];
        const lastStep = position === PROVIDER_JOURNEY_STEPS.length - 1;
        return (
          <View
            key={step}
            accessibilityRole="text"
            style={{ flexDirection: "row", alignItems: "stretch", gap: space.md }}
          >
            <View style={{ alignItems: "center", width: 28 }}>
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: radius.pill,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: done ? colors.success : colors.surface,
                  borderWidth: done ? 0 : 2,
                  borderColor: colors.border,
                }}
              >
                {done ? <Check size={16} color={colors.brandForeground} accessible={false} /> : null}
              </View>
              {lastStep ? null : (
                <View
                  style={{
                    flex: 1,
                    width: 2,
                    minHeight: space.lg,
                    backgroundColor: done && index > position ? colors.success : colors.border,
                  }}
                />
              )}
            </View>
            <View style={{ flex: 1, gap: space.xs, paddingBottom: lastStep ? 0 : space.md }}>
              <Text
                size="label"
                weight={done ? "bold" : "regular"}
                tone={done ? "default" : "muted"}
                style={{ marginTop: space.xs }}
              >
                {t(`${labelNamespace}.${step}`)}
              </Text>
              {done && at ? (
                <Text size="xs" tone="muted">
                  {dateTime(at, i18n.language)}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
