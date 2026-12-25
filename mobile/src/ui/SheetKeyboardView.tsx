import type { ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

/**
 * The full-screen view inside a `Modal` that holds a text field: on iPhone the sheet moves above
 * the keyboard. Give it no bottom padding of its own: the keyboard's room replaces it.
 */
export function SheetKeyboardView({
  style,
  children,
}: {
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  if (Platform.OS !== "ios") return <View style={style}>{children}</View>;
  return (
    <KeyboardAvoidingView behavior="padding" style={style}>
      {children}
    </KeyboardAvoidingView>
  );
}
