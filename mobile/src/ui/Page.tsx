import { useState, type ReactNode, type RefObject } from "react";
import {
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextInputProps,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
  type KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";
import {
  KEYBOARD_FOCUS_GAP,
  KEYBOARD_PRIMARY_INLINE_OFFSET,
  KEYBOARD_PRIMARY_STICKY_RESERVE,
} from "./keyboardFormConstants";
import { Stack, router, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Check, Inbox, CircleAlert } from "lucide-react-native";
import { rowChevronIcon } from "./rtlNavigation";
import { Text } from "./Text";
import { Button } from "./Button";
import { bodyTextInputProps } from "./a11y";
import { tabScrollContentPadding } from "./a11y";
import { colors, fontSize, fonts, radius, selectionControl, space, shadow } from "./theme";
import { DetailSkeleton, ListSkeleton } from "./Skeleton";

type Refreshable = { refetch: () => Promise<unknown> };

export type QuerySkeletonVariant = "list" | "detail" | "inline";
export function Page({
  title,
  children,
  queries = [],
  tab = false,
  footer,
  header,
  contentStyle,
  scrollHeader = false,
  topInsetColor,
  headerBleed = false,
  scroll = true,
  scrollViewRef,
  onScrollOffset,
}: {
  title: string;
  children: ReactNode;
  queries?: Refreshable[];
  tab?: boolean;
  footer?: ReactNode;
  header?: ReactNode;
  contentStyle?: import("react-native").StyleProp<import("react-native").ViewStyle>;
  scrollHeader?: boolean;
  /** Paints the status-bar safe area with this colour (a coloured header band reaching the top edge). */
  topInsetColor?: string;
  /** The header band paints under the status bar and handles the top inset itself. */
  headerBleed?: boolean;
  /** When false, children manage their own scroll (e.g. FlatList). Omit queries or refresh in the list. */
  scroll?: boolean;
  scrollViewRef?: RefObject<KeyboardAwareScrollViewRef | null>;
  onScrollOffset?: (y: number) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const { i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const safeBottom = Math.max(insets.bottom, space.md);
  const tabScrollPad = tab ? tabScrollContentPadding(fontScale, insets.bottom) : undefined;
  return (
    <SafeAreaView
      style={[ui.page, { direction: i18n.language === "ar" ? "rtl" : "ltr" }]}
      edges={
        header
          ? headerBleed
            ? footer
              ? []
              : ["bottom"]
            : ["top", "bottom"]
          : tab
            ? ["top"]
            : footer
              ? ["top"]
              : ["bottom"]
      }
    >
      {!tab && <Stack.Screen options={{ title, ...(header ? { headerShown: false } : {}) }} />}
      {!scrollHeader && header}
      {scroll ? (
        <KeyboardAwareScrollView
          ref={scrollViewRef}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) =>
            onScrollOffset?.(e.nativeEvent.contentOffset.y)
          }
          contentContainerStyle={[
            ui.content,
            tabScrollPad != null
              ? { paddingBottom: tabScrollPad }
              : { paddingBottom: space.xxxl + safeBottom },
            contentStyle,
          ]}
          bottomOffset={
            footer
              ? KEYBOARD_FOCUS_GAP + KEYBOARD_PRIMARY_STICKY_RESERVE
              : KEYBOARD_PRIMARY_INLINE_OFFSET
          }
          refreshControl={
            queries.length ? (
              <RefreshControl
                refreshing={refreshing}
                tintColor={colors.brand}
                colors={[colors.brand]}
                onRefresh={async () => {
                  setRefreshing(true);
                  try {
                    await Promise.all(queries.map((q) => q.refetch()));
                  } finally {
                    setRefreshing(false);
                  }
                }}
              />
            ) : undefined
          }
        >
          {scrollHeader && header ? (
            <View style={{ marginHorizontal: -20, marginBottom: -16 }}>{header}</View>
          ) : null}
          {tab && !header && (
            <Text size="display" weight="bold" accessibilityRole="header">
              {title}
            </Text>
          )}
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <View style={[{ flex: 1 }, ui.content, contentStyle]}>{children}</View>
      )}
      {footer ? (
        <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
          <View style={[ui.footer, { paddingBottom: safeBottom }]}>{footer}</View>
        </KeyboardStickyView>
      ) : null}
      {topInsetColor ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            start: 0,
            end: 0,
            // 2px taller than the inset so no sub-pixel seam shows above the band.
            height: insets.top + 2,
            backgroundColor: topInsetColor,
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
export function QueryState({
  query,
  empty,
  emptyKey = "mobile.empty",
  skeleton = "list",
  children,
}: {
  query: { isPending?: boolean; isLoading?: boolean; isError: boolean; refetch: () => unknown };
  empty?: boolean;
  emptyKey?: string;
  skeleton?: QuerySkeletonVariant;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  if (query.isError)
    return (
      <View style={[ui.card, ui.state]} accessibilityLiveRegion="polite">
        <CircleAlert size={28} color={colors.destructive} accessible={false} />
        <Text tone="danger">{t("common.somethingWentWrong")}</Text>
        <Button
          label={t("common.retry")}
          variant="secondary"
          onPress={() => {
            query.refetch();
          }}
        />
      </View>
    );
  if (query.isLoading ?? query.isPending) {
    if (skeleton === "inline") return <ListSkeleton count={2} />;
    if (skeleton === "detail") return <DetailSkeleton />;
    return <ListSkeleton />;
  }
  if (empty)
    return (
      <View style={[ui.card, ui.state]}>
        <View style={ui.stateIcon}>
          <Inbox size={28} color={colors.brand} accessible={false} />
        </View>
        <Text tone="muted" style={{ textAlign: "center" }}>
          {t(emptyKey)}
        </Text>
      </View>
    );
  return <>{children}</>;
}
export function ActionError({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return error ? (
    <Text tone="danger" accessibilityLiveRegion="polite">
      {t("common.somethingWentWrong")}
    </Text>
  ) : null;
}
export function Row({
  label,
  detail,
  href,
  onPress,
}: {
  label: string;
  detail?: string;
  href?: Href;
  onPress?: () => void;
}) {
  const { i18n } = useTranslation();
  const Arrow = rowChevronIcon(i18n.language);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress ?? (() => href && router.push(href))}
      style={({ pressed }) => [ui.row, pressed && ui.pressed]}
    >
      <View style={{ flex: 1, gap: space.xs }}>
        <Text weight="bold">{label}</Text>
        {detail ? (
          <Text tone="muted" size="sm">
            {detail}
          </Text>
        ) : null}
      </View>
      <Arrow size={20} color={colors.brand} />
    </Pressable>
  );
}
export function Field({
  label,
  ltr = false,
  style,
  ...props
}: TextInputProps & { label: string; ltr?: boolean }) {
  const { i18n } = useTranslation();
  return (
    <View style={{ gap: space.sm }}>
      <Text weight="bold">{label}</Text>
      <TextInput
        {...props}
        {...bodyTextInputProps()}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[
          ui.input,
          { fontFamily: (i18n.language === "ar" ? fonts.ar : fonts.en).regular },
          ltr && { writingDirection: "ltr" },
          style,
        ]}
      />
    </View>
  );
}
export function Choices({
  label,
  value,
  onChange,
  options,
  layout = "chips",
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  options: { value: string; label: string; adornment?: ReactNode }[];
  layout?: "chips" | "cards" | "grid";
}) {
  return (
    <View style={{ gap: space.sm }}>
      <Text weight="bold">{label}</Text>
      <View style={layout === "cards" ? { gap: space.sm } : ui.wrap}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: value === o.value }}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => [
              ui.choice,
              layout !== "chips" && ui.optionCard,
              layout === "grid" && { flexBasis: "47%", flexGrow: 1 },
              value !== o.value && layout !== "cards" && selectionControl.unselected,
              value === o.value && selectionControl.selected,
              pressed && ui.pressed,
            ]}
          >
            {layout === "cards" && (
              <View
                accessible={false}
                style={[ui.radio, value === o.value && selectionControl.selected]}
              >
                {value === o.value && <Check size={14} color={colors.brand} />}
              </View>
            )}
            <Text
              style={{ flexShrink: 1 }}
              tone={value === o.value ? "brand" : "default"}
              weight="bold"
            >
              {o.label}
            </Text>
            {layout === "cards" && o.adornment ? (
              <View style={{ marginStart: "auto" }}>{o.adornment}</View>
            ) : null}
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export function Confirm({
  title,
  body,
  onConfirm,
  onCancel,
  busy,
}: {
  title: string;
  body: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={ui.card} accessibilityLiveRegion="polite">
      <Text weight="heavy">{title}</Text>
      <Text>{body}</Text>
      <Button label={t("common.delete")} loading={busy} onPress={onConfirm} />
      <Button label={t("common.cancel")} variant="ghost" disabled={busy} onPress={onCancel} />
    </View>
  );
}
export const ui = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.lg, paddingBottom: space.xxxl, gap: space.md, flexGrow: 1 },
  footer: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: space.sm,
    backgroundColor: colors.surface,
    ...shadow.sticky,
  },
  state: { alignItems: "center", justifyContent: "center", minHeight: 160, padding: space.xxl },
  stateIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.brandTint,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  optionCard: {
    minHeight: 64,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: space.md,
    padding: space.lg,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  metaIconRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
  },
  metaIconSlot: {
    width: 32,
    height: Math.round(fontSize.md * 1.45),
    alignItems: "center",
    justifyContent: "center",
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
    paddingVertical: space.xs,
  },
  priceTotal: {
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: space.lg,
    marginTop: space.xs,
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTint,
  },
  heroCard: { backgroundColor: colors.brandTint },
  card: {
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    gap: space.md,
    ...shadow.card,
  },
  row: {
    minHeight: 72,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  input: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.md,
    fontSize: fontSize.lg,
    color: colors.foreground,
    backgroundColor: colors.surface,
  },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  choice: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    justifyContent: "center",
  },
  ltr: { writingDirection: "ltr" },
});

/** English prices stay LTR; Arabic uses natural RTL bidi (number first in the string). */
export function moneyTextStyle(language: string) {
  return language.startsWith("en") ? ui.ltr : null;
}
