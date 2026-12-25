import { useRef, type ReactNode, type RefObject } from "react";
import { Platform, StyleSheet, type FlatList, type LayoutChangeEvent } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "@/ui/theme";

/**
 * A whole chat screen, header included. On iPhone the message box sits on the keyboard: the
 * screens draw their own header, so there is nothing to offset. The room for the home indicator
 * is outside the keyboard view, which replaces its own bottom padding even while closed.
 */
export function ChatFrame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.flex} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {children}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** On iPhone, keeps the last message in view when the keyboard makes the list shorter. */
export function useKeepLastMessage(list: RefObject<FlatList | null>) {
  const height = useRef(0);
  if (Platform.OS !== "ios") return undefined;
  return (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height;
    if (next < height.current) list.current?.scrollToEnd({ animated: false });
    height.current = next;
  };
}

/** The room for the home indicator under the last message: on iPhone it is under the message box. */
export function chatListInset(bottom: number) {
  return Platform.OS === "ios" ? 0 : bottom;
}

const styles = StyleSheet.create({ flex: { flex: 1, backgroundColor: colors.background } });
