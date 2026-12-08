import type { ComponentProps } from "react";
import { Tabs } from "expo-router/tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { Calendar, Home, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { unreadConversationCount, useConversations } from "@/lib/chatQueries";
import { Text } from "./Text";
import { colors, metrics, radius, shadow, space } from "./theme";
import { hapticLightImpact } from "./haptics";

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
              <View style={styles.iconSlot}>
                <View style={active ? styles.activePill : undefined}>
                  <Icon
                    size={24}
                    strokeWidth={active ? 2.4 : 1.75}
                    color={active ? colors.brand : colors.subtle}
                    fill="transparent"
                  />
                </View>
                {showUnread ? (
                  <View testID="bookings-tab-unread" style={styles.unreadDot} />
                ) : null}
              </View>
              <Text
                size="nav"
                weight={active ? "bold" : "regular"}
                tone={active ? "brand" : "subtle"}
              >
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
    direction: "ltr",
    minHeight: metrics.bottomNavHeight,
    borderTopWidth: 0,
    backgroundColor: colors.surface,
    ...shadow.sticky,
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.06,
  },
  tab: {
    flex: 1,
    minHeight: metrics.bottomNavHeight - 10,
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
    paddingVertical: 2,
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