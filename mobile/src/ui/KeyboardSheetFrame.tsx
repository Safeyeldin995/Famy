import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { SheetKeyboardView } from "@/ui/SheetKeyboardView";
import { Text } from "@/ui/Text";
import { colors, radius, shadow, space } from "@/ui/theme";

/** Bottom sheet body: fixed title row, scrollable middle, optional footer actions above the home indicator. */
export function KeyboardSheetFrame({
  closeLabel,
  title,
  onClose,
  children,
  footer,
  backdropColor = "rgba(0,0,0,0.35)",
  closeOnBackdropPress = true,
}: {
  closeLabel: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  backdropColor?: string;
  /** When false, tapping the dimmed area does not call `onClose` (keeps in-progress form text). */
  closeOnBackdropPress?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const keyboardOpenRef = useRef(false);

  const scrollBodyToEnd = useCallback(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, []);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => {
      keyboardOpenRef.current = true;
      scrollBodyToEnd();
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      keyboardOpenRef.current = false;
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [scrollBodyToEnd]);

  const onMiddleContentSizeChange = () => {
    if (keyboardOpenRef.current) scrollBodyToEnd();
  };

  const backdrop = (
    <View style={{ flex: 1, minHeight: insets.top + space.sm }}>
      {closeOnBackdropPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          style={{ flex: 1 }}
          onPress={onClose}
        />
      ) : null}
    </View>
  );

  return (
    <SheetKeyboardView
      style={{ flex: 1, justifyContent: "flex-end", backgroundColor: backdropColor }}
    >
      {backdrop}
      <View
        accessibilityViewIsModal
        style={{
          flexShrink: 1,
          backgroundColor: colors.surface,
          borderTopStartRadius: radius.sheet,
          borderTopEndRadius: radius.sheet,
          paddingBottom: Math.max(insets.bottom, space.xl),
          ...shadow.sheet,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            paddingHorizontal: space.lg,
            paddingTop: space.lg,
            paddingBottom: space.md,
          }}
        >
          <Text size="lg" weight="heavy" style={{ flex: 1, paddingEnd: space.md }}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={onClose}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          >
            <X size={20} color={colors.foreground} />
          </Pressable>
        </View>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={onMiddleContentSizeChange}
          style={{ flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{
            gap: space.md,
            paddingHorizontal: space.lg,
            paddingBottom: footer ? space.md : 0,
          }}
        >
          {children}
        </ScrollView>
        {footer ? (
          <View style={{ gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm }}>
            {footer}
          </View>
        ) : null}
      </View>
    </SheetKeyboardView>
  );
}
