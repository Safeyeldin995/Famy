import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { cairoDateLabel, cairoTimeLabel } from "@shared/format/cairoTime";
import { uiListSeparator } from "@shared/format/uiJoin";
import {
  homeActiveBookingStatusKey,
  pickSoonestCustomerHomeActiveBooking,
} from "@shared/home/activeHomeBookings";
import { Text } from "@/ui/Text";
import { StatusChip } from "@/ui/StatusChip";
import { Avatar } from "@/ui/ProviderCard";
import { localized } from "@/lib/presentation";
import { colors, radius, shadow, space } from "@/ui/theme";

type HomeBookingRow = {
  id: string;
  status: string;
  start_at: string;
  service?: { name_ar?: string | null; name_en?: string | null } | null;
  provider?: {
    profile: {
      full_name?: string | null;
      avatar_url?: string | null;
      avatar_style?: string | null;
    };
  } | null;
};

type Party = {
  other_name?: string | null;
  other_avatar_url?: string | null;
  other_avatar_style?: string | null;
};

/** «حجزك القادم»: a compact white card under the doors (app v5, tile 4). */
export function HomeActiveBookingCard({
  bookings,
  parties,
}: {
  bookings: HomeBookingRow[];
  parties?: Map<string, Party>;
}) {
  const { t, i18n } = useTranslation();
  const focus = pickSoonestCustomerHomeActiveBooking(bookings);
  if (!focus) return null;
  const statusKey = homeActiveBookingStatusKey(focus.status);
  const longStatus = statusKey ? t(statusKey) : t(`status.${focus.status}`);
  const party = parties?.get(focus.id);
  const name = party?.other_name || focus.provider?.profile.full_name || t("provider2.unnamed");
  const locale = i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-EG";
  const start = new Date(focus.start_at);
  const when = [cairoDateLabel(start, locale), cairoTimeLabel(start, locale)].join(
    uiListSeparator(i18n.language),
  );
  const service = focus.service ? localized(focus.service, i18n.language) : "";

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text size="h2" weight="bold">
          {t("customerHome.nextBookingTitle")}
        </Text>
        <Pressable
          onPress={() => router.push("/bookings")}
          accessibilityRole="button"
          accessibilityLabel={t("customerHome.viewAllBookings")}
          hitSlop={space.md}
        >
          <Text size="label" weight="bold" tone="brand">
            {t("common.seeAll")}
          </Text>
        </Pressable>
      </View>
      <Pressable
        testID="home-active-booking"
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${longStatus}`}
        onPress={() => router.push({ pathname: "/booking/[id]", params: { id: focus.id } })}
        style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
      >
        <Avatar
          name={name}
          raw={party?.other_avatar_url || focus.provider?.profile.avatar_url}
          avatarStyle={party?.other_avatar_style ?? focus.provider?.profile.avatar_style}
          size={52}
          round
        />
        <View style={styles.body}>
          <Text weight="bold" numberOfLines={1}>
            {service ? `${service}${uiListSeparator(i18n.language)}${name}` : name}
          </Text>
          <Text size="caption" tone="muted" numberOfLines={1}>
            {when}
          </Text>
        </View>
        <StatusChip label={t(`status.${focus.status}`)} status={focus.status} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: space.xl, marginTop: space.xl, gap: space.md },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md + 2,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  body: { flex: 1, gap: space.xs },
});
