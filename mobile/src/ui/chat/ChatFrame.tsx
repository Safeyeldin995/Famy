import { useRef, type ReactNode, type RefObject } from "react";
import {
  Platform,
  StyleSheet,
  type FlatList,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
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

/** Within this of the end, in points, the person is following the chat, not reading older messages. */
const NEAR_END = 80;

/**
 * On iPhone, keeps the last message in view when the list gets shorter (keyboard, a taller message
 * box, a warning). Someone reading older messages is not moved. Spread on the list.
 */
export function useKeepLastMessage(list: RefObject<FlatList | null>) {
  const height = useRef(0);
  const offset = useRef(0);
  const following = useRef(true);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const left = contentSize.height - layoutMeasurement.height - contentOffset.y;
    // Only moving up leaves the end: a shorter list or a new message also adds to what is left.
    if (left <= NEAR_END) following.current = true;
    else if (contentOffset.y < offset.current) following.current = false;
    offset.current = contentOffset.y;
  };

  const onContentSizeChange = () => {
    if (following.current) list.current?.scrollToEnd({ animated: true });
  };

  const followNextMessage = () => {
    following.current = true;
    list.current?.scrollToEnd({ animated: true });
  };

  const iosOnly =
    Platform.OS === "ios"
      ? {
          onLayout: (event: LayoutChangeEvent) => {
            const next = event.nativeEvent.layout.height;
            if (next < height.current && following.current)
              list.current?.scrollToEnd({ animated: false });
            height.current = next;
          },
        }
      : {};

  return { onScroll, onContentSizeChange, followNextMessage, ...iosOnly };
}

/** The room for the home indicator under the last message: on iPhone it is under the message box. */
export function chatListInset(bottom: number) {
  return Platform.OS === "ios" ? 0 : bottom;
}

const styles = StyleSheet.create({ flex: { flex: 1, backgroundColor: colors.background } });
