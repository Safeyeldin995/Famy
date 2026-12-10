import { useCallback, useMemo } from "react";
import { Pressable, StatusBar, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/ui/ProviderCard";
import { Bell, CalendarDays, MessageCircle, Star } from "lucide-react-native";
import { unreadConversationCount, useConversations } from "@/lib/chatQueries";
import { dashboardUpcomingBookings } from "@shared/provider/providerWorkHelpers";
import { earningsHeadlineKind } from "@shared/earnings/aggregateProviderEarnings";
import { pickProviderNextAction } from "@shared/provider/providerNextAction";
import { pickSoonestProviderHomeActiveBooking } from "@shared/home/activeHomeBookings";
import {
  useMyProvider,
  useMyProviderServices,
  useProUnreadNotificationCount,
  useProviderBookings,
  useProviderEarnings,
} from "@/lib/provider/queries";
import { useProviderDocuments } from "@/lib/provider/profileQueries";
import { useProviderPerformanceStats } from "@/lib/provider/journeyQueries";
import { money } from "@/lib/presentation";
import { customerNumber } from "@/lib/customerFormat";
import { joinUiParts } from "@shared/format/uiJoin";
import { ProviderBookingCard, type ProviderCardBooking } from "@/ui/provider/ProviderBookingCard";
import { HomeProviderActiveBookingCard } from "@/ui/provider/HomeProviderActiveBookingCard";
import { TutorTeachingDataBanner } from "@/ui/provider/TutorTeachingDataBanner";
import { ApprovedProfileCompletion } from "@/ui/provider/ApprovedProfileCompletion";
import { TutorDemandCard } from "@/ui/provider/TutorDemandCard";
import { Page, QueryState, moneyTextStyle } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { SwitchTrack } from "@/ui/Switch";
import { Button } from "@/ui/Button";
import { ProviderEmptyState } from "@/ui/ProviderEmptyState";
import {
  ProviderPerformanceCard,
  PERFORMANCE_MIN_REQUESTS,
} from "@/ui/provider/ProviderPerformanceCard";
import { ProviderNextActionStrip } from "@/ui/provider/ProviderNextActionStrip";
import { colors, radius, sectionGap, shadow, space } from "@/ui/theme";

export default function ProviderDashboard() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const providerId = provider?.id as string | undefined;
  const bookingsQ = useProviderBookings(providerId);
  const earningsQ = useProviderEarnings(providerId);
  const statsQ = useProviderPerformanceStats();
  const servicesQ = useMyProviderServices(providerId);
  const docsQ = useProviderDocuments(providerId);
  const unreadQ = useProUnreadNotificationCount();
  const conversationsQ = useConversations();
  const messageUnread = unreadConversationCount(conversationsQ.data);
  const profile = provider?.profile as
    { full_name?: string; avatar_url?: string; avatar_style?: string | null } | undefined;
  const firstName = (profile?.full_name?.trim().split(/\s+/)[0] || "").trim();
  const all = (bookingsQ.data ?? []) as ProviderCardBooking[];
  const pending = all.filter((booking) => booking.status === "pending");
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
  // The active booking card already shows this booking; don't repeat it as «حجزك الجاي».
  const activeHomeBooking =
    !bookingsQ.isError && bookingsQ.data
      ? pickSoonestProviderHomeActiveBooking(
          all.map((b) => ({ ...b, status: String(b.status ?? ""), start_at: String(b.start_at) })),
        )
      : null;
  const showNextAction =
    !!nextAction &&
    !(
      nextAction.kind === "start_job" &&
      activeHomeBooking &&
      nextAction.bookingId === activeHomeBooking.id
    );
  const mtdNet = earningsQ.data?.mtd.net ?? 0;
  const mtdBookingValue = earningsQ.data?.mtd.bookingValue ?? 0;
  const mtdKind = earningsHeadlineKind(mtdNet > 0, mtdBookingValue > 0);
  const ratings = provider?.ratings as
    { rating_avg?: number }[] | { rating_avg?: number } | undefined;
  const rating = (Array.isArray(ratings) ? ratings[0]?.rating_avg : ratings?.rating_avg) ?? null;
  const acceptingBookings = !provider?.vacation_mode;
  // Light status bar icons over the plum band while this tab is focused. A stack entry wins
  // over the root's dark StatusBar and is removed again when the tab loses focus.
  useFocusEffect(
    useCallback(() => {
      const entry = StatusBar.pushStackEntry({ barStyle: "light-content", animated: true });
      return () => StatusBar.popStackEntry(entry);
    }, []),
  );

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
          <Avatar
            raw={profile?.avatar_url}
            avatarStyle={profile?.avatar_style}
            size={44}
            round
            name={firstName || t("pro.common.greetingFallback")}
          />
        </View>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text size="caption" style={{ color: colors.onPlumMuted }}>
            {i18n.language.startsWith("ar") ? "مرحبا" : "Hi"}
          </Text>
          <Text weight="heavy" tone="inverse" numberOfLines={1}>
            {firstName || t("pro.common.greetingFallback")}
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Pressable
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(
          mtdKind === "bookingValue" ? "proWork.monthValue" : "proWork.monthNet",
        )}
        onPress={() => router.push("/earnings")}
        style={{ gap: space.xs }}
      >
        <Text size="caption" style={{ color: colors.onPlumMuted }}>
          {t(mtdKind === "bookingValue" ? "proWork.monthValue" : "proWork.monthNet")}
        </Text>
        <Text weight="heavy" size="numeral" tone="inverse" style={moneyTextStyle(i18n.language)}>
          {money(mtdKind === "bookingValue" ? mtdBookingValue : mtdNet, i18n.language)}
        </Text>
      </Pressable>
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
  const sectionTitle = (title: string, onPress?: () => void) => (
    <View
      style={{
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <Text weight="heavy">{title}</Text>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("pro.common.seeAll")}
          onPress={onPress}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text tone="brand" weight="heavy" size="sm">
            {t("pro.common.seeAll")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
  return (
    <Page
      tab
      title={t("pro.nav.dashboard")}
      scrollHeader
      topInsetColor={colors.plum}
      header={header}
      queries={[p, bookingsQ, earningsQ, statsQ]}
      contentStyle={{ paddingTop: space.md, gap: sectionGap }}
    >
      <TutorTeachingDataBanner />
      {sectionTitle(
        t("pro.dashboard.newRequests"),
        pending.length ? () => router.push("/jobs") : undefined,
      )}
      <QueryState query={bookingsQ} empty={!pending.length} emptyKey="pro.dashboard.noRequestsBody">
        {pending.slice(0, 3).map((booking) => (
          <ProviderBookingCard key={booking.id} booking={booking} request emphasize />
        ))}
      </QueryState>
      {!bookingsQ.isError && bookingsQ.data ? (
        <HomeProviderActiveBookingCard bookings={all} />
      ) : null}
      {showNextAction && nextAction ? <ProviderNextActionStrip action={nextAction} /> : null}
      <View style={{ flexDirection: "row", gap: space.md }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("proReviews.title")}
          onPress={() => router.push("/pro-my-reviews")}
          style={[v4StatCard, { flex: 1 }]}
        >
          <Text weight="bold" size="caption" tone="muted">
            {t("proWork.rating")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            <Star size={16} color={colors.warning} fill={colors.warning} />
            <Text weight="heavy" size="title" style={{ writingDirection: "ltr" }}>
              {rating ? Number(rating).toFixed(2) : "—"}
            </Text>
          </View>
        </Pressable>
        {statsQ.data && provider?.is_verified ? (
          <View style={[v4StatCard, { flex: 1, justifyContent: "center" }]}>
            <Text weight="bold" size="caption" tone="muted">
              {t("proPerformance.acceptance")}
            </Text>
            <Text weight="heavy" size="title" style={{ writingDirection: "ltr" }}>
              {(statsQ.data.request_count ?? 0) >= PERFORMANCE_MIN_REQUESTS &&
              statsQ.data.acceptance_rate != null &&
              Number.isFinite(statsQ.data.acceptance_rate)
                ? `${customerNumber(Math.round(Number(statsQ.data.acceptance_rate) * 10) / 10, i18n.language)}%`
                : "—"}
            </Text>
          </View>
        ) : null}
      </View>
      {statsQ.data && provider?.is_verified ? (
        <ProviderPerformanceCard stats={statsQ.data} />
      ) : null}
      {provider?.vacation_mode ? (
        <Text
          style={{ backgroundColor: colors.brandTint, borderRadius: radius.lg, padding: space.md }}
        >
          {joinUiParts(
            [t("pro.dashboard.vacationOn"), t("pro.dashboard.vacationOnBody")],
            i18n.language,
          )}
        </Text>
      ) : null}
      {sectionTitle(t("pro.dashboard.upcoming"), () => router.push("/jobs"))}
      {upcoming.length ? (
        upcoming.map((booking) => <ProviderBookingCard key={booking.id} booking={booking} />)
      ) : (
        <ProviderEmptyState
          icon={CalendarDays}
          title={t("pro.dashboard.noUpcoming")}
          body={t("pro.bookings.emptyUpcoming")}
        >
          <Button
            label={t("pro.common.seeAll")}
            variant="secondary"
            onPress={() => router.push("/schedule")}
          />
        </ProviderEmptyState>
      )}
      <ApprovedProfileCompletion providerId={providerId} />
      <TutorDemandCard limit={3} />
    </Page>
  );
}

const plumHeader = {
  backgroundColor: colors.plum,
  // Cover the page's top content padding so no light strip shows under the status bar.
  marginTop: -space.md,
  borderBottomStartRadius: radius.headerCurve,
  borderBottomEndRadius: radius.headerCurve,
  paddingHorizontal: space.xl,
  paddingTop: space.sm + space.md,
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

const v4StatCard = {
  minHeight: 90,
  borderRadius: radius.card,
  padding: space.md,
  backgroundColor: colors.surface,
  justifyContent: "space-between" as const,
  gap: space.sm,
  ...shadow.card,
};

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
