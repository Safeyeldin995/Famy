import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Text } from "../Text";
import {
  colors,
  radius,
  selectionControl,
  serviceAccentColors,
  serviceColors,
  shadow,
  space,
} from "../theme";

/** Shared customer layout primitives (design spec Dec 2026). */
export const customerStyle = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
  },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});

/** White block with a 16/700 question title (booking step 3). */
export function CustomerQuestionBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={[customerStyle.card, { gap: space.md }]}>
      <Text size="body" weight="bold">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function CustomerEmpty({
  accentColor = colors.surface2,
  Icon,
  title,
  body,
  children,
}: {
  accentColor?: string;
  Icon?: LucideIcon;
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <View style={{ alignItems: "center", paddingVertical: space.xxxl + space.sm, gap: space.md }}>
      <View
        style={{
          width: 96,
          height: 96,
          borderRadius: radius.lg,
          backgroundColor: accentColor,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {Icon ? <Icon size={36} color={colors.ink} /> : null}
      </View>
      <Text size="h2" weight="bold" style={{ textAlign: "center" }}>
        {title}
      </Text>
      {body ? (
        <Text tone="muted" style={{ textAlign: "center" }}>
          {body}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function CustomerChips({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      style={{ flexGrow: 0, height: 44 }}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: space.sm }}
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={{
              minHeight: 44,
              borderRadius: radius.sm,
              paddingHorizontal: space.lg,
              justifyContent: "center",
              ...(selected ? selectionControl.selected : selectionControl.unselected),
            }}
          >
            <Text size="label" weight="bold" tone={selected ? "brand" : "default"}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Tinted icon circles for account menu rows (pink, lilac, mint, blue, neutral). */
export const menuTints = {
  pink: { fill: colors.brandTint, color: colors.brand },
  lilac: { fill: serviceColors.languages, color: serviceAccentColors.languages },
  mint: { fill: serviceColors.quran, color: serviceAccentColors.quran },
  blue: { fill: serviceColors["elderly-care"], color: serviceAccentColors["elderly-care"] },
  neutral: { fill: colors.surface2, color: colors.ink },
} as const;

export function CustomerMenuRow({
  Icon,
  label,
  detail,
  badge,
  onPress,
  last = false,
  testID,
  iconColor = menuTints.neutral.color,
  iconFill = menuTints.neutral.fill,
}: {
  Icon: LucideIcon;
  label: string;
  detail?: string;
  badge?: number;
  onPress: () => void;
  last?: boolean;
  testID?: string;
  iconColor?: string;
  iconFill?: string;
}) {
  const { i18n } = useTranslation();
  const Arrow = i18n.language === "ar" ? ChevronLeft : ChevronRight;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        customerStyle.row,
        {
          minHeight: 64,
          paddingHorizontal: space.lg,
          paddingVertical: space.sm,
          gap: space.md,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={[customerStyle.icon, { backgroundColor: iconFill }]} accessible={false}>
        <Icon size={20} color={iconColor} />
      </View>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text size="body" weight="bold">
          {label}
        </Text>
        {detail ? (
          <Text size="caption" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
      {badge && badge > 0 ? (
        <View
          testID="profile-messages-unread"
          style={{
            minWidth: 22,
            height: 22,
            borderRadius: 11,
            paddingHorizontal: space.sm,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.brand,
          }}
        >
          <Text size="caption" weight="bold" tone="inverse">
            {badge > 9 ? "9+" : String(badge)}
          </Text>
        </View>
      ) : null}
      <Arrow size={18} color={colors.mutedLight} />
    </Pressable>
  );
}

/** White rounded card that groups menu rows; no label, groups are split by spacing. */
export function CustomerMenuSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md, marginTop: space.md }}>
      {title ? (
        <Text size="caption" weight="bold" tone="muted">
          {title}
        </Text>
      ) : null}
      <View
        style={{
          borderRadius: radius.card,
          backgroundColor: colors.surface,
          ...shadow.card,
        }}
      >
        {children}
      </View>
    </View>
  );
}
