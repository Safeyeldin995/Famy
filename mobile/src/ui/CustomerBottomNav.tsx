import type { ComponentProps } from "react";
import { Tabs } from "expo-router/tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { Calendar, Home, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { unreadConversationCount, useConversations } from "@/lib/chatQueries";
import { Text } from "./Text";
import { colors, space } from "./theme";
import { hapticLightImpact } from "./haptics";
import { CUSTOMER_NAV_BOTTOM_OFFSET, CUSTOMER_NAV_TAB_MIN_HEIGHT } from "./a11y";

const tabs = { home: Home, bookings: Calendar, profile: User };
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
              accessibilityLabel={t(`nav.${name}`)}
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
              <View style={[styles.icon, active && { backgroundColor: "rgba(241,14,114,.12)" }]}>
                <Icon
                  size={20}
                  strokeWidth={active ? 2.5 : 1.75}
                  color={active ? colors.brand : colors.muted}
                />
                {showUnread ? (
                  <View testID="bookings-tab-unread" style={styles.dot} />
                ) : null}
              </View>
              <Text size="xs" weight="heavy" tone={active ? "brand" : "muted"}>
                {t(`nav.${name}`)}
              </Text>
            </Pressable>
          );
        })}
    </View>
  );
}
const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    direction: "ltr",
    start: 12,
    end: 12,
    bottom: CUSTOMER_NAV_BOTTOM_OFFSET,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(230,224,228,.5)",
    backgroundColor: "rgba(255,255,255,.95)",
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 8,
  },
  tab: {
    flex: 1,
    minHeight: CUSTOMER_NAV_TAB_MIN_HEIGHT,
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingTop: space.md,
    borderRadius: 24,
  },
  icon: { height: 36, width: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  dot: {
    position: "absolute",
    top: 4,
    end: 14,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.brand,
  },
});
