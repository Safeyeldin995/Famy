/** Vitest stub so jsdom tests can import screens that use react-native. */
import { createElement, type ReactNode } from "react";

export const Platform = { OS: "ios" as const, Version: "17" };
export const I18nManager = { isRTL: false };
export const AccessibilityInfo = { sendAccessibilityEvent: () => undefined };
export const Alert = { alert: () => undefined };

export const View = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
export const ScrollView = ({ children, ...rest }: { children?: ReactNode; id?: string }) =>
  createElement("div", rest, children);
export const Pressable = ({
  children,
  onPress,
  disabled,
  accessibilityState,
  ...rest
}: {
  children?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityState?: { disabled?: boolean; busy?: boolean };
}) =>
  createElement(
    "button",
    {
      disabled,
      "aria-busy": accessibilityState?.busy,
      onClick: onPress,
      ...rest,
    },
    children,
  );