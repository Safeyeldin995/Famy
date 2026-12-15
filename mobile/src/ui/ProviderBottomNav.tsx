import type { ComponentProps } from "react";
import { Tabs } from "expo-router/tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { ClipboardList, LayoutDashboard, User, Wallet } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";
import { colors, radius, shadow, space } from "./theme";
import { hapticLightImpact } from "./haptics";
import { proNavKeys } from "@shared/provider/proHomeModel";
import { useMyProvider } from "@/lib/provider/queries";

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
  const status = (useMyProvider().data as { onboarding_status?: string } | null | undefined)?.onboarding_status;
  const allowed = new Set<string>(proNavKeys(status));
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
        .filter((route) => route.name in tabs && allowed.has(route.name === "pro-profile" ? "profile" : route.name))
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
              <View style={[styles.iconSlot, active ? styles.activePill : null]}>
                <Icon
                  size={24}
                  strokeWidth={active ? 2.4 : 1.75}
                  color={active ? colors.brand : colors.mutedLight}
                />
              </View>
              <Text
                size="nav"
                weight="bold"
                style={{ color: active ? colors.brand : colors.mutedLight }}
              >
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
  iconSlot: {
    height: 28,
    width: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  activePill: {
    backgroundColor: colors.brandTint,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    minWidth: 56,
  },
});
