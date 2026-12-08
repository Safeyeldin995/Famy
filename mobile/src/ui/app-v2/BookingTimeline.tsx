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
import { colors, radius, space, surfaces } from "@/ui/theme";

type LabelNamespace = "proRound2" | "bookingJourney";

export function BookingTimeline({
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
    <View
      accessibilityRole="list"
      style={[
        surfaces.card,
        {
          paddingBottom: space.sm,
          gap: space.sm,
        },
      ]}
    >
      {PROVIDER_JOURNEY_STEPS.map((step, position) => {
        const done = index >= 0 && position <= index;
        const active = index === position;
        const last = position === PROVIDER_JOURNEY_STEPS.length - 1;
        const at = stepTimes[step];
        const nextDone = index >= 0 && position + 1 <= index;
        return (
          <View
            key={step}
            accessibilityRole="text"
            style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md }}
          >
            <View style={{ alignItems: "center", width: 22 }}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: radius.pill,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: done ? colors.ink : "transparent",
                  borderWidth: done ? 0 : 2,
                  borderColor: colors.border,
                }}
              >
                {done ? (
                  <Check size={14} color={colors.brandForeground} accessible={false} />
                ) : null}
              </View>
              {!last ? (
                <View
                  style={{
                    width: 2,
                    height: 26,
                    marginTop: 0,
                    backgroundColor: done && nextDone ? colors.ink : colors.border,
                  }}
                />
              ) : null}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : space.xs }}>
              <Text
                size="body"
                weight={active ? "bold" : "regular"}
                tone={done ? "default" : "muted"}
              >
                {t(`${labelNamespace}.${step}`)}
              </Text>
              {done && at ? (
                <Text size="caption" tone="muted">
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
