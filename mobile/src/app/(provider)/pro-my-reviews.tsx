import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Star } from "lucide-react-native";
import { useMyProvider } from "@/lib/provider/queries";
import { useProviderMyReviews } from "@/lib/provider/journeyQueries";
import { Page, QueryState } from "@/ui/Page";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { Text } from "@/ui/Text";
import { colors, radius, shadow, space } from "@/ui/theme";
import { customerNumber } from "@/lib/customerFormat";

function ratingBreakdown(reviews: { rating: number }[]) {
  const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const row of reviews) {
    const r = Math.round(row.rating) as 1 | 2 | 3 | 4 | 5;
    if (r >= 1 && r <= 5) counts[r] += 1;
  }
  return counts;
}

export default function ProviderMyReviews() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as { id?: string } | null | undefined;
  const reviewsQ = useProviderMyReviews(provider?.id);
  const reviews = reviewsQ.data ?? [];
  const breakdown = ratingBreakdown(reviews);
  const average = reviews.length
    ? reviews.reduce((sum, row) => sum + Number(row.rating), 0) / reviews.length
    : 0;

  return (
    <Page
      title={t("proReviews.title")}
      header={<ProviderHeader title={t("proReviews.title")} />}
      queries={[p, reviewsQ]}
    >
      {reviews.length ? (
        <View
          style={{
            borderRadius: radius.card,
            backgroundColor: colors.surface,
            ...shadow.card,
            padding: space.lg,
            gap: space.md,
          }}
        >
          <View style={{ alignItems: "center", gap: space.xs }}>
            <Text tone="muted" size="sm">
              {t("proReviews.average")}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <Star size={24} color={colors.warning} fill={colors.warning} />
              <Text weight="heavy" size="display" style={{ writingDirection: "ltr" }}>
                {customerNumber(Math.round(average * 10) / 10, i18n.language)}
              </Text>
            </View>
            <Text tone="muted" size="sm">
              {t("proReviews.basedOn", { count: reviews.length })}
            </Text>
          </View>
          <Text weight="heavy">{t("proReviews.breakdown")}</Text>
          {([5, 4, 3, 2, 1] as const)
            .filter((star) => breakdown[star] > 0)
            .map((star) => (
              <View
                key={star}
                accessible
                accessibilityLabel={t("proReviews.starRowCount", {
                  stars: t("proReviews.starRow", { count: star }),
                  customers: t("proReviews.customers", { count: breakdown[star] }),
                })}
                style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}
              >
                <Text weight="bold" style={{ width: 36, writingDirection: "ltr" }}>
                  {`${customerNumber(star, i18n.language)} ★`}
                </Text>
                <View
                  style={{
                    flex: 1,
                    height: 8,
                    borderRadius: radius.pill,
                    backgroundColor: colors.surface2,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      width: `${(breakdown[star] / reviews.length) * 100}%`,
                      height: "100%",
                      backgroundColor: colors.brand,
                    }}
                  />
                </View>
                <Text tone="muted" size="sm" style={{ minWidth: 32, textAlign: "end" }}>
                  {customerNumber(breakdown[star], i18n.language)}
                </Text>
              </View>
            ))}
        </View>
      ) : null}
      <QueryState query={reviewsQ} empty={!reviews.length} emptyKey="proReviews.empty">
        <View style={{ gap: space.md, marginTop: space.lg }}>
          {reviews.map((row) => (
            <View
              key={row.id}
              style={{
                borderRadius: radius.card,
                backgroundColor: colors.surface,
                ...shadow.card,
                padding: space.lg,
                gap: space.xs,
              }}
            >
              <Text weight="bold" numberOfLines={1}>
                {t("pro.common.customer")}
              </Text>
              <View
                accessible
                accessibilityLabel={t("proReviews.starRow", { count: Math.round(row.rating) })}
                style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    size={14}
                    color={n <= Math.round(row.rating) ? colors.warning : colors.border}
                    fill={n <= Math.round(row.rating) ? colors.warning : "transparent"}
                  />
                ))}
              </View>
              {row.comment ? <Text size="sm">{row.comment}</Text> : null}
            </View>
          ))}
        </View>
      </QueryState>
    </Page>
  );
}
