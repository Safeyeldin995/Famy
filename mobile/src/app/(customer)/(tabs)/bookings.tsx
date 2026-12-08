import { cairoDateLabel, cairoTimeLabel } from "@shared/format/cairoTime";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { CalendarDays } from "lucide-react-native";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { StatusChip } from "@/ui/StatusChip";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMyBookings, useBookingParties } from "@/lib/queries";
import { unreadConversationsByBookingId, useConversations } from "@/lib/chatQueries";
import { activeStatuses, localized } from "@/lib/presentation";
import { customerMoney } from "@/lib/customerFormat";
import { joinUiParts } from "@shared/format/uiJoin";
import { rowChevronIcon } from "@/ui/rtlNavigation";
import { Page, QueryState, ui } from "@/ui/Page";
import { Segmented } from "@/ui/Segmented";
import { CustomerEmpty, customerStyle } from "@/ui/customer/Primitives";
import { Avatar } from "@/ui/ProviderCard";
import { Button } from "@/ui/Button";
import { isProviderNoResponseCancellation } from "@shared/booking/pending-expiry";
import { bookingAmountDue } from "@shared/payments/amountDue";
import {
  customerBookingListActionKey,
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
      contentStyle={{ paddingTop: space.lg, gap: space.lg }}
    >
      <View testID="bookings-list-screen" style={{ gap: space.md + 2 }}>
        <Text size="h1" weight="bold">
          {t("bookings.title")}
        </Text>
        <Segmented
          value={tab}
          onChange={setTab}
          inkSelection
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
          const providerName =
            party?.other_name || b.provider?.profile.full_name || t("provider2.unnamed");
          const categorySlug = (b.service as { category?: { slug?: string } } | undefined)
            ?.category?.slug;
          const start = new Date(b.start_at);
          const expired = isProviderNoResponseCancellation(b);
          const past = tab !== "upcoming";
          const hours = Math.max(1, Math.round((+new Date(b.end_at) - +start) / 36e5));
          const hasUnread = unreadByBooking.get(b.id) === true;
          const actionKey = !past ? customerBookingListActionKey(b) : null;
          const scheduleLine = joinUiParts(
            [cairoDateLabel(start, locale), cairoTimeLabel(start, locale)],
            i18n.language,
          );
          return (
            <View
              key={b.id}
              style={[customerStyle.card, { overflow: "hidden", gap: space.md }]}
            >
              <Pressable
                testID={`booking-row-${b.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${providerName}, ${t(`status.${b.status}`)}`}
                onPress={() => router.push({ pathname: "/booking/[id]", params: { id: b.id } })}
                style={({ pressed }) => [pressed && ui.pressed, { gap: space.md }]}
              >
                <View style={[customerStyle.row, { alignItems: "flex-start" }]}>
                  <View>
                    <Avatar
                      name={providerName}
                      raw={party?.other_avatar_url || b.provider?.profile.avatar_url}
                      categorySlug={categorySlug}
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
                          borderColor: colors.surface,
                          backgroundColor: colors.brand,
                        }}
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, gap: space.xs }}>
                    <View style={[customerStyle.row, { alignItems: "flex-start", gap: space.sm }]}>
                      <View style={{ flex: 1, gap: space.xs }}>
                        <Text size="md" weight="bold">
                          {joinUiParts([localized(b.service, i18n.language), providerName], i18n.language)}
                        </Text>
                        <Text size="caption" tone="muted">
                          {scheduleLine}
                        </Text>
                        {!past ? (
                          <Text size="caption" tone="muted">
                            {t("bookings.hoursShort", { hours: String(hours) })}
                          </Text>
                        ) : null}
                      </View>
                      <StatusChip label={t(`status.${b.status}`)} status={b.status} />
                    </View>
                    {expired ? (
                      <Text size="caption" tone="muted">
                        {t("bookings.expiredReason")}
                      </Text>
                    ) : null}
                  </View>
                  {!past ? <Arrow size={16} color={colors.muted} /> : null}
                </View>
                {actionKey ? (
                  <View
                    style={[
                      ui.priceRow,
                      {
                        borderTopWidth: 1,
                        borderTopColor: colors.border,
                        paddingTop: space.md,
                      },
                    ]}
                  >
                    <Text weight="bold">{customerMoney(bookingAmountDue(b), i18n.language)}</Text>
                    <Button
                      label={t(actionKey)}
                      onPress={() =>
                        router.push({ pathname: "/booking/[id]", params: { id: b.id } })
                      }
                      style={{ minHeight: 40, paddingHorizontal: space.xl }}
                    />
                  </View>
                ) : (
                  <View
                    style={[
                      ui.priceRow,
                      past
                        ? {
                            borderTopWidth: 1,
                            borderTopColor: colors.border,
                            paddingTop: space.md,
                          }
                        : null,
                    ]}
                  >
                    <Text weight="bold">{customerMoney(bookingAmountDue(b), i18n.language)}</Text>
                    <Text size="caption" tone="muted" style={ui.ltr}>
                      #{b.id.slice(0, 8).toUpperCase()}
                    </Text>
                  </View>
                )}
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
