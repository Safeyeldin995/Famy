import type { ComponentProps } from "react";
import { Tabs } from "expo-router/tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { ClipboardList, LayoutDashboard, User, Wallet } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";
import { colors, space } from "./theme";
import { hapticLightImpact } from "./haptics";

const tabs = {
  dashboard: LayoutDashboard,
  jobs: ClipboardList,
  earnings: Wallet,
  "pro-profile": User,
};
type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];
export function ProviderBottomNav({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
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
          const tabKey =
            name === "dashboard"
              ? "dashboard"
              : name === "jobs"
                ? "jobs"
                : name === "earnings"
                  ? "earnings"
                  : "profile";
          return (
            <Pressable
              key={route.key}
              testID={`pro-tab-${tabKey}`}
              accessibilityRole="tab"
              accessibilityLabel={t(`pro.nav.${tabKey === "profile" ? "profile" : tabKey}`)}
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
                <Icon
                  size={22}
                  strokeWidth={active ? 2.4 : 1.75}
                  color={active ? colors.ink : colors.muted}
                  fill={active ? colors.ink : "transparent"}
                />
                {active ? <View style={styles.activeDot} /> : null}
              </View>
              <Text size="nav" weight="bold" tone={active ? "default" : "muted"}>
                {t(`pro.nav.${tabKey === "profile" ? "profile" : tabKey}`)}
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
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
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
  activeDot: {
    position: "absolute",
    top: 0,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.brand,
  },
});