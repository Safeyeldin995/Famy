import type { ReactNode } from "react";
import { providerServiceCategorySlugs } from "@shared/offers/launchOffers";
import { useEffect, useState } from "react";
import { logFamyEvent } from "@/lib/analytics";
import { Pressable, Share, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Heart, Share2 } from "lucide-react-native";
import { CustomerPreparationNotesSection } from "@/ui/customer/CustomerPreparationNotesSection";
import { TranslatedText } from "@/ui/translation/TranslatedText";
import { appTextLang, translationKey, useTextTranslations } from "@/lib/textTranslations";
import {
  useDefaultAddress,
  useProvider,
  useProviderServices,
  useBookableServiceIds,
  useApprovedTeachingCapabilities,
  useFavoriteIds,
  useToggleFavorite,
} from "@/lib/queries";
import { useProviderAvailability } from "@/lib/provider/queries";
import { appConfig } from "@/lib/supabase";
import { providerRatingSummary } from "@/lib/providerRating";
import { joinUiParts, uiListSeparator } from "@shared/format/uiJoin";
import { localized, money } from "@/lib/presentation";
import { customerAreaLabel } from "../../../../../src/components/famio/customerAreaLabel";
import {
  providerProfileHighlightService,
  providerProfilePriceLine,
} from "@shared/booking/providerProfileDecision";
import { isFixedPackage, packageLabel } from "@shared/pricing/servicePackages";
import { workingHoursSummary } from "@shared/provider/workingHoursSummary";
import { hapticLightImpact } from "@/ui/haptics";
import { groupTeaching, teachingGroupPrice } from "@shared/provider/teachingGroups";
import { useCurriculaWithStyle } from "@/lib/studentMatchQueries";
import { ProviderTrustBadges, PublicProviderReviews } from "@/ui/provider/ProviderTrust";
import { useBabysittingTerms } from "@/lib/bookingQueries";
import { ProviderCredentialsSection } from "@/ui/provider/ProviderCredentialsSection";
import { Avatar } from "@/ui/ProviderCard";
import { Page, QueryState, ActionError, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { StickyPriceBar } from "@/ui/app-v2/StickyPriceBar";
import { colors, metrics, radius, serviceColorForCategory, space } from "@/ui/theme";
import { useToast } from "@/ui/Toast";
import { customerStyle } from "@/ui/customer/Primitives";
import { ProviderBookingDecision } from "@/ui/customer/ProviderBookingDecision";
import { normalizeServiceDeliveryMode } from "@shared/online/serviceMode";
import { useCancellationPolicy } from "@/lib/caseQueries";
import { cancellationPolicyLine, normalizeCancellationPolicy } from "@/lib/customerCasesPure";
import { useSession } from "@/lib/session";
import { UgcReportSheet } from "@/ui/ugc/UgcReportSheet";
import { FirstLessonGuaranteePromise } from "@/ui/FirstLessonGuarantee";
import {
  isTutoringCategorySlug,
  onlineTeachingCapabilities,
  teacherRoleKey,
} from "@shared/tutoring/teachingCapabilities";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm, marginTop: space.sm }}>
      <Text size="lg" weight="heavy">
        {title}
      </Text>
      {children}
    </View>
  );
}

function ProfileStatCard({ value, label }: { value: string; label?: string }) {
  return (
    <View
      style={{
        flex: 1,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        padding: space.md,
        alignItems: "center",
        gap: space.xs,
      }}
    >
      <Text size="h2" weight="bold" style={{ textAlign: "center" }}>
        {value}
      </Text>
      {label ? (
        <Text size="caption" tone="muted" style={{ textAlign: "center" }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

export default function ProviderProfile() {
  const {
    id,
    serviceId: fromServiceId,
    serviceMode: serviceModeParam,
    forWhom,
    capabilityId,
  } = useLocalSearchParams<{
    id: string;
    serviceId?: string;
    serviceMode?: string;
    /** From the tutoring match (issue 536): the learner and the matched subject/grade. */
    forWhom?: string;
    capabilityId?: string;
  }>();
  const serviceMode = normalizeServiceDeliveryMode(serviceModeParam);
  const cancellationPolicy = useCancellationPolicy(
    serviceMode === "online" ? "online" : "in_person",
  );
  const cancelHint = cancellationPolicyLine(
    normalizeCancellationPolicy(cancellationPolicy.data),
    (amount) => money(amount, i18n.language),
  );
  useEffect(() => {
    if (id) void logFamyEvent("view_provider");
  }, [id]);
  const { t, i18n } = useTranslation();
  const ar = i18n.language === "ar";
  const address = useDefaultAddress();
  const provider = useProvider(
    id,
    serviceMode === "online" ? undefined : address.data?.id,
    serviceMode,
  );
  const curricula = useCurriculaWithStyle();
  const services = useProviderServices(id);
  const bookable = useBookableServiceIds(
    id,
    serviceMode === "online" ? undefined : address.data?.id,
    serviceMode,
  );
  const caps = useApprovedTeachingCapabilities(id);
  // Online profile: only capabilities that can be taught online (issue 641).
  const capRows =
    serviceMode === "online" ? onlineTeachingCapabilities(caps.data ?? []) : (caps.data ?? []);
  const availability = useProviderAvailability(id);
  const favoriteIds = useFavoriteIds();
  const { session } = useSession();
  const [reportReviewId, setReportReviewId] = useState<string | null>(null);
  const favorite = useToggleFavorite();
  const toast = useToast();
  const [shareError, setShareError] = useState(false);
  const textLang = appTextLang(i18n.language);
  const bioTranslations = useTextTranslations("provider", [id], textLang);
  const p = provider.data;
  const liked = favoriteIds.data?.includes(id) ?? false;
  // Keep the native fail-closed loading/error guards. No new eligibility decisions.
  const available = (services.data ?? []).filter(
    (row) =>
      bookable.data?.has(row.service.id) &&
      (!isTutoringCategorySlug(row.service.category?.slug) ||
        capRows.some((cap) => cap.serviceId === row.service.id)),
  );
  const care = available.filter((row) => !isTutoringCategorySlug(row.service.category?.slug));
  const offersBabysitting = available.some((row) => row.service.category?.slug === "babysitting");
  const sitterTerms = useBabysittingTerms(id ? [id] : [], offersBabysitting);
  const tutoringIds = new Set(
    available
      .filter((row) => isTutoringCategorySlug(row.service.category?.slug))
      .map((row) => row.service.id),
  );
  const groups = groupTeaching(
    capRows.filter((cap) => tutoringIds.has(cap.serviceId)),
    new Map((curricula.data ?? []).map((c) => [c.code, c.level_label_style] as const)),
    ar ? "ar" : "en",
  );
  const onlyTutoring = available.length > 0 && care.length === 0;
  const name = p?.profile.full_name || t("provider2.unnamed");
  const firstName = name.split(" ")[0];
  const bio = (ar ? p?.bio_ar : p?.bio_en) || p?.bio_en || p?.bio_ar;
  const hours = workingHoursSummary(availability.data ?? [], t);
  const Back = ar ? ArrowRight : ArrowLeft;
  const heroColor = serviceColorForCategory(available[0]?.service.category?.slug);
  const heroIconStyle = {
    width: 44,
    height: 44,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };
  const highlightRow =
    p && available.length ? providerProfileHighlightService(available, fromServiceId) : null;
  const stickyCapability =
    highlightRow && isTutoringCategorySlug(highlightRow.service.category?.slug)
      ? (capRows.find((cap) => cap.serviceId === highlightRow.service.id) ?? null)
      : null;
  const stickyPriceLine =
    highlightRow && p
      ? providerProfilePriceLine(highlightRow, i18n.language, t, {
          hourlyRate: Number(p.hourly_rate ?? 0),
          bookableRate: bookable.data?.get(highlightRow.service.id) ?? null,
          capability: stickyCapability,
        })
      : "";
  const roleTitles = [
    ...new Set(
      available.map(
        (row) =>
          teacherRoleKey(row.service.category?.slug) ??
          (row.service.category?.slug === "babysitting" ? "roles.babysitter" : null),
      ),
    ),
  ]
    .filter((key): key is string => !!key)
    .map((key) => t(key));
  const areaLabel = address.data?.area
    ? customerAreaLabel(address.data.area, t)
    : p?.city
      ? String(p.city)
      : "";
  const roleLine = joinUiParts(
    [roleTitles.join(uiListSeparator(i18n.language)), areaLabel].filter(Boolean),
    i18n.language,
  );
  const primaryLanguage = p?.languages?.[0];
  const languageLabel =
    primaryLanguage === "ar"
      ? t("common.arabic")
      : primaryLanguage === "en"
        ? t("common.english")
        : primaryLanguage;
  const startBooking = () =>
    router.push({
      pathname: "/book/[providerId]",
      params:
        fromServiceId && available.some((row) => row.service.id === fromServiceId)
          ? {
              providerId: id,
              serviceId: fromServiceId,
              ...(serviceMode === "online" ? { serviceMode: "online" } : {}),
              ...(forWhom ? { forWhom } : {}),
              ...(capabilityId ? { capabilityId } : {}),
            }
          : {
              providerId: id,
              ...(serviceMode === "online" ? { serviceMode: "online" } : {}),
              ...(forWhom ? { forWhom } : {}),
            },
    });
  return (
    <Page
      title={name}
      scrollHeader
      queries={[provider, services, bookable, caps, availability, favoriteIds]}
      contentStyle={{ paddingTop: 0, gap: space.lg }}
      header={
        <View
          style={{
            backgroundColor: heroColor,
            minHeight: metrics.profileHeroHeight,
            justifyContent: "flex-end",
            paddingBottom: metrics.profileAvatar / 2 + space.sm,
          }}
        >
          <View style={[customerStyle.row, { justifyContent: "space-between" }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              style={heroIconStyle}
              onPress={() => (router.canGoBack() ? router.back() : router.navigate("/home"))}
            >
              <Back size={22} color={colors.ink} />
            </Pressable>
            <View style={[customerStyle.row, { gap: 0 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.share")}
                style={heroIconStyle}
                onPress={() => {
                  setShareError(false);
                  void Share.share({
                    title: name,
                    message: `${appConfig.webOrigin}/provider/${encodeURIComponent(id)}`,
                    url: `${appConfig.webOrigin}/provider/${encodeURIComponent(id)}`,
                  }).catch(() => setShareError(true));
                }}
              >
                <Share2 size={22} color={colors.ink} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(liked ? "mobile.unfavorite" : "mobile.favorite")}
                accessibilityState={{
                  selected: liked,
                  disabled: favorite.isPending || favoriteIds.isLoading || favoriteIds.isError,
                }}
                disabled={favorite.isPending || favoriteIds.isLoading || favoriteIds.isError}
                style={heroIconStyle}
                onPress={() => {
                  hapticLightImpact();
                  favorite.mutate(
                    { providerId: id, on: !liked },
                    {
                      onSuccess: () =>
                        toast.show(
                          t(liked ? "mobile.removedFavorite" : "bookingDetail.savedFavorite"),
                        ),
                    },
                  );
                }}
              >
                <Heart
                  size={22}
                  color={liked ? colors.brand : colors.ink}
                  fill={liked ? colors.brand : "transparent"}
                />
              </Pressable>
            </View>
          </View>
        </View>
      }
      footer={
        p && available.length && stickyPriceLine ? (
          <View
            style={{ marginHorizontal: -space.lg, marginBottom: -space.md, marginTop: -space.sm }}
          >
            <StickyPriceBar
              lead={t("common.from")}
              price={stickyPriceLine}
              buttonLabel={t("providerProfile.bookWith", { name: firstName })}
              onPress={startBooking}
            />
            {cancelHint ? (
              <Text
                size="xs"
                tone="muted"
                style={{ textAlign: "center", paddingHorizontal: space.lg }}
              >
                {t(cancelHint.key, cancelHint.params)}
              </Text>
            ) : null}
          </View>
        ) : undefined
      }
    >
      <ActionError error={shareError || favorite.error} />
      <QueryState query={provider} empty={!p} emptyKey="provider2.notFound" skeleton="detail">
        {p ? (
          <>
            <View style={{ marginTop: -metrics.profileAvatar / 2, gap: space.md }}>
              <View
                style={{
                  width: metrics.profileAvatar,
                  height: metrics.profileAvatar,
                  borderRadius: metrics.profileAvatar / 2,
                  borderWidth: 4,
                  borderColor: colors.background,
                  backgroundColor: colors.surface,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Avatar
                  raw={p.profile.avatar_url}
                  name={name}
                  categorySlug={available[0]?.service.category?.slug}
                  size={metrics.profileAvatar - 8}
                  round
                />
              </View>
              <View style={{ gap: space.sm }}>
                <Text size="h1" weight="bold">
                  {name}
                </Text>
                {roleLine ? <Text tone="muted">{roleLine}</Text> : null}
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <ProfileStatCard
                value={
                  Number(p.ratings.rating_count) > 0
                    ? providerRatingSummary(
                        Number(p.ratings.rating_avg),
                        t("providerPage.reviewCount", {
                          count: Number(p.ratings.rating_count),
                        }),
                        i18n.language,
                      )
                    : t("providerPage.newOnFamy")
                }
                label={
                  Number(p.ratings.rating_count) > 0 ? t("providerPage.reviewsStat") : undefined
                }
              />
              {Number(p.years_experience) > 0 ? (
                <ProfileStatCard
                  value={t("providerPage.years", {
                    count: Number(p.years_experience),
                  })}
                  label={t("providerPage.experience")}
                />
              ) : null}
              {languageLabel ? (
                <ProfileStatCard
                  value={String(languageLabel)}
                  label={t("providerProfile.languages")}
                />
              ) : null}
            </View>
            <ProviderTrustBadges
              providerId={id}
              tutoring={onlyTutoring}
              verifiedFallback={p.is_verified}
            />
            <ProviderBookingDecision
              providerId={id}
              services={available}
              preferredServiceId={fromServiceId}
              hourlyRate={Number(p.hourly_rate ?? 0)}
              showPrice={false}
            />
            {sitterTerms.data?.[0]?.special_needs_experience ? (
              <Text size="sm" tone="brand" weight="bold" testID="provider-special-needs-badge">
                {t("babysittingBooking.specialExperienceBadge")}
              </Text>
            ) : null}
            {bio ? (
              <Section title={t("providerPage.about", { name: firstName })}>
                <TranslatedText
                  authored={{ ar: p.bio_ar, en: p.bio_en }}
                  translation={bioTranslations.data?.get(translationKey(id, "bio"))}
                  lang={textLang}
                  style={{ lineHeight: 23 }}
                />
                {p.languages?.length ? (
                  <Text size="sm" tone="muted">
                    {t("providerPage.languages")}:{" "}
                    {p.languages
                      .map((code) =>
                        code === "ar"
                          ? t("common.arabic")
                          : code === "en"
                            ? t("common.english")
                            : code,
                      )
                      .join("، ")}
                  </Text>
                ) : null}
                <QueryState
                  query={{
                    isLoading: services.isLoading || bookable.isLoading || caps.isLoading,
                    isError: services.isError || bookable.isError || caps.isError,
                    refetch: () =>
                      Promise.all([services.refetch(), bookable.refetch(), caps.refetch()]),
                  }}
                >
                  {care.length ? (
                    <Section title={t("providerPage.services")}>
                      <View
                        style={{
                          borderRadius: radius.lg,
                          backgroundColor: colors.surface,
                          paddingHorizontal: space.lg,
                        }}
                      >
                        {care.map((row, index) => {
                          const s = row.service;
                          const fixed = isFixedPackage(s);
                          const effective = bookable.data?.get(s.id);
                          const rate = fixed
                            ? (row.price_override ?? effective)
                            : (effective ?? row.price_override ?? p.hourly_rate);
                          const pack = fixed ? packageLabel(s) : null;
                          return (
                            <View key={s.id}>
                              <View
                                style={[
                                  customerStyle.row,
                                  {
                                    justifyContent: "space-between",
                                    minHeight: 60,
                                    gap: space.md,
                                  },
                                ]}
                              >
                                <Text weight="bold" style={{ flex: 1 }}>
                                  {localized(s, i18n.language)}
                                </Text>
                                {rate == null ? null : (
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "baseline",
                                      gap: space.xs,
                                    }}
                                  >
                                    <Text weight="bold">{money(rate, i18n.language)}</Text>
                                    {!fixed ? (
                                      <Text size="caption" tone="muted">
                                        {t("common.perHourShort")}
                                      </Text>
                                    ) : pack ? (
                                      <Text size="caption" tone="muted">
                                        {t(pack.key, pack.values)}
                                      </Text>
                                    ) : null}
                                  </View>
                                )}
                              </View>
                              {row.preparation_notes ? (
                                <CustomerPreparationNotesSection
                                  notes={row.preparation_notes}
                                  providerServiceId={row.id}
                                />
                              ) : null}
                              {index < care.length - 1 ? (
                                <View style={{ height: 1, backgroundColor: colors.border }} />
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    </Section>
                  ) : null}
                  {groups.length ? (
                    <Section title={t("providerPage.teaches")}>
                      {capRows.some((c) => c.subjectCode.startsWith("lang_")) ? (
                        <Text tone="muted" size="sm" weight="bold">
                          {t("languages.boundary")}
                        </Text>
                      ) : null}
                      {groups.map((g) => {
                        const price = teachingGroupPrice(g, t, (v) => money(v, i18n.language));
                        return (
                          <View
                            key={g.key}
                            style={{
                              borderRadius: 16,
                              padding: space.lg,
                              backgroundColor: colors.surface2,
                              gap: space.xs,
                            }}
                          >
                            <Text weight="bold">
                              {g.curriculum
                                ? joinUiParts([g.subject, g.curriculum], i18n.language)
                                : g.subject}
                            </Text>
                            <Text size="sm" tone="muted">
                              {g.ranges
                                .map((range) =>
                                  range.to ? t("providerPage.levelRange", range) : range.from,
                                )
                                .join("، ")}
                            </Text>
                            {price ? (
                              <Text size="sm" weight="bold" tone="brand">
                                {price}
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                      <FirstLessonGuaranteePromise
                        categorySlugs={providerServiceCategorySlugs({ services: available })}
                      />
                    </Section>
                  ) : null}
                  {!available.length ? (
                    <View
                      style={{
                        borderRadius: 16,
                        padding: space.lg,
                        backgroundColor: colors.surface2,
                      }}
                    >
                      <Text tone="muted" style={{ textAlign: "center" }}>
                        {t("providerPage.notBookable", { name: firstName })}
                      </Text>
                    </View>
                  ) : null}
                </QueryState>
                <ProviderCredentialsSection providerId={id} />
                <Section title={t("providerTrust.reviewsHeading")}>
                  <PublicProviderReviews
                    providerId={id}
                    onReport={session?.user ? (reviewId) => setReportReviewId(reviewId) : undefined}
                  />
                </Section>
                <Section title={t("providerPage.hours")}>
                  <QueryState query={availability}>
                    {hours.length ? (
                      hours.map((line) => <Text key={line}>{line}</Text>)
                    ) : (
                      <Text tone="muted">{t("providerPage.noHours")}</Text>
                    )}
                  </QueryState>
                  <Text size="xs" tone="muted">
                    {t("providerPage.hoursHint")}
                  </Text>
                </Section>
              </Section>
            ) : null}
          </>
        ) : null}
      </QueryState>
      {reportReviewId ? (
        <UgcReportSheet
          visible
          subjectType="review"
          reviewId={reportReviewId}
          onClose={() => setReportReviewId(null)}
        />
      ) : null}
    </Page>
  );
}
