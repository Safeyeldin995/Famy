import { hasAnswer, readFailed } from "@shared/query/readPolicy";
import { useMemo } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Bell, CalendarDays, MessageCircle } from "lucide-react-native";
import { unreadConversationCount, useConversations } from "@/lib/chatQueries";
import { dashboardUpcomingBookings } from "@shared/provider/providerWorkHelpers";
import { earningsHeadlineKind } from "@shared/earnings/aggregateProviderEarnings";
import { pickProviderNextAction } from "@shared/provider/providerNextAction";
import {
  useMyProvider,
  useMyProviderServices,
  useProUnreadNotificationCount,
  useProviderBookings,
  useProviderEarnings,
} from "@/lib/provider/queries";
import { useMyProviderServicesDetailed, useProviderDocuments } from "@/lib/provider/profileQueries";
import { joinUiParts } from "@shared/format/uiJoin";
import { cairoBookingDayKey } from "@shared/provider/providerJobsList";
import { money } from "@/lib/presentation";
import { customerNumber } from "@/lib/customerFormat";
import { ProviderBookingCard, type ProviderCardBooking } from "@/ui/provider/ProviderBookingCard";
import { TutorTeachingDataBanner } from "@/ui/provider/TutorTeachingDataBanner";
import { ApprovedProfileCompletion } from "@/ui/provider/ApprovedProfileCompletion";
import { TutorDemandCard } from "@/ui/provider/TutorDemandCard";
import { Page, QueryState, moneyTextStyle } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { SwitchTrack } from "@/ui/Switch";
import { ProviderEmptyState } from "@/ui/ProviderEmptyState";
import { ProviderNextActionStrip } from "@/ui/provider/ProviderNextActionStrip";
import { LetterAvatar } from "@/ui/provider/v5";
import { colors, radius, sectionGap, space } from "@/ui/theme";
import { proState, visibilityModel } from "@shared/provider/proHomeModel";
import { pendingTeachingServiceIds } from "@shared/provider/pendingTeachingServices";
import { useMyMarketplaceEligibility, useMyProviderZones } from "@/lib/provider/proHomeQueries";
import { useMyTeachingCapabilities } from "@/lib/provider/teachingQueries";
import { ProStateHome, VisibilityBlock } from "@/ui/provider/ProHome";
import { useProviderAvailability } from "@/lib/provider/queries";
import { Button } from "@/ui/Button";

function ApprovedDashboard() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const providerId = provider?.id as string | undefined;
  const bookingsQ = useProviderBookings(providerId);
  const earningsQ = useProviderEarnings(providerId);
  const servicesQ = useMyProviderServices(providerId);
  const servicesDetailedQ = useMyProviderServicesDetailed(providerId);
  const docsQ = useProviderDocuments(providerId);
  const unreadQ = useProUnreadNotificationCount();
  const conversationsQ = useConversations();
  const eligibilityQ = useMyMarketplaceEligibility(providerId);
  const zonesQ = useMyProviderZones(providerId);
  const teachingQ = useMyTeachingCapabilities(providerId);
  const pendingTeaching = useMemo(
    () =>
      pendingTeachingServiceIds(
        teachingQ.data ?? [],
        (servicesDetailedQ.data ?? []).map((row) => {
          const svc = (Array.isArray(row.service) ? row.service[0] : row.service) as
            | { minimum_price?: number | null; maximum_price?: number | null }
            | null
            | undefined;
          return {
            id: row.service_id,
            minimum_price: svc?.minimum_price,
            maximum_price: svc?.maximum_price,
          };
        }),
      ),
    [teachingQ.data, servicesDetailedQ.data],
  );
  const visibility = visibilityModel(eligibilityQ.data ?? [], {
    zoneCount: zonesQ.data?.length ?? 0,
    vacation: !!provider?.vacation_mode,
    lang: i18n.language.startsWith("ar") ? "ar" : "en",
    offeringMode: provider?.offering_mode as string | undefined,
    pendingTeaching,
  });
  const messageUnread = unreadConversationCount(conversationsQ.data);
  const profile = provider?.profile as
    { full_name?: string; avatar_url?: string; avatar_style?: string | null } | undefined;
  const firstName = (profile?.full_name?.trim().split(/\s+/)[0] || "").trim();
  const all = (bookingsQ.data ?? []) as ProviderCardBooking[];
  const pending = all
    .filter((booking) => booking.status === "pending")
    .sort((a, b) => +new Date(String(b.created_at ?? 0)) - +new Date(String(a.created_at ?? 0)));
  // Cairo calendar day (not the phone's), and jobs already under way always stay.
  const upcoming = dashboardUpcomingBookings(all);
  const nextAction = useMemo(() => {
    if (!bookingsQ.data) return null;
    const services = (servicesQ.data ?? []) as { status?: string }[];
    const docs = (docsQ.data ?? []) as { status?: string; type?: string }[];
    const requiredTypes = new Set(["id_card_front", "id_card_back"]);
    const missingDocument =
      docs.some((d) => d.status === "rejected") ||
      [...requiredTypes].some(
        (type) => !docs.some((d) => d.type === type && d.status === "approved"),
      );
    const rejectedService = services.some((s) => s.status === "rejected");
    return pickProviderNextAction({
      pending,
      upcoming,
      missingDocument,
      rejectedService,
    });
  }, [bookingsQ.data, docsQ.data, pending, servicesQ.data, upcoming]);
  // With an open request the request is the one next action; otherwise show the strip.
  // The request card already is the next action for a pending request.
  const showNextAction = !!nextAction && nextAction.kind !== "pending_request";
  const mtdNet = earningsQ.data?.mtd.net ?? 0;
  const mtdBookingValue = earningsQ.data?.mtd.bookingValue ?? 0;
  const mtdKind = earningsHeadlineKind(mtdNet > 0, mtdBookingValue > 0);
  const ratings = provider?.ratings as
    { rating_avg?: number }[] | { rating_avg?: number } | undefined;
  const rating = (Array.isArray(ratings) ? ratings[0]?.rating_avg : ratings?.rating_avg) ?? null;
  const acceptingBookings = !provider?.vacation_mode;
  // Real values only: a tile with no value is hidden.
  const stats: {
    key: string;
    label: string;
    value: string;
    href: "/earnings" | "/pro-my-reviews" | "/jobs";
  }[] = [];
  const monthValue = mtdKind === "bookingValue" ? mtdBookingValue : mtdNet;
  if (monthValue > 0) {
    stats.push({
      key: "month",
      label: t(mtdKind === "bookingValue" ? "proWork.monthValue" : "proWork.monthNet"),
      value: money(monthValue, i18n.language),
      href: "/earnings",
    });
  }
  if (rating) {
    stats.push({
      key: "rating",
      label: t("proWork.rating"),
      value: Number(rating).toFixed(1),
      href: "/pro-my-reviews",
    });
  }

  const header = (
    <View style={plumHeader}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <View
          style={{
            borderWidth: 2,
            borderColor: colors.plumRing,
            borderRadius: radius.pill,
          }}
        >
          <LetterAvatar
            raw={profile?.avatar_url}
            avatarStyle={profile?.avatar_style}
            size={44}
            name={firstName || t("pro.common.greetingFallback")}
          />
        </View>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text size="caption" style={{ color: colors.onPlumMuted }}>
            {t("pro.dashboard.greetingHi")}
          </Text>
          <Text weight="heavy" tone="inverse" numberOfLines={1}>
            {firstName || t("pro.common.greetingFallback")}
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Pressable
            testID="pro-home-messages"
            accessibilityRole="button"
            accessibilityLabel={t("nav.messages")}
            onPress={() => router.push("/pro-messages")}
            style={plumHeaderIcon}
          >
            <MessageCircle size={20} color={colors.brandForeground} />
            {messageUnread > 0 ? <View style={plumHeaderBadge} /> : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("notifs.title")}
            onPress={() => router.push("/pro-notifications")}
            style={plumHeaderIcon}
          >
            <Bell size={20} color={colors.brandForeground} />
            {(unreadQ.data ?? 0) > 0 ? <View style={plumHeaderBadge} /> : null}
          </Pressable>
        </View>
      </View>
      {stats.length ? (
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {stats.map((stat) => (
            <Pressable
              key={stat.key}
              accessibilityRole="button"
              accessibilityLabel={`${stat.label}: ${stat.value}`}
              onPress={() => router.push(stat.href)}
              style={statTile}
            >
              <Text weight="heavy" size="lg" tone="inverse" style={moneyTextStyle(i18n.language)}>
                {stat.value}
              </Text>
              <Text size="caption" style={{ color: colors.onPlumMuted }} numberOfLines={2}>
                {stat.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          acceptingBookings
            ? t("pro.dashboard.scheduleCard")
            : t("pro.dashboard.scheduleStatusVacation")
        }
        onPress={() => router.push("/schedule")}
        style={availabilityRow}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flex: 1 }}>
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: acceptingBookings ? colors.onlineDot : colors.mutedLight,
            }}
          />
          <Text weight="heavy" size="label" tone="inverse" style={{ flex: 1 }}>
            {acceptingBookings
              ? t("pro.dashboard.scheduleCard")
              : t("pro.dashboard.scheduleStatusVacation")}
          </Text>
        </View>
        <SwitchTrack on={acceptingBookings} onColor={colors.success} />
      </Pressable>
    </View>
  );
  const todayKey = cairoBookingDayKey(new Date());
  const allToday = upcoming.every((b) => cairoBookingDayKey(new Date(b.start_at)) === todayKey);
  const newest = pending[0];
  const moreRequests = pending.length - 1;
  return (
    <Page
      tab
      title={t("pro.nav.dashboard")}
      scrollHeader
      header={header}
      backgroundColor={colors.surface2}
      queries={[p, bookingsQ, earningsQ, eligibilityQ]}
      contentStyle={{ paddingTop: space.md, gap: sectionGap }}
    >
      <TutorTeachingDataBanner />
      {readFailed(eligibilityQ) ? (
        <View style={{ backgroundColor: colors.surface, borderRadius: 20, padding: space.lg, gap: space.sm }}>
          <Text>{t("proHome.loadError")}</Text>
          <Button variant="secondary" label={t("common.retry")} onPress={() => void eligibilityQ.refetch()} />
        </View>
      ) : hasAnswer(eligibilityQ) ? (
        <VisibilityBlock model={visibility} hasRequest={pending.length > 0} />
      ) : null}
      <QueryState query={bookingsQ}>
        {newest ? <ProviderBookingCard booking={newest} request emphasize /> : null}
      </QueryState>
      {moreRequests > 0 ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("pro.dashboard.moreRequests", { count: moreRequests })}
          onPress={() => router.push("/jobs")}
          style={{ minHeight: 48, justifyContent: "center" }}
        >
          <Text tone="brand" weight="heavy">
            {t("pro.dashboard.moreRequests", { count: moreRequests })}
          </Text>
        </Pressable>
      ) : null}
      {showNextAction && nextAction ? <ProviderNextActionStrip action={nextAction} /> : null}
      {upcoming.length ? (
        <View>
          <Text weight="heavy" size="lg" style={{ minHeight: 44, textAlignVertical: "center" }}>
            {allToday ? t("pro.dashboard.today") : t("pro.dashboard.upcoming")}
          </Text>
          {upcoming.map((booking) => (
            <ProviderBookingCard key={booking.id} booking={booking} />
          ))}
        </View>
      ) : !pending.length ? (
        <View>
          <ProviderEmptyState
            icon={CalendarDays}
            title={t("pro.dashboard.noRequests")}
            body={t("pro.dashboard.noRequestsBody")}
          />
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t("pro.common.seeAll")}
            onPress={() => router.push("/schedule")}
            style={{ minHeight: 48, justifyContent: "center", alignItems: "center" }}
          >
            <Text tone="brand" weight="heavy">
              {t("pro.common.seeAll")}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <ApprovedProfileCompletion providerId={providerId} />
      <TutorDemandCard limit={3} />
    </Page>
  );
}

const plumHeader = {
  backgroundColor: colors.plum,
  // Starts below the status bar (Android keeps dark status icons), so round all corners.
  borderTopStartRadius: radius.headerCurve,
  borderTopEndRadius: radius.headerCurve,
  borderBottomStartRadius: radius.headerCurve,
  borderBottomEndRadius: radius.headerCurve,
  paddingHorizontal: space.xl,
  paddingTop: space.lg,
  paddingBottom: space.xl,
  gap: space.md,
};

const plumHeaderIcon = {
  width: 44,
  height: 44,
  borderRadius: radius.pill,
  backgroundColor: colors.plumFill,
  alignItems: "center" as const,
  justifyContent: "center" as const,
};

const plumHeaderBadge = {
  position: "absolute" as const,
  top: 10,
  end: 10,
  width: 8,
  height: 8,
  borderRadius: 4,
  backgroundColor: colors.brand,
};

const availabilityRow = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: space.md,
  backgroundColor: colors.plumPill,
  borderRadius: radius.iconTile,
  paddingHorizontal: space.lg,
  paddingVertical: space.md,
};

const statTile = {
  flex: 1,
  minHeight: 64,
  borderRadius: radius.iconTile,
  paddingHorizontal: space.md,
  paddingVertical: space.sm,
  backgroundColor: colors.plumPill,
  justifyContent: "center" as const,
  gap: space.xs,
};

export default function ProviderDashboard() {
  const { t } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const state = proState(provider?.onboarding_status as string | undefined);
  const availability = useProviderAvailability(provider?.id as string | undefined);
  if (!provider || state === "approved" || state === "draft") return <ApprovedDashboard />;
  return (
    <Page
      tab
      title={t("pro.nav.dashboard")}
      queries={[p, availability]}
      backgroundColor={colors.surface2}
      contentStyle={{ paddingTop: space.md, gap: sectionGap }}
    >
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: space.sm }}>
        <Pressable
          testID="pro-home-messages"
          accessibilityRole="button"
          accessibilityLabel={t("nav.messages")}
          onPress={() => router.push("/pro-messages")}
          style={{ width: 48, height: 48, borderRadius: radius.pill, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" }}
        >
          <MessageCircle size={22} color={colors.foreground} />
        </Pressable>
        <Pressable
          testID="pro-home-notifications"
          accessibilityRole="button"
          accessibilityLabel={t("notifs.title")}
          onPress={() => router.push("/pro-notifications")}
          style={{ width: 48, height: 48, borderRadius: radius.pill, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" }}
        >
          <Bell size={22} color={colors.foreground} />
        </Pressable>
      </View>
      <ProStateHome
        state={state}
        provider={provider}
        hoursMissing={availability.isSuccess && (availability.data ?? []).length === 0}
      />
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
