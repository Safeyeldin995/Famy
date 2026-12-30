/** Vitest stub so jsdom tests can import screens that use react-native. */
import { createElement, type ReactNode, useState } from "react";

export const View = ({ children, ...rest }: { children?: ReactNode }) =>
  createElement("div", rest, children);

export const TextInput = ({
  value = "",
  onChangeText,
  onKeyPress,
  testID,
  ...rest
}: {
  value?: string;
  onChangeText?: (text: string) => void;
  onKeyPress?: (event: { nativeEvent: { key: string } }) => void;
  testID?: string;
  onFocus?: () => void;
  onBlur?: () => void;
}) => {
  const [inner, setInner] = useState(value);
  if (inner !== value) setInner(value);
  return createElement("input", {
    ...rest,
    "data-testid": testID,
    value,
    onChange: (event: { target: { value: string } }) => {
      const next = event.target.value;
      setInner(next);
      onChangeText?.(next);
    },
    onKeyDown: (event: { key: string }) => {
      onKeyPress?.({ nativeEvent: { key: event.key } });
    },
  });
};

export const StyleSheet = {
  create: <T extends Record<string, unknown>>(styles: T) => styles,
};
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