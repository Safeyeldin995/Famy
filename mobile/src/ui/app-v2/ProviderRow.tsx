import { Pressable, View } from "react-native";
import { ShieldCheck, Star } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { resolveDisplayText } from "@shared/translation/textLanguage";
import { appTextLang, useProviderTranslations } from "@/lib/textTranslations";
import type { Provider } from "@/lib/queries";
import { localized } from "@/lib/presentation";
import { customerMoney } from "@/lib/customerFormat";
import { providerRatingSummary } from "@/lib/providerRating";
import { joinUiParts, uiListSeparator } from "@shared/format/uiJoin";
import { isFixedPackage, packageLabel } from "@shared/pricing/servicePackages";
import { bioSnippet } from "@shared/provider/trustBadges";
import { isTutoringCategorySlug, teacherRoleKey } from "@shared/tutoring/teachingCapabilities";
import { Avatar } from "@/ui/ProviderCard";
import { Text } from "@/ui/Text";
import { ui } from "@/ui/Page";
import { colors, metrics, space } from "@/ui/theme";

export function ProviderRow({
  provider: p,
  subtitle,
  onPress,
  last = false,
}: {
  provider: Provider;
  subtitle?: string;
  onPress?: () => void;
  last?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const service = p.services[0]?.service;
  const packageInfo = service && isFixedPackage(service) ? packageLabel(service) : null;
  const textLang = appTextLang(i18n.language);
  const bioTranslation = useProviderTranslations(p.id, textLang);
  const bioDisplay = resolveDisplayText(
    { ar: p.bio_ar, en: p.bio_en },
    bioTranslation.data?.bio,
    textLang,
  );
  const bio = bioSnippet(bioDisplay.text);
  const subtitleLine =
    subtitle ??
    ([
      ...new Set(
        p.services.map((item) => {
          const slug = item.service?.category?.slug;
          const teacherKey = teacherRoleKey(slug);
          return slug === "babysitting" ? t("roles.babysitter") : teacherKey ? t(teacherKey) : "";
        }),
      ),
    ]
      .filter(Boolean)
      .join(uiListSeparator(i18n.language)) ||
      localized(service, i18n.language));
  const ratingLine =
    Number(p.ratings.rating_count) > 0
      ? providerRatingSummary(
          Number(p.ratings.rating_avg),
          t("providerPage.reviewCount", { count: Number(p.ratings.rating_count) }),
          i18n.language,
        )
      : t("providerPage.newOnFamy");
  const priceLine =
    p.hourly_rate == null
      ? null
      : packageInfo
        ? joinUiParts(
            [customerMoney(p.hourly_rate, i18n.language), t(packageInfo.key, packageInfo.values)],
            i18n.language,
          )
        : isTutoringCategorySlug(service?.category?.slug)
          ? t("providerPage.perSession", {
              price: customerMoney(p.hourly_rate, i18n.language),
            })
          : customerMoney(p.hourly_rate, i18n.language, true);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.profile.full_name || t("provider2.unnamed")}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          minHeight: 88,
          paddingVertical: space.md,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: colors.border,
        },
        pressed && ui.pressed,
      ]}
    >
      <Avatar
        raw={p.profile.avatar_url}
        name={p.profile.full_name || t("provider2.unnamed")}
        categorySlug={service?.category?.slug}
        size={metrics.providerRowAvatar}
        round
      />
      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Text size="tileTitle" weight="bold" style={{ flexShrink: 1 }}>
            {p.profile.full_name || t("provider2.unnamed")}
          </Text>
          {p.is_verified ? (
            <ShieldCheck
              size={16}
              color={colors.chipConfirmedFg}
              accessibilityLabel={t("common.verified")}
            />
          ) : null}
        </View>
        {bio ? (
          <Text size="caption" tone="muted" numberOfLines={1}>
            {bio}
          </Text>
        ) : subtitleLine ? (
          <Text size="caption" tone="muted" numberOfLines={1}>
            {subtitleLine}
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
          {Number(p.ratings.rating_count) > 0 ? (
            <Star size={14} color={colors.ratingGold} fill={colors.ratingGold} />
          ) : null}
          <Text
            size="caption"
            tone={Number(p.ratings.rating_count) > 0 ? "default" : "muted"}
            style={Number(p.ratings.rating_count) > 0 ? undefined : { color: colors.subtle }}
            numberOfLines={1}
          >
            {ratingLine}
          </Text>
        </View>
      </View>
      {priceLine ? (
        <View style={{ alignItems: "flex-end", maxWidth: 120 }}>
          <Text size="body" weight="bold" style={{ textAlign: "right" }}>
            {priceLine}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
