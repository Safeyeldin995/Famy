import type { ComponentProps } from "react";
import { Tabs } from "expo-router/tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { Calendar, Home, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { unreadConversationCount, useConversations } from "@/lib/chatQueries";
import { Text } from "./Text";
import { colors, radius, shadow, space } from "./theme";
import { hapticLightImpact } from "./haptics";

const tabs = { home: Home, bookings: Calendar, profile: User };
/** The bookings tab reads «حجوزاتي», matching the page title. */
const navLabelKey = (name: keyof typeof tabs) =>
  name === "bookings" ? "nav.myBookings" : `nav.${name}`;
type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];
export function CustomerBottomNav({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const conversations = useConversations();
  const messageUnread = unreadConversationCount(conversations.data);
  return (
    <View
      style={[
        styles.bar,
        {
          paddingBottom: Math.max(insets.bottom, space.sm),
          flexDirection: i18n.language === "ar" ? "row-reverse" : "row",
        },
      ]}
    >
      {state.routes
        .filter((route) => route.name in tabs)
        .map((route) => {
          const name = route.name as keyof typeof tabs;
          const Icon = tabs[name];
          const active = state.routes[state.index].key === route.key;
          const showUnread = name === "bookings" && messageUnread > 0;
          return (
            <Pressable
              key={route.key}
              testID={`tab-${name}`}
              accessibilityRole="tab"
              accessibilityLabel={t(navLabelKey(name))}
              accessibilityState={{ selected: active }}
              style={styles.tab}
              onPress={() => {
                const event = emitter.emit({
                  type: "tabPress",
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!active && !event.defaultPrevented) {
                  hapticLightImpact();
                  navigateToTab(route.key);
                }
              }}
              onLongPress={() => emitter.emit({ type: "tabLongPress", target: route.key })}
            >
              <View style={[styles.iconSlot, active ? styles.activePill : null]}>
                <Icon
                  size={24}
                  strokeWidth={active ? 2.4 : 1.75}
                  color={active ? colors.brand : colors.mutedLight}
                  fill="transparent"
                />
                {showUnread ? <View testID="bookings-tab-unread" style={styles.unreadDot} /> : null}
              </View>
              <Text
                size="nav"
                weight="bold"
                style={{ color: active ? colors.brandText : colors.mutedLight }}
              >
                {t(navLabelKey(name))}
              </Text>
            </Pressable>
          );
        })}
    </View>
  );
}
const styles = StyleSheet.create({
  bar: {
    direction: "ltr",
    minHeight: 64,
    backgroundColor: colors.surface,
    ...shadow.sticky,
  },
  tab: {
    flex: 1,
    minHeight: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    paddingTop: space.sm,
  },
  iconSlot: { height: 28, width: 32, alignItems: "center", justifyContent: "center" },
  activePill: {
    backgroundColor: colors.brandTint,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    minWidth: 56,
  },
  unreadDot: {
    position: "absolute",
    top: 0,
    end: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.brand,
  },
});
