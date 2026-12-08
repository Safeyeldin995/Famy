import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  homeActiveBookingStatusKey,
  pickSoonestCustomerHomeActiveBooking,
} from "@shared/home/activeHomeBookings";
import { cairoDateLabel, cairoTimeLabel } from "@shared/format/cairoTime";
import { joinUiParts } from "@shared/format/uiJoin";
import { Text } from "@/ui/Text";
import { StatusChip } from "@/ui/StatusChip";
import { colors, radius, serviceColorForCategory, space, surfaces } from "@/ui/theme";
import { Avatar } from "@/ui/ProviderCard";

type HomeBookingRow = {
  id: string;
  status: string;
  start_at: string;
  service?: { name_ar?: string | null; name_en?: string | null; category?: { slug?: string | null } | null };
  provider?: { profile?: { full_name?: string | null } | null };
};

export function HomeActiveBookingCard({
  bookings,
  parties,
}: {
  bookings: HomeBookingRow[];
  parties?: Map<string, { other_name?: string | null }>;
}) {
  const { t, i18n } = useTranslation();
  const focus = pickSoonestCustomerHomeActiveBooking(bookings);
  if (!focus) return null;
  const statusKey = homeActiveBookingStatusKey(focus.status);
  const statusLabel = statusKey ? t(statusKey) : t(`status.${focus.status}`);
  const providerName =
    parties?.get(focus.id)?.other_name ||
    focus.provider?.profile?.full_name ||
  "";
  const serviceName =
    (i18n.language === "ar" ? focus.service?.name_ar : focus.service?.name_en) ||
    focus.service?.name_ar ||
    focus.service?.name_en ||
    "";
  const title =
    serviceName && providerName
      ? `${serviceName} · ${providerName}`
      : serviceName || providerName || statusLabel;
  const locale = i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-EG";
  const start = focus.start_at ? new Date(focus.start_at) : null;
  const when =
    start && !Number.isNaN(+start)
      ? joinUiParts(
          [cairoDateLabel(start, locale), cairoTimeLabel(start, locale)],
          i18n.language,
        )
      : "";
  const slug = focus.service?.category?.slug;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text size="h2" weight="bold">
          {t("customerHome.activeBookingTitle")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("customerHome.viewAllBookings")}
          onPress={() => router.push("/(customer)/(tabs)/bookings")}
        >
          <Text size="caption" weight="bold">
            {t("common.seeAll")}
          </Text>
        </Pressable>
      </View>
      <Pressable
        testID="home-active-booking"
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={() => router.push({ pathname: "/booking/[id]", params: { id: focus.id } })}
        style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
      >
        <Avatar
          name={providerName || serviceName}
          size={48}
          round
          categorySlug={slug}
        />
        <View style={{ flex: 1, gap: space.xs }}>
          <Text size="label" weight="bold" numberOfLines={2}>
            {title}
          </Text>
          {when ? (
            <Text size="caption" tone="muted" numberOfLines={1}>
              {when}
            </Text>
          ) : null}
        </View>
        <StatusChip label={statusLabel} status={focus.status} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: space.xl,
    paddingTop: space.xxl,
    gap: space.md,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  card: {
    ...surfaces.card,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md + 2,
    padding: space.md + 2,
    borderRadius: radius.lg,
  },
});