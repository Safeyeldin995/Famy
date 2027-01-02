import {
  providerEarningLabelKey,
  providerEarningKind,
  type ProviderEarningBooking,
} from "@/lib/support/generalTicket";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { bookingMemberAgeTranslation } from "@shared/familyMemberAge";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { BookingRequestActions } from "./BookingRequestActions";
import { Text } from "@/ui/Text";
import { LetterAvatar, StatusPill, v5Card } from "./v5";
import { moneyTextStyle } from "@/ui/Page";
import { colors, space } from "@/ui/theme";
import { customerBookingListWhen, localized, money } from "@/lib/presentation";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { joinUiParts } from "@shared/format/uiJoin";
import type { BookingParty } from "@/lib/provider/parties";
import { supervisionModeProviderLabel, hasSupervisionNote } from "@shared/booking/supervisionMode";
import { isBabysittingCategorySlug } from "@shared/booking/babysittingRecipient";
import { BabysittingDetailsCard } from "@/ui/provider/BabysittingDetailsCard";
import { providerHomeActiveBookingStatusKey } from "@shared/home/activeHomeBookings";
import { requestCountdown } from "@shared/provider/providerWorkHelpers";
import { useBookingExpirySettings } from "@/lib/bookingQueries";
import { providerUpcomingBookingSubtitle } from "@shared/provider/providerUpcomingPayment";

export type ProviderCardBooking = {
  id: string;
  created_at?: string | null;
  status_changed_at?: string | null;
  start_at: string;
  end_at?: string;
  session_started_at?: string | null;
  arrival_confirmed_at?: string | null;
  status?: string;
  service_mode?: string | null;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
  /** Server-stored provider net for this booking (never computed in the app). */
  price_provider_net?: number | null;
  supervision_mode?: string | null;
  babysitting_details?: unknown;
  child_count?: number | null;
  children?: Parameters<typeof BabysittingDetailsCard>[0]["children"];
  customer?: {
    full_name?: string | null;
    avatar_url?: string | null;
    avatar_style?: string | null;
  } | null;
  service?: {
    name_ar?: string | null;
    name_en?: string | null;
    category?: { slug?: string | null } | null;
  } | null;
  party?: BookingParty;
  provider_payment?: {
    status?: string | null;
    payment_method_type?: string | null;
    reviewed_at?: string | null;
    receipt_rejected_at?: string | null;
  } | null;
  provider_payments_loaded?: boolean;
};

/** «باقي 11 ساعة للرد»: hours only on cards (full precision stays on the detail screen). */
export function requestCountdownCardLabel(
  countdown: ReturnType<typeof requestCountdown>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (countdown.kind === "overdue") return t("pro.bookings.respondOverdue");
  if (countdown.hours === 0) {
    return t("pro.bookings.respondCountdownMinutes", { minutes: countdown.minutes });
  }
  return t("pro.bookings.respondCountdownHours", { hours: countdown.hours });
}

export function providerNetValue(booking: { price_provider_net?: number | null }): number | null {
  const net = booking.price_provider_net;
  return net == null || !Number.isFinite(Number(net)) ? null : Number(net);
}

export function ProviderBookingCard({
  booking,
  request = false,
  emphasize = false,
}: {
  booking: ProviderCardBooking;
  request?: boolean;
  /** Home: the request is the first card of the screen. */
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
  const countdownLabel = countdown ? requestCountdownCardLabel(countdown, t) : null;
  const countdownUrgent = !!countdown && (countdown.kind === "overdue" || countdown.urgent);
  const service = localized(booking.service, language);
  const when = customerBookingListWhen(booking.start_at, language);
  const duration = booking.end_at
    ? formatBookingDurationLabel(booking.start_at, booking.end_at, language, t)
    : "";
  const babysitting = isBabysittingCategorySlug(booking.service?.category?.slug);
  const areaPart = joinUiParts(
    [
      area,
      child ? joinUiParts([child, t(age.key, { count: age.count })], language) : "",
      !babysitting && hasSupervisionNote(booking.supervision_mode)
        ? (supervisionModeProviderLabel(booking.supervision_mode, t) ?? "")
        : "",
    ].filter((part): part is string => Boolean(part)),
    language,
  );
  const payHint = providerUpcomingBookingSubtitle(
    booking,
    booking.provider_payment,
    expiryQ.data,
    language.startsWith("ar") ? "ar" : "en",
    { paymentsLoaded: booking.provider_payments_loaded === true },
  );
  const payPart = payHint ? t(payHint.key, payHint.params) : "";
  const meta = joinUiParts([service, when, duration, areaPart, payPart].filter(Boolean), language);
  const net = providerNetValue(booking);
  const openBooking = () =>
    router.push({ pathname: "/pro-booking/[id]", params: { id: booking.id } });

  if (request) {
    return (
      <View style={v5Card}>
        <Pressable
          accessibilityRole="button"
          testID={`provider-booking-row-${booking.id}`}
          accessibilityLabel={`${name}, ${service}`}
          onPress={openBooking}
          style={{ gap: space.md, minHeight: 48 }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: space.md,
            }}
          >
            <StatusPill label={t("pro.bookings.awaitingYou")} status="pending" />
            {countdownLabel ? (
              <Text
                size="sm"
                weight="bold"
                tone={countdownUrgent ? "danger" : "default"}
                accessibilityLiveRegion="polite"
                style={{ flexShrink: 1 }}
              >
                {countdownLabel}
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <LetterAvatar
              name={name}
              raw={booking.customer?.avatar_url}
              avatarStyle={booking.customer?.avatar_style}
              size={48}
            />
            <View style={{ flex: 1, gap: space.xs }}>
              <Text weight="heavy" size="lg" style={{ color: colors.ink }} numberOfLines={1}>
                {name}
              </Text>
              <Text size="sm" tone="muted" numberOfLines={emphasize ? 3 : 2}>
                {meta}
              </Text>
            </View>
          </View>
          {net != null ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: space.md,
              }}
            >
              <Text size="sm" tone="muted">
                {t(
                  providerEarningLabelKey(
                    status,
                    providerEarningKind(booking as ProviderEarningBooking),
                  ),
                )}
              </Text>
              <Text
                weight="heavy"
                size="lg"
                style={[{ color: colors.ink }, moneyTextStyle(language)]}
              >
                {money(net, language)}
              </Text>
            </View>
          ) : null}
          {babysitting ? (
            <BabysittingDetailsCard
              details={booking.babysitting_details}
              childCount={booking.child_count}
              children={booking.children}
              status="pending"
              supervisionMode={booking.supervision_mode}
            />
          ) : null}
        </Pressable>
        <BookingRequestActions id={booking.id} />
      </View>
    );
  }

  // Plain row: time, customer and service, one status pill. A 1px line separates rows.
  const chipLabel = statusKey ? t(statusKey) : t(`status.${status}`);
  return (
    <Pressable
      accessibilityRole="button"
      testID={`provider-booking-row-${booking.id}`}
      accessibilityLabel={`${name}, ${service}`}
      onPress={openBooking}
      style={{
        minHeight: 64,
        paddingVertical: space.md,
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <LetterAvatar
        name={name}
        raw={booking.customer?.avatar_url}
        avatarStyle={booking.customer?.avatar_style}
        size={44}
      />
      <View style={{ flex: 1, gap: space.xs }}>
        <Text weight="heavy" size="md" style={{ color: colors.ink }} numberOfLines={1}>
          {name}
        </Text>
        <Text size="sm" tone="muted" numberOfLines={2}>
          {joinUiParts([when, service, areaPart].filter(Boolean), language)}
        </Text>
      </View>
      <StatusPill label={chipLabel} status={status} />
    </Pressable>
  );
}
