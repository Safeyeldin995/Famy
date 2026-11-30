import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { CalendarDays, Clock } from "lucide-react-native";
import { Text } from "@/ui/Text";
import { colors, radius, space, shadow } from "@/ui/theme";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMyBookings, useBookingParties } from "@/lib/queries";
import { unreadConversationsByBookingId, useConversations } from "@/lib/chatQueries";
import { activeStatuses, localized } from "@/lib/presentation";
import { customerMoney, customerNumber } from "@/lib/customerFormat";
import { uiListSeparator } from "@shared/format/uiJoin";
import { rowChevronIcon } from "@/ui/rtlNavigation";
import { Page, QueryState, ui } from "@/ui/Page";
import { Segmented } from "@/ui/Segmented";
import { bookingStatusStyle } from "@/ui/customer/bookingStatusStyle";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { CustomerEmpty, customerStyle } from "@/ui/customer/Primitives";
import { Avatar } from "@/ui/ProviderCard";
import { Button } from "@/ui/Button";
import { isProviderNoResponseCancellation } from "@shared/booking/pending-expiry";
import { bookingAmountDue } from "@shared/payments/amountDue";
import {
  customerBookingListActionKey,
  customerBookingListNeedsHighlight,
  sortUpcomingCustomerBookings,
} from "@/lib/customerBookingsList";

export default function Bookings() {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState("upcoming");
  const q = useMyBookings();
  const conversations = useConversations();
  const unreadByBooking = unreadConversationsByBookingId(conversations.data);
  const parties = useBookingParties((q.data ?? []).map((b) => b.id));
  const allBookings = q.data ?? [];
  const upcomingCount = useMemo(
    () => allBookings.filter((b) => activeStatuses.includes(b.status)).length,
    [allBookings],
  );
  const rows = useMemo(() => {
    const filtered = allBookings.filter((b) =>
      tab === "upcoming"
        ? activeStatuses.includes(b.status)
        : tab === "completed"
          ? b.status === "completed"
          : ["cancelled", "no_show"].includes(b.status),
    );
    return tab === "upcoming" ? sortUpcomingCustomerBookings(filtered) : filtered;
  }, [allBookings, tab]);
  const locale = i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-EG";
  const Arrow = rowChevronIcon(i18n.language);
  return (
    <Page
      tab
      title={t("bookings.title")}
      queries={[q, parties, conversations]}
      contentStyle={{ paddingTop: space.lg, gap: space.sm + 2 }}
      header={
        <CustomerPageHeader
          title={t("bookings.title")}
          subtitle={t(
            tab === "upcoming"
              ? "bookings.subtitleUpcoming"
              : tab === "completed"
                ? "bookings.subtitleHistory"
                : "bookings.subtitleCancelled",
          )}
        />
      }
    >
      <View
        testID="bookings-list-screen"
        style={[
          customerStyle.card,
          { borderRadius: radius.xl + space.xs, marginBottom: space.sm + 2, ...shadow.card },
        ]}
      >
        <View style={[ui.priceRow, { paddingVertical: 0 }]}>
          <Text weight="heavy">{t(`bookings.${tab}`)}</Text>
          {!q.isLoading && !q.isError ? (
            <View style={[ui.badge, { backgroundColor: colors.surface2 }]}>
              <Text size="xs" weight="bold" tone="muted">
                {customerNumber(rows.length, i18n.language)}
              </Text>
            </View>
          ) : null}
        </View>
        <Segmented
          brandSelection
          value={tab}
          onChange={setTab}
          options={[
            { value: "upcoming", label: t("bookings.upcoming"), badgeCount: upcomingCount },
            { value: "completed", label: t("bookings.completed") },
            { value: "cancelled", label: t("bookings.cancelled") },
          ]}
        />
      </View>
      <QueryState query={q} skeleton="list">
        <QueryState query={parties} skeleton="inline" />
        {!rows.length ? (
          <CustomerEmpty
            Icon={CalendarDays}
            title={t("customerRound2.emptyBookings")}
            body={t("customerRound2.emptyBookingsBody")}
          >
            <Button label={t("bookings.browse")} onPress={() => router.push("/home")} />
          </CustomerEmpty>
        ) : null}
        {rows.map((b) => {
          const party = parties.data?.get(b.id);
          const start = new Date(b.start_at);
          const expired = isProviderNoResponseCancellation(b);
          const past = tab !== "upcoming";
          const statusStyle = bookingStatusStyle(b.status);
          const hours = Math.max(1, Math.round((+new Date(b.end_at) - +start) / 36e5));
          const hasUnread = unreadByBooking.get(b.id) === true;
          const actionKey = !past ? customerBookingListActionKey(b) : null;
          const needsHighlight = !past && customerBookingListNeedsHighlight(b);
          return (
            <View
              key={b.id}
              style={[
                customerStyle.card,
                {
                  borderRadius: radius.xl + space.xs,
                  padding: 0,
                  overflow: "hidden",
                  backgroundColor: past ? colors.surface2 : colors.surface,
                  borderWidth: needsHighlight ? 2 : 0,
                  borderColor: needsHighlight ? colors.brand : "transparent",
                  ...shadow.card,
                },
              ]}
            >
              <Pressable
                testID={`booking-row-${b.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${parties.data?.get(b.id)?.other_name || b.provider?.profile.full_name || t("provider2.unnamed")}, ${t(`status.${b.status}`)}`}
                onPress={() => router.push({ pathname: "/booking/[id]", params: { id: b.id } })}
                style={({ pressed }) => [{ padding: space.lg, gap: space.md }, pressed && ui.pressed]}
              >
                <View style={[customerStyle.row, { alignItems: "flex-start" }]}>
                  <View>
                    <Avatar
                      name={
                        party?.other_name || b.provider?.profile.full_name || t("provider2.unnamed")
                      }
                      raw={party?.other_avatar_url || b.provider?.profile.avatar_url}
                      size={48}
                      round
                    />
                    {hasUnread ? (
                      <View
                        testID={`booking-row-unread-${b.id}`}
                        style={{
                          position: "absolute",
                          top: 0,
                          end: 0,
                          width: 12,
                          height: 12,
                          borderRadius: 6,
                          borderWidth: 2,
                          borderColor: past ? colors.surface2 : colors.surface,
                          backgroundColor: colors.brand,
                        }}
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, gap: space.sm }}>
                    <View style={[customerStyle.row, { alignItems: "flex-start", gap: space.sm }]}>
                      <View style={{ flex: 1 }}>
                        <Text weight="bold">
                          {party?.other_name ||
                            b.provider?.profile.full_name ||
                            t("provider2.unnamed")}
                        </Text>
                        <Text size="xs" tone="muted">
                          {localized(b.service, i18n.language)}
                        </Text>
                      </View>
                      <View style={{ alignItems: "flex-end", gap: space.xs }}>
                        <View
                          style={{
                            borderRadius: 999,
                            paddingHorizontal: space.md,
                            paddingVertical: space.sm,
                            backgroundColor: statusStyle.backgroundColor,
                          }}
                        >
                          <Text size="xs" weight="heavy" style={{ color: statusStyle.color }}>
                            {t(`status.${b.status}`)}
                          </Text>
                        </View>
                        {actionKey ? (
                          <View
                            style={{
                              borderRadius: 999,
                              paddingHorizontal: space.md,
                              paddingVertical: space.sm,
                              backgroundColor: colors.brandTint,
                            }}
                          >
                            <Text size="xs" weight="heavy" tone="brand">
                              {t(actionKey)}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <View style={[customerStyle.row, { flexWrap: "wrap", gap: space.sm }]}>
                      <View style={[customerStyle.row, { gap: space.xs }]}>
                        <CalendarDays size={12} color={colors.muted} />
                        <Text size="xs" tone="muted">
                          {start.toLocaleDateString(locale, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                        </Text>
                      </View>
                      <View style={[customerStyle.row, { gap: space.xs }]}>
                        <Clock size={12} color={colors.muted} />
                        <Text size="xs" tone="muted">
                          {start.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })}
                          {uiListSeparator(i18n.language)}
                          {t("bookings.hoursShort", { hours: String(hours) })}
                        </Text>
                      </View>
                    </View>
                    {expired ? (
                      <Text size="xs" tone="muted">
                        {t("bookings.expiredReason")}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <View
                  style={[
                    ui.priceRow,
                    { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.md },
                  ]}
                >
                  <Text weight="heavy" tone={past ? "default" : "brand"}>
                    {customerMoney(bookingAmountDue(b), i18n.language)}
                  </Text>
                  <Text size="xs" tone="muted" style={ui.ltr}>
                    #{b.id.slice(0, 8).toUpperCase()}
                  </Text>
                  {!past ? <Arrow size={16} color={colors.muted} /> : null}
                </View>
              </Pressable>
              {past ? (
                <View
                  style={{
                    padding: space.lg,
                    paddingTop: space.md,
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                    gap: space.sm,
                  }}
                >
                  {tab === "completed" && b.status === "completed" && !b.hasReview ? (
                    <Button
                      variant="secondary"
                      label={t("bookings.rate")}
                      onPress={() =>
                        router.push({
                          pathname: "/booking/[id]",
                          params: { id: b.id, review: "1" },
                        })
                      }
                    />
                  ) : null}
                  <Button
                    variant="secondary"
                    label={t(expired ? "bookings.bookAnotherProvider" : "bookings.bookAgain")}
                    onPress={() =>
                      expired
                        ? router.push("/home")
                        : router.push({
                            pathname: "/book/[providerId]",
                            params: {
                              providerId: b.provider_id,
                              rebookFrom: b.id,
                            },
                          })
                    }
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </QueryState>
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { CustomerErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
