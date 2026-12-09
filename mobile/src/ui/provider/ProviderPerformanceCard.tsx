import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Text } from "@/ui/Text";
import { colors, radius, shadow, space } from "@/ui/theme";
import {
  providerPerformanceTipKey,
  type ProviderPerformanceStats,
} from "@shared/provider/performanceStats";
import { customerNumber } from "@/lib/customerFormat";

export const PERFORMANCE_MIN_REQUESTS = 5;

export function ProviderPerformanceCard({ stats }: { stats: ProviderPerformanceStats }) {
  const { t, i18n } = useTranslation();
  const tip = providerPerformanceTipKey(stats);
  // Too few requests in the window means no data: never show 100% or 0 as if measured.
  const hasData = (stats.request_count ?? 0) >= PERFORMANCE_MIN_REQUESTS;
  // A completion rate of 0 means no booking finished yet: not enough data, not a failure.
  const pct = (value: number | null | undefined, key?: string) =>
    !hasData ||
    value == null ||
    !Number.isFinite(value) ||
    (key === "proPerformance.completion" && value <= 0)
      ? "—"
      : `${customerNumber(Math.round(value * 10) / 10, i18n.language)}%`;

  return (
    <View
      style={{
        borderRadius: radius.xl,
        backgroundColor: colors.surface,
        ...shadow.card,
        padding: space.md,
        gap: space.md,
      }}
    >
      <Text weight="heavy">{t("proPerformance.title")}</Text>
      {!hasData ? (
        <Text size="sm" tone="muted">
          {t("proPerformance.insufficient")}
        </Text>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {(
            [
              ["proPerformance.acceptance", stats.acceptance_rate],
              ["proPerformance.completion", stats.completion_rate],
              ["proPerformance.response", stats.median_response_minutes],
              ["proPerformance.cancellation", stats.provider_cancellation_rate],
            ] as const
          ).map(([key, value]) => (
            <View
              key={key}
              style={{
                minWidth: "46%",
                flexGrow: 1,
                borderRadius: radius.lg,
                backgroundColor: colors.surface2,
                padding: space.sm,
              }}
            >
              <Text size="xs" tone="muted">
                {t(key)}
              </Text>
              <Text weight="heavy" style={{ writingDirection: "ltr" }}>
                {key === "proPerformance.response"
                  ? !hasData || value == null || !Number.isFinite(Number(value))
                    ? "—"
                    : Number(value) < 1
                      ? t("proPerformance.underMinute")
                      : t("proPerformance.minutes", {
                          count: Math.round(Number(value)),
                        })
                  : pct(value as number | null, key)}
              </Text>
            </View>
          ))}
        </View>
      )}
      {tip && hasData ? (
        <Text size="sm" tone="muted">
          {t(tip.key, tip.params)}
        </Text>
      ) : null}
    </View>
  );
}
