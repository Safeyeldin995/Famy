import { View, Pressable } from "react-native";
import { resolveDisplayText } from "@shared/translation/textLanguage";
import { appTextLang, useProviderTranslations } from "@/lib/textTranslations";
import { Image } from "expo-image";
import { router } from "expo-router";
import { ShieldCheck, Star } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useAvatarUrl, type Provider } from "@/lib/queries";
import { avatarArtKind } from "@shared/avatar/avatarStyle";
import { localized } from "@/lib/presentation";
import { customerMoney } from "@/lib/customerFormat";
import { providerRatingSummary } from "@/lib/providerRating";
import { formatNumber } from "@shared/format/egp";
import { joinUiParts, uiListSeparator } from "@shared/format/uiJoin";
import { isFixedPackage, packageLabel } from "@shared/pricing/servicePackages";
import { bioSnippet, cardCompletedCount, trustBadgeText } from "@shared/provider/trustBadges";
import { useProviderTrustStats } from "@/lib/trustQueries";
import { Text } from "./Text";
import { AvatarArt } from "./AvatarArt";
import { AvatarLetter } from "./AvatarLetter";
import { localizedPlaceLabel } from "../../../src/components/famio/customerAreaLabel";
import { colors, radius, serviceColorForCategory, space } from "./theme";
import { ui } from "./Page";
import {
  isTutoringCategorySlug,
  neutralTeacherRoleKey,
} from "@shared/tutoring/teachingCapabilities";

/**
 * Photo first; without one, the picture from the gender chosen at sign-up
 * (`profiles.avatar_style`): an illustrated man or woman, or a neutral silhouette.
 */
export function Avatar({
  raw,
  size = 64,
  round = false,
  name,
  categorySlug,
  avatarStyle,
}: {
  raw?: string | null;
  size?: number;
  round?: boolean;
  name?: string;
  /** Fills the circle behind the picture (service colour, not brand pink). */
  categorySlug?: string | null;
  /** `profiles.avatar_style` of the person shown (male, female or null). */
  avatarStyle?: string | null;
}) {
  const image = useAvatarUrl(raw);
  const placeholderFill = serviceColorForCategory(categorySlug);
  const label = name?.trim() ? name : undefined;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: round ? size / 2 : radius.lg,
        backgroundColor: placeholderFill,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {image.data ? (
        <Image
          source={{ uri: image.data }}
          style={{ width: size, height: size }}
          contentFit="cover"
          accessibilityLabel={label}
        />
      ) : (
        <View
          accessible={!!label}
          accessibilityRole={label ? "image" : undefined}
          accessibilityLabel={label}
        >
          {!avatarStyle && label ? (
            // No photo and no illustrated style: the first letter, like the provider app.
            <AvatarLetter letter={Array.from(label.trim())[0]} size={size} />
          ) : (
            <AvatarArt kind={avatarArtKind(avatarStyle)} size={size} />
          )}
        </View>
      )}
    </View>
  );
}
export function ProviderCard({
  provider: p,
  subtitle,
  listSessionPriceEgp,
  onPress,
  variant = "card",
  last = false,
}: {
  provider: Provider;
  subtitle?: string;
  /** Tutoring discovery list: session price without replacing the role line. */
  listSessionPriceEgp?: number | null;
  /** Overrides the default navigation (guest browsing opens the guest profile). */
  onPress?: () => void;
  /** `list` = flat 72px row with divider (category discovery). */
  variant?: "card" | "list";
  last?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const service = p.services[0]?.service;
  const packageInfo = service && isFixedPackage(service) ? packageLabel(service) : null;
  const categorySlugs = [...new Set(p.services.map((item) => item.service?.category?.slug))];
  const tutoringOnly =
    categorySlugs.length > 0 && categorySlugs.every((slug) => isTutoringCategorySlug(slug));
  const stats = useProviderTrustStats(p.id);
  const completed = cardCompletedCount(stats.data, tutoringOnly);
  const textLang = appTextLang(i18n.language);
  const bioTranslation = useProviderTranslations(p.id, textLang);
  const bioDisplay = resolveDisplayText(
    { ar: p.bio_ar, en: p.bio_en },
    bioTranslation.data?.bio,
    textLang,
  );
  const bio = bioSnippet(bioDisplay.text);
  const list = variant === "list";
  const listPrice =
    listSessionPriceEgp != null && listSessionPriceEgp > 0
      ? listSessionPriceEgp
      : !subtitle
        ? p.hourly_rate
        : null;
  const subtitleLine =
    subtitle ??
    ([
      ...new Set(
        p.services.map((item) => {
          const slug = item.service?.category?.slug;
          const teacherKey = neutralTeacherRoleKey(slug);
          return slug === "babysitting" ? t("roles.babysitter") : teacherKey ? t(teacherKey) : "";
        }),
      ),
    ]
      .filter(Boolean)
      .join(uiListSeparator(i18n.language)) ||
      localized(service, i18n.language));
  // Footer tags in lists: the provider's area, then the languages they speak.
  const tagChips = [
    p.city?.trim() ? localizedPlaceLabel(p.city, i18n.language, t) : "",
    ...(p.languages ?? []).map((code) =>
      code === "ar" ? t("common.arabic") : code === "en" ? t("common.english") : "",
    ),
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.profile.full_name || t("provider2.unnamed")}
      onPress={
        onPress ??
        (() =>
          router.push({
            pathname: "/provider/[id]",
            params: service?.id ? { id: p.id, serviceId: service.id } : { id: p.id },
          }))
      }
      style={({ pressed }) => [
        list
          ? {
              gap: space.md,
              paddingHorizontal: space.lg,
              paddingVertical: space.lg,
              borderBottomWidth: last ? 0 : 1,
              borderBottomColor: colors.border,
            }
          : [
              ui.card,
              {
                flexDirection: "row",
                gap: space.md,
              },
            ],
        pressed && ui.pressed,
      ]}
    >
      <View
        style={{
          // Fill the card row; without it the text column collapses to zero width.
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: list ? "flex-start" : "stretch",
          gap: list ? space.lg : space.md,
        }}
      >
        <Avatar
          raw={p.profile.avatar_url}
          avatarStyle={p.profile.avatar_style}
          name={p.profile.full_name || t("provider2.unnamed")}
          categorySlug={service?.category?.slug}
          size={list ? 64 : 48}
          round
        />
        <View style={{ flex: 1, minWidth: 0, gap: list ? space.xs : space.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <Text
              size={list ? "h2" : "lg"}
              weight="bold"
              numberOfLines={2}
              style={{ flexShrink: 1 }}
            >
              {p.profile.full_name || t("provider2.unnamed")}
            </Text>
            {p.is_verified && (
              <ShieldCheck
                size={16}
                color={colors.success}
                style={{ flexShrink: 0 }}
                accessibilityLabel={t("common.verified")}
              />
            )}
            {list && Number(p.ratings.rating_count) > 0 ? (
              <View
                accessible
                accessibilityLabel={providerRatingSummary(
                  Number(p.ratings.rating_avg),
                  t("providerPage.reviewCount", { count: Number(p.ratings.rating_count) }),
                  i18n.language,
                )}
                style={{ flexDirection: "row", alignItems: "center", gap: space.xs, flexShrink: 0 }}
              >
                <Star size={14} color={colors.ratingGold} fill={colors.ratingGold} />
                <Text size="caption" weight="bold">
                  {formatNumber(Number(Number(p.ratings.rating_avg).toFixed(1)), i18n.language)}
                </Text>
              </View>
            ) : null}
          </View>
          <Text size="caption" tone="muted" numberOfLines={list ? 1 : undefined}>
            {subtitleLine}
          </Text>
          {!list ? (
            <>
              <View style={[ui.wrap, { gap: space.xs, marginTop: space.xs }]}>
                {Number(p.ratings.rating_count) > 0 ? (
                  <Star size={14} color={colors.warning} fill={colors.warning} />
                ) : null}
                <Text size="caption" tone="muted">
                  {Number(p.ratings.rating_count) > 0
                    ? providerRatingSummary(
                        Number(p.ratings.rating_avg),
                        t("providerPage.reviewCount", { count: Number(p.ratings.rating_count) }),
                        i18n.language,
                      )
                    : t("providerPage.newOnFamy")}
                </Text>
              </View>
              {completed ? (
                <Text size="caption" weight="bold" tone="success">
                  {trustBadgeText(t, completed)}
                </Text>
              ) : null}
              {bio ? (
                <Text size="caption" tone="muted" numberOfLines={2}>
                  {bio}
                </Text>
              ) : null}
              {subtitle ? null : p.hourly_rate != null ? (
                <Text weight="bold" style={{ marginTop: space.xs }}>
                  {packageInfo
                    ? joinUiParts(
                        [
                          customerMoney(p.hourly_rate, i18n.language),
                          t(packageInfo.key, packageInfo.values),
                        ],
                        i18n.language,
                      )
                    : isTutoringCategorySlug(service?.category?.slug)
                      ? t("providerPage.perSession", {
                          price: customerMoney(p.hourly_rate, i18n.language),
                        })
                      : customerMoney(p.hourly_rate, i18n.language, true)}
                </Text>
              ) : null}
            </>
          ) : Number(p.ratings.rating_count) > 0 ? (
            <Text size="caption" tone="muted" numberOfLines={1}>
              {t("providerPage.reviewCount", { count: Number(p.ratings.rating_count) })}
            </Text>
          ) : (
            <View
              style={{
                alignSelf: "flex-start",
                backgroundColor: colors.surface2,
                borderRadius: radius.pill,
                paddingHorizontal: space.md,
                paddingVertical: space.xs,
              }}
            >
              <Text size="caption" weight="bold">
                {t("providerPage.newOnFamy")}
              </Text>
            </View>
          )}
        </View>
      </View>
      {list ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
            {tagChips.map((label) => (
              <View
                key={label}
                style={{
                  backgroundColor: colors.surface2,
                  borderRadius: radius.pill,
                  paddingHorizontal: space.md,
                  paddingVertical: space.xs,
                }}
              >
                <Text size="caption" tone="muted" numberOfLines={1}>
                  {label}
                </Text>
              </View>
            ))}
          </View>
          {listPrice != null ? (
            <Text weight="bold" style={{ flexShrink: 0 }}>
              {packageInfo
                ? joinUiParts(
                    [
                      customerMoney(listPrice, i18n.language),
                      t(packageInfo.key, packageInfo.values),
                    ],
                    i18n.language,
                  )
                : isTutoringCategorySlug(service?.category?.slug)
                  ? t("providerPage.perSession", {
                      price: customerMoney(listPrice, i18n.language),
                    })
                  : customerMoney(listPrice, i18n.language, true)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}
