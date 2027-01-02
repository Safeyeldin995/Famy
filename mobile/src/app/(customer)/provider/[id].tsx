import type { ReactNode } from "react";
import { providerServiceCategorySlugs } from "@shared/offers/launchOffers";
import { useEffect, useState } from "react";
import { logFamyEvent } from "@/lib/analytics";
import { Pressable, Share, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, BadgeCheck, Heart, Share2, Star } from "lucide-react-native";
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
import { useProviderTrustStats } from "@/lib/trustQueries";
import { appConfig } from "@/lib/supabase";
import { providerRatingSummary } from "@/lib/providerRating";
import { joinUiParts, uiListSeparator } from "@shared/format/uiJoin";
import { localized, money } from "@/lib/presentation";
import { isFixedPackage, packageLabel } from "@shared/pricing/servicePackages";
import { workingHoursSummary } from "@shared/provider/workingHoursSummary";
import { hapticLightImpact } from "@/ui/haptics";
import { groupTeaching, teachingGroupPrice } from "@shared/provider/teachingGroups";
import { useCurriculaWithStyle } from "@/lib/studentMatchQueries";
import { ProviderTrustBadges, PublicProviderReviews } from "@/ui/provider/ProviderTrust";
import { useBabysittingTerms, useElderCareTerms } from "@/lib/bookingQueries";
import { ElderCareTypeLabel } from "@/ui/customer/ElderCareTypeLabel";
import { normalizeAvatarStyle } from "@shared/avatar/avatarStyle";
import { ProviderCredentialsSection } from "@/ui/provider/ProviderCredentialsSection";
import { Avatar } from "@/ui/ProviderCard";
import { Page, QueryState, ActionError, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { colors, radius, serviceColorForCategory, shadow, space } from "@/ui/theme";
import { StickyPriceBar } from "@/ui/v2";
import { useToast } from "@/ui/Toast";
import { customerStyle } from "@/ui/customer/Primitives";
import { ProviderBookingDecision } from "@/ui/customer/ProviderBookingDecision";
import { normalizeServiceDeliveryMode } from "@shared/online/serviceMode";
import { useCancellationPolicy } from "@/lib/caseQueries";
import {
  cancellationPolicyLine,
  normalizeCancellationPolicy,
  policyModesToShow,
} from "@/lib/customerCasesPure";
import { useSession } from "@/lib/session";
import { UgcReportSheet } from "@/ui/ugc/UgcReportSheet";
import { FirstLessonGuaranteePromise } from "@/ui/FirstLessonGuarantee";
import {
  isTutoringCategorySlug,
  onlineTeachingCapabilities,
  neutralTeacherRoleKey,
} from "@shared/tutoring/teachingCapabilities";
import { teachingCapabilitiesForMode } from "@shared/tutoring/capabilitySessionPrice";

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

function StatColumn({
  value,
  label,
  first,
}: {
  value: ReactNode;
  label?: string;
  first?: boolean;
}) {
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: space.xs,
        paddingHorizontal: space.sm,
        ...(first ? {} : { borderStartWidth: 1, borderStartColor: colors.border }),
      }}
    >
      {value}
      {label ? (
        <Text size="xs" tone="muted">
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
  const inPersonPolicy = useCancellationPolicy("in_person");
  const onlinePolicy = useCancellationPolicy("online");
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
  const trustStats = useProviderTrustStats(id).data ?? null;
  // Cancellation line(s): the chosen mode only, else one line per mode this provider offers.
  const policyModes = policyModesToShow(
    serviceModeParam ? serviceMode : null,
    onlineTeachingCapabilities(caps.data ?? []).length > 0,
  );
  const cancelLines = policyModes.flatMap((mode) => {
    const line = cancellationPolicyLine(
      normalizeCancellationPolicy((mode === "online" ? onlinePolicy : inPersonPolicy).data),
      (amount) => money(amount, i18n.language),
    );
    if (!line) return [];
    const text = t(line.key, line.params);
    return [
      policyModes.length > 1
        ? t("bookFlow.policyModeLine", {
            mode: t(
              mode === "online" ? "bookFlow.policyModeOnline" : "bookFlow.policyModeInPerson",
            ),
            line: text,
          })
        : text,
    ];
  });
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
  // Type label only for providers who offer an elder-care service; the lookup is skipped otherwise.
  const offersElderCare = available.some((row) => row.service.category?.slug === "elderly-care");
  const elderTerms = useElderCareTerms(id ? [String(id)] : [], offersElderCare);
  const elderCareType = offersElderCare
    ? (elderTerms.data?.find((row) => row.provider_id === String(id))?.care_type ?? null)
    : null;
  const sitterTerms = useBabysittingTerms(id ? [id] : [], offersBabysitting);
  const tutoringIds = new Set(
    available
      .filter((row) => isTutoringCategorySlug(row.service.category?.slug))
      .map((row) => row.service.id),
  );
  const pricedCapRows =
    serviceMode === "online" ? teachingCapabilitiesForMode(capRows, "online") : capRows;
  const groups = groupTeaching(
    pricedCapRows.filter((cap) => tutoringIds.has(cap.serviceId)),
    new Map((curricula.data ?? []).map((c) => [c.code, c.level_label_style] as const)),
    ar ? "ar" : "en",
  );
  const onlyTutoring = available.length > 0 && care.length === 0;
  const name = p?.profile.full_name || t("provider2.unnamed");
  const firstName = name.split(" ")[0];
  const bio = (ar ? p?.bio_ar : p?.bio_en) || p?.bio_en || p?.bio_ar;
  const hours = workingHoursSummary(availability.data ?? [], t);
  const placeText = trustStats
    ? joinUiParts(
        [
          trustStats.offers_in_person ? t("providerTrust.inPerson") : null,
          trustStats.offers_online ? t("providerTrust.online") : null,
        ].filter((part): part is string => !!part),
        i18n.language,
      )
    : "";
  const Back = ar ? ArrowRight : ArrowLeft;
  const iconStyle = {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.overlayWhite70,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };
  return (
    <Page
      title={name}
      queries={[provider, services, bookable, caps, availability, favoriteIds]}
      scrollHeader
      contentStyle={{ paddingTop: 0, gap: space.lg }}
      header={
        <View
          style={{
            height: 150,
            backgroundColor: serviceColorForCategory(available[0]?.service.category?.slug),
            overflow: "hidden",
          }}
        >
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              start: -50,
              top: -30,
              width: 220,
              height: 220,
              borderRadius: radius.pill,
              backgroundColor: colors.overlayWhite35,
            }}
          />
          <View
            style={[
              customerStyle.row,
              {
                justifyContent: "space-between",
                paddingHorizontal: space.lg,
                paddingTop: space.md,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              style={iconStyle}
              // Back to the list the parent came from, with its filters (issue 795); home only when
              // the profile was opened from a link or a notification.
              onPress={() => (router.canGoBack() ? router.back() : router.navigate("/home"))}
            >
              <Back size={20} color={colors.foreground} />
            </Pressable>
            <View style={[customerStyle.row, { gap: space.sm }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.share")}
                style={iconStyle}
                onPress={() => {
                  setShareError(false);
                  void Share.share({
                    title: name,
                    message: `${appConfig.webOrigin}/provider/${encodeURIComponent(id)}`,
                    url: `${appConfig.webOrigin}/provider/${encodeURIComponent(id)}`,
                  }).catch(() => setShareError(true));
                }}
              >
                <Share2 size={20} color={colors.foreground} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(liked ? "mobile.unfavorite" : "mobile.favorite")}
                accessibilityState={{
                  selected: liked,
                  disabled: favorite.isPending || favoriteIds.isLoading || favoriteIds.isError,
                }}
                disabled={favorite.isPending || favoriteIds.isLoading || favoriteIds.isError}
                style={iconStyle}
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
                  size={20}
                  color={liked ? colors.brand : colors.foreground}
                  fill={liked ? colors.brand : "transparent"}
                />
              </Pressable>
            </View>
          </View>
        </View>
      }
      footer={
        p && available.length ? (
          <StickyPriceBar
            priceLabel={t("providerPage.startsFrom")}
            priceValue={
              <ProviderBookingDecision
                providerId={id}
                services={available}
                preferredServiceId={fromServiceId}
                hourlyRate={Number(p.hourly_rate ?? 0)}
                serviceMode={serviceMode}
                priceOnly
              />
            }
            ctaLabel={t("providerProfile.bookNowShort")}
            onCta={() =>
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
              })
            }
          />
        ) : undefined
      }
    >
      <ActionError error={shareError || favorite.error} />
      <QueryState query={provider} empty={!p} emptyKey="provider2.notFound" skeleton="detail">
        {p ? (
          <>
            <View style={{ alignItems: "flex-start", marginTop: -60 }}>
              <View
                style={[
                  {
                    width: 104,
                    height: 104,
                    borderRadius: radius.pill,
                    backgroundColor: colors.surface,
                    borderWidth: 5,
                    borderColor: colors.surface,
                    overflow: "hidden",
                  },
                  shadow.card,
                ]}
              >
                <Avatar
                  raw={p.profile.avatar_url}
                  avatarStyle={p.profile.avatar_style}
                  name={name}
                  categorySlug={available[0]?.service.category?.slug}
                  size={94}
                  round
                />
              </View>
            </View>
            <View style={{ gap: space.xs, marginTop: -space.xs }}>
              <View style={[customerStyle.row, { gap: space.sm }]}>
                <Text size="h1" weight="heavy" style={{ flexShrink: 1 }}>
                  {name}
                </Text>
                {p.is_verified ? (
                  <BadgeCheck
                    size={22}
                    color={colors.success}
                    accessible
                    accessibilityLabel={t("common.verified")}
                  />
                ) : null}
              </View>
              <ElderCareTypeLabel
                careType={elderCareType}
                gender={normalizeAvatarStyle(p.profile.avatar_style)}
              />
              <Text tone="muted">
                {[
                  ...new Set(
                    available.map(
                      (row) =>
                        neutralTeacherRoleKey(row.service.category?.slug) ??
                        (row.service.category?.slug === "babysitting" ? "roles.babysitter" : null),
                    ),
                  ),
                ]
                  .filter((key): key is string => !!key)
                  .map((key) => t(key))
                  .join(uiListSeparator(i18n.language))}
              </Text>
            </View>
            <View
              style={[
                {
                  flexDirection: "row",
                  backgroundColor: colors.surface,
                  borderRadius: radius.card,
                  paddingVertical: space.md,
                },
                shadow.card,
              ]}
            >
              <StatColumn
                first
                label={Number(p.ratings.rating_count) > 0 ? t("providerProfile.rating") : undefined}
                value={
                  Number(p.ratings.rating_count) > 0 ? (
                    <View style={[customerStyle.row, { gap: space.xs }]}>
                      <Star size={16} color={colors.ratingGold} fill={colors.ratingGold} />
                      <Text size="sm" weight="bold">
                        {providerRatingSummary(
                          Number(p.ratings.rating_avg),
                          t("providerPage.reviewCount", { count: Number(p.ratings.rating_count) }),
                          i18n.language,
                        )}
                      </Text>
                    </View>
                  ) : (
                    <Text size="sm" weight="bold" tone="muted">
                      {t("providerPage.newOnFamy")}
                    </Text>
                  )
                }
              />
              {placeText ? (
                <StatColumn
                  label={t("providerPage.servicePlace")}
                  value={
                    <Text size="sm" weight="bold" style={{ textAlign: "center" }}>
                      {placeText}
                    </Text>
                  }
                />
              ) : null}
              {p.languages?.length ? (
                <StatColumn
                  label={t("providerPage.languages")}
                  value={
                    <Text size="sm" weight="bold" style={{ textAlign: "center" }}>
                      {joinUiParts(
                        p.languages.map((code) =>
                          code === "ar"
                            ? t("common.arabic")
                            : code === "en"
                              ? t("common.english")
                              : code,
                        ),
                        i18n.language,
                      )}
                    </Text>
                  }
                />
              ) : null}
            </View>
            <ProviderTrustBadges
              providerId={id}
              tutoring={onlyTutoring}
              verifiedFallback={p.is_verified}
              showModes={false}
            />
            <ProviderBookingDecision
              providerId={id}
              services={available}
              preferredServiceId={fromServiceId}
              hourlyRate={Number(p.hourly_rate ?? 0)}
              serviceMode={serviceMode}
              showPrice={false}
            />
            {cancelLines.length ? (
              <View style={{ gap: space.xs }}>
                <Text size="sm" weight="bold">
                  {t("providerPage.cancellation")}
                </Text>
                {cancelLines.map((line) => (
                  <Text key={line} size="sm" tone="muted">
                    {line}
                  </Text>
                ))}
              </View>
            ) : null}
            {sitterTerms.data?.[0]?.special_needs_experience ? (
              <Text size="sm" tone="success" weight="bold" testID="provider-special-needs-badge">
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
                      {care.map((row) => {
                        const s = row.service;
                        const fixed = isFixedPackage(s);
                        const effective = bookable.data?.get(s.id);
                        const rate = fixed
                          ? (row.price_override ?? effective)
                          : (effective ?? row.price_override ?? p.hourly_rate);
                        const pack = fixed ? packageLabel(s) : null;
                        return (
                          <View
                            key={s.id}
                            style={{
                              paddingVertical: space.md,
                              borderBottomWidth: 1,
                              borderBottomColor: colors.border,
                              gap: space.sm,
                            }}
                          >
                            <View style={[customerStyle.row, { justifyContent: "space-between" }]}>
                              <View style={{ flex: 1 }}>
                                <Text weight="bold">{localized(s, i18n.language)}</Text>
                                <Text size="xs" tone="muted">
                                  {pack
                                    ? t(
                                        pack.key === "packages.fullDay"
                                          ? "providerPage.fullDayHint"
                                          : pack.key === "packages.overnight"
                                            ? "providerPage.overnightHint"
                                            : pack.key,
                                        pack.values,
                                      )
                                    : t("providerPage.hourlyHint")}
                                </Text>
                              </View>
                              {rate == null ? null : (
                                <Text weight="bold" tone="brand">
                                  {fixed
                                    ? money(rate, i18n.language)
                                    : t("providerPage.perHour", {
                                        price: money(rate, i18n.language),
                                      })}
                                </Text>
                              )}
                            </View>
                            <CustomerPreparationNotesSection
                              notes={row.preparation_notes}
                              providerServiceId={row.id}
                            />
                          </View>
                        );
                      })}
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
                              {joinUiParts(
                                g.ranges.map((range) =>
                                  range.to ? t("providerPage.levelRange", range) : range.from,
                                ),
                                i18n.language,
                              )}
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
