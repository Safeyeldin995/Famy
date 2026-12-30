/** Vitest stub so jsdom tests can import screens that use react-native. */
import { createElement, type ReactNode } from "react";

export const Platform = { OS: "ios" as const, Version: "17" };
export const I18nManager = { isRTL: false };
export const AccessibilityInfo = { sendAccessibilityEvent: () => undefined };
export const Alert = { alert: () => undefined };

export const View = ({
  children,
  accessibilityRole,
  testID,
}: {
  children?: ReactNode;
  accessibilityRole?: string;
  testID?: string;
}) => createElement("div", { role: accessibilityRole, "data-testid": testID }, children);
export const ScrollView = ({ children, ...rest }: { children?: ReactNode; id?: string }) =>
  createElement("div", rest, children);
export const Pressable = ({
  children,
  onPress,
  disabled,
  accessibilityState,
  accessibilityRole,
  accessibilityLabel,
}: {
  children?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityState?: { disabled?: boolean; busy?: boolean };
  accessibilityRole?: string;
  accessibilityLabel?: string;
}) =>
  createElement(
    "button",
    {
      type: "button",
      disabled,
      role: accessibilityRole,
      "aria-label": accessibilityLabel,
      "aria-busy": accessibilityState?.busy,
      onClick: disabled ? undefined : onPress,
    },
    children,
  );

export const StyleSheet = { create: <T extends Record<string, unknown>>(styles: T) => styles };