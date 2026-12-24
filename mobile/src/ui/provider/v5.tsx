import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { Avatar } from "@/ui/ProviderCard";
import { Text } from "@/ui/Text";
import { colors, radius, selectionControl, space } from "@/ui/theme";
import { statusChipStyle } from "@/ui/customer/statusChipStyle";

/** v5 provider card: white, radius 20, no border and no shadow. */
export const v5Card = {
  backgroundColor: colors.surface,
  borderRadius: 20,
  padding: space.lg,
  gap: space.md,
} as const;

const LETTER_TINTS = [
  colors.brandTint,
  colors.successTint,
  colors.warningTint,
  colors.brandTintStrong,
] as const;

function tintFor(name: string) {
  let sum = 0;
  for (const ch of name) sum += ch.codePointAt(0) ?? 0;
  return LETTER_TINTS[sum % LETTER_TINTS.length];
}

/** Photo or illustrated avatar when the person has one; otherwise the first letter on a soft colour. */
export function LetterAvatar({
  name,
  raw,
  avatarStyle,
  size = 48,
}: {
  name: string;
  raw?: string | null;
  avatarStyle?: string | null;
  size?: number;
}) {
  if (raw || avatarStyle) {
    return <Avatar raw={raw} avatarStyle={avatarStyle} size={size} round name={name} />;
  }
  const letter = Array.from(name.trim())[0] ?? "؟";
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: tintFor(name),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text weight="heavy" style={{ color: colors.ink, fontSize: Math.round(size * 0.42) }}>
        {letter}
      </Text>
    </View>
  );
}

/** One 26px status pill: amber waiting, green confirmed, pink tint awaiting payment, grey neutral. */
export function StatusPill({ label, status }: { label: string; status: string }) {
  const tone = statusChipStyle(status);
  const neutral = ["cancelled", "no_show", "disputed"].includes(status);
  return (
    <View
      style={{
        alignSelf: "flex-start",
        height: 26,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        justifyContent: "center",
        backgroundColor: neutral ? colors.surface2 : tone.backgroundColor,
      }}
    >
      <Text size="caption" weight="bold" style={{ color: neutral ? colors.muted : tone.color }}>
        {label}
      </Text>
    </View>
  );
}

/** Tabs: pink tint, 2px pink border, dark text (same as `selectionControl.selected`). */
export function PillTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; badgeCount?: number }[];
}) {
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: space.sm }}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[
              {
                flex: 1,
                minHeight: 48,
                borderRadius: radius.pill,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: space.xs,
                paddingHorizontal: space.sm,
              },
              active
                ? selectionControl.selected
                : { ...selectionControl.unselected, backgroundColor: colors.surface },
            ]}
          >
            <Text size="md" weight="heavy" style={{ color: colors.ink }} numberOfLines={1}>
              {option.label}
            </Text>
            {option.badgeCount ? (
              <Text size="caption" weight="heavy" style={{ color: colors.brandText }}>
                {String(option.badgeCount)}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Plain key/value row with a 1px line under it (no icon). */
export function KeyValueRow({
  label,
  children,
  last = false,
  style,
}: {
  label: string;
  children: ReactNode;
  last?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          paddingVertical: space.sm,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: colors.border,
        },
        style,
      ]}
    >
      <Text size="sm" tone="muted" style={{ flex: 2 }}>
        {label}
      </Text>
      <View style={{ flex: 3, alignItems: "flex-start" }}>{children}</View>
    </View>
  );
}
