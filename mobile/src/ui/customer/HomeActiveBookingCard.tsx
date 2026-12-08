import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import {
  homeActiveBookingStatusKey,
  pickSoonestCustomerHomeActiveBooking,
} from "@shared/home/activeHomeBookings";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

type HomeBookingRow = {
  id: string;
  status: string;
  start_at: string;
};

export function HomeActiveBookingCard({
  bookings,
}: {
  bookings: HomeBookingRow[];
  parties?: Map<string, { other_name?: string | null }>;
}) {
  const { t, i18n } = useTranslation();
  const focus = pickSoonestCustomerHomeActiveBooking(bookings);
  if (!focus) return null;
  const statusKey = homeActiveBookingStatusKey(focus.status);
  const Chevron = i18n.language === "ar" ? ChevronLeft : ChevronRight;
  const testID = "home-active-booking";

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={statusKey ? t(statusKey) : t(`status.${focus.status}`)}
      onPress={() => router.push({ pathname: "/booking/[id]", params: { id: focus.id } })}
      style={({ pressed }) => [
        styles.strip,
        pressed && { opacity: 0.9 },
      ]}
    >
      <View style={{ flex: 1, gap: space.xs }}>
        <Text size="caption" weight="bold" tone="inverse" style={{ opacity: 0.8 }}>
          {t("customerHome.activeBookingTitle")}
        </Text>
        <Text size="body" weight="bold" tone="inverse" numberOfLines={2}>
          {statusKey ? t(statusKey) : t(`status.${focus.status}`)}
        </Text>
      </View>
      <Chevron size={22} color={colors.brandForeground} />
    </Pressable>
  );
}

const styles = {
  strip: {
    marginHorizontal: space.xl,
    marginTop: space.lg,
    minHeight: 72,
    borderRadius: radius.lg,
    backgroundColor: colors.plum,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: space.md,
  },
};