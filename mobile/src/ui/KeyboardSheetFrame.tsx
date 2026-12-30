import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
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
}: {
  closeLabel: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  backdropColor?: string;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const maxHeight = Math.max(240, windowHeight - insets.top - space.sm);

  return (
    <SheetKeyboardView style={{ flex: 1, justifyContent: "flex-end" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        style={{ flex: 1, backgroundColor: backdropColor }}
        onPress={onClose}
      />
      <View
        style={{
          maxHeight,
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
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0 }}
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
