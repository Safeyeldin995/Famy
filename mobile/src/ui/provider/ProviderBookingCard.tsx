import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { CalendarDays, Clock, MapPin } from "lucide-react-native";
import { bookingMemberAgeTranslation } from "@shared/familyMemberAge";
import { router } from "expo-router";
import { Avatar } from "../ProviderCard";
import { useTranslation } from "react-i18next";
import { BookingRequestActions } from "./BookingRequestActions";
import { Text } from "@/ui/Text";
import { StatusChip } from "@/ui/StatusChip";
import { moneyTextStyle } from "@/ui/Page";
import { colors, lineHeights, radius, shadow, space } from "@/ui/theme";
import { customerBookingListWhen, localized, money } from "@/lib/presentation";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { joinUiParts } from "@shared/format/uiJoin";
import type { BookingParty } from "@/lib/provider/parties";
import { supervisionModeProviderLabel } from "@shared/booking/supervisionMode";
import {
  providerHomeActiveBookingNeedsAction,
  providerHomeActiveBookingNextStepKey,
  providerHomeActiveBookingStatusKey,
} from "@shared/home/activeHomeBookings";
import { providerBookingValue } from "@shared/earnings/aggregateProviderEarnings";
import { requestCountdown, requestCountdownLabel } from "@shared/provider/providerWorkHelpers";
import { useBookingExpirySettings } from "@/lib/bookingQueries";

export type ProviderCardBooking = {
  id: string;
  created_at?: string | null;
  start_at: string;
  end_at?: string;
  session_started_at?: string | null;
  arrival_confirmed_at?: string | null;
  status?: string;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
  supervision_mode?: string | null;
  customer?: {
    full_name?: string | null;
    avatar_url?: string | null;
    avatar_style?: string | null;
  } | null;
  service?: { name_ar?: string | null; name_en?: string | null } | null;
  party?: BookingParty;
};

function cairoParts(value: string, language: string) {
  const date = new Date(value);
  const locale = language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-GB";
  const timeZone = "Africa/Cairo";
  return {
    day: new Intl.DateTimeFormat(locale, { timeZone, day: "numeric" }).format(date),
    month: new Intl.DateTimeFormat(locale, { timeZone, month: "short" }).format(date),
    weekdayTime: joinUiParts(
      [
        new Intl.DateTimeFormat(locale, { timeZone, weekday: "long" }).format(date),
        new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" }).format(
          date,
        ),
      ],
      language,
    ),
  };
}

function InfoRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
      {icon}
      <Text size="sm" style={{ flex: 1, color: colors.ink }}>
        {children}
      </Text>
    </View>
  );
}

export function ProviderBookingCard({
  booking,
  request = false,
  emphasize = false,
}: {
  booking: ProviderCardBooking;
  request?: boolean;
  emphasize?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const name = booking.customer?.full_name || t("pro.common.customer");
  const area = language.startsWith("ar")
    ? booking.party?.zone_name_ar || booking.party?.area
    : booking.party?.zone_name_en || booking.party?.area;
  const child = booking.party?.member_first_name;
  const age = bookingMemberAgeTranslation(booking.party);
  const status = String(booking.status ?? "");
  const statusKey = providerHomeActiveBookingStatusKey(status);
  const nextStepKey = providerHomeActiveBookingNextStepKey(status);
  const showEmphasis = emphasize && (statusKey || nextStepKey);
  const isOpenRequest = request && status === "pending" && !!booking.created_at;
  const expiryQ = useBookingExpirySettings();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!isOpenRequest) return;
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [isOpenRequest]);
  const countdown = isOpenRequest
    ? requestCountdown(String(booking.created_at), booking.start_at, expiryQ.data, new Date(nowMs))
    : null;
  const countdownLabel = countdown ? requestCountdownLabel(countdown, t) : null;
  const countdownUrgent = !!countdown && (countdown.kind === "overdue" || countdown.urgent);
  const homeRequest = request && emphasize;
  const service = localized(booking.service, language);
  const when = customerBookingListWhen(booking.start_at, language);
  const duration = booking.end_at
    ? formatBookingDurationLabel(booking.start_at, booking.end_at, language, t)
    : "";
  const whenWithDuration = joinUiParts([when, duration].filter(Boolean), language);
  const areaLine = joinUiParts(
    [
      area,
      child ? joinUiParts([child, t(age.key, { count: age.count })], language) : "",
      supervisionModeProviderLabel(booking.supervision_mode, t) ?? "",
    ].filter((part): part is string => Boolean(part)),
    language,
  );
  const priceText = money(providerBookingValue(booking), language);
  const price = (
    <View style={{ gap: space.xs }}>
      <Text size="caption" tone="muted">
        {t("pro.earnings.bookingValue")}
      </Text>
      <Text weight="heavy" size="lg" style={[{ color: colors.ink }, moneyTextStyle(language)]}>
        {priceText}
      </Text>
    </View>
  );
  const openBooking = () =>
    router.push({ pathname: "/pro-booking/[id]", params: { id: booking.id } });

  const shell = {
    borderRadius: radius.tile,
    backgroundColor: colors.surface,
    ...shadow.card,
  } as const;

  // New request: tinted outline on home, calm card with an inset details box on the requests tab.
  if (request) {
    return (
      <View
        style={[
          shell,
          { padding: space.lg, gap: space.md },
          homeRequest ? { borderWidth: 2, borderColor: colors.brand } : null,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          testID={`provider-booking-row-${booking.id}`}
          accessibilityLabel={`${name}, ${service}`}
          onPress={openBooking}
          style={{ gap: space.md }}
        >
          {homeRequest ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: space.md,
              }}
            >
              <View style={chipSolid}>
                <Text size="caption" weight="bold" tone="inverse">
                  {t("pro.dashboard.newRequestChip")}
                </Text>
              </View>
              {countdownLabel ? (
                <Text
                  size="caption"
                  weight="bold"
                  tone={countdown?.kind === "overdue" ? "danger" : "brand"}
                  accessibilityLiveRegion="polite"
                  style={{ flexShrink: 1 }}
                >
                  {countdownLabel}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <Avatar
              raw={booking.customer?.avatar_url}
              avatarStyle={booking.customer?.avatar_style}
              size={homeRequest ? 48 : 52}
              name={name}
            />
            <View style={{ flex: 1, gap: space.xs }}>
              <Text weight="heavy" size="lg" style={{ color: colors.ink }} numberOfLines={1}>
                {name}
              </Text>
              <Text size="sm" tone="muted" numberOfLines={homeRequest ? 2 : 1}>
                {homeRequest ? joinUiParts([service, whenWithDuration], language) : service}
              </Text>
              {homeRequest && areaLine ? (
                <Text size="sm" tone="muted" numberOfLines={2}>
                  {areaLine}
                </Text>
              ) : null}
            </View>
            {homeRequest ? null : (
              <StatusChip label={t("pro.bookings.awaitingYou")} status="pending" />
            )}
          </View>
          {homeRequest ? null : (
            <View
              style={{
                backgroundColor: colors.surface2,
                borderRadius: radius.iconTile,
                padding: space.md,
                gap: space.sm,
              }}
            >
              <InfoRow icon={<CalendarDays size={18} color={colors.ink} accessible={false} />}>
                {whenWithDuration}
              </InfoRow>
              {areaLine ? (
                <InfoRow icon={<MapPin size={18} color={colors.ink} accessible={false} />}>
                  {areaLine}
                </InfoRow>
              ) : null}
              {countdownLabel ? (
                <InfoRow icon={<Clock size={18} color={colors.ink} accessible={false} />}>
                  <Text
                    size="sm"
                    weight={countdownUrgent ? "bold" : "regular"}
                    tone={countdownUrgent ? "danger" : "default"}
                    accessibilityLiveRegion="polite"
                  >
                    {countdownLabel}
                  </Text>
                </InfoRow>
              ) : null}
            </View>
          )}
        </Pressable>
        <BookingRequestActions id={booking.id} leading={price} />
      </View>
    );
  }

  // Visit row: date badge, who and when, status chip.
  const parts = cairoParts(booking.start_at, language);
  const chipLabel = statusKey ? t(statusKey) : t(`status.${status}`);
  return (
    <View style={shell}>
      <Pressable
        accessibilityRole="button"
        testID={`provider-booking-row-${booking.id}`}
        accessibilityLabel={`${name}, ${service}`}
        onPress={openBooking}
        style={{ padding: space.md, gap: space.sm }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: radius.iconTile,
              backgroundColor: colors.brandTint,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text weight="heavy" size="lg" tone="brand" style={{ lineHeight: lineHeights.lg }}>
              {parts.day}
            </Text>
            <Text
              size="caption"
              tone="brand"
              style={{ lineHeight: lineHeights.nav }}
              numberOfLines={1}
            >
              {parts.month}
            </Text>
          </View>
          <View style={{ flex: 1, gap: space.xs }}>
            <Text weight="heavy" size="lg" style={{ color: colors.ink }} numberOfLines={1}>
              {name}
            </Text>
            <Text size="sm" tone="muted" numberOfLines={1}>
              {service}
            </Text>
            <Text size="sm" tone="muted" numberOfLines={2}>
              {joinUiParts([parts.weekdayTime, areaLine].filter(Boolean), language)}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end", gap: space.xs }}>
            <StatusChip label={chipLabel} status={status} />
            <Text
              size="sm"
              weight="bold"
              style={[{ color: colors.ink }, moneyTextStyle(language)]}
              accessibilityLabel={`${t("pro.earnings.bookingValue")}: ${priceText}`}
            >
              {priceText}
            </Text>
          </View>
        </View>
        {showEmphasis ? (
          <View style={{ gap: space.xs, marginTop: space.xs }}>
            {nextStepKey ? (
              <Text
                size="sm"
                weight="bold"
                tone="brand"
                style={
                  providerHomeActiveBookingNeedsAction(status)
                    ? {
                        backgroundColor: colors.brandTint,
                        borderRadius: radius.pill,
                        paddingHorizontal: space.md,
                        paddingVertical: space.sm,
                        alignSelf: "flex-start",
                      }
                    : undefined
                }
              >
                {t(nextStepKey)}
              </Text>
            ) : null}
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const chipSolid = {
  alignSelf: "flex-start" as const,
  minHeight: 28,
  paddingHorizontal: space.md,
  paddingVertical: space.xs,
  borderRadius: radius.pill,
  justifyContent: "center" as const,
  backgroundColor: colors.brand,
};
