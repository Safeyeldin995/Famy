import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../Button";
import { Text } from "../Text";
import { colors, radius, shadow, space } from "../theme";

/**
 * Slim one-row bar: label and price on the start side, a compact button on the end side.
 * It carries no surface of its own, so it sits inside the Page footer. At most one short caption.
 */
export function StickyPriceBar({
  priceLabel,
  priceValue,
  caption,
  ctaLabel,
  onCta,
  ctaTestID,
  ctaLoading,
  ctaDisabled,
  ctaAppearDisabled,
}: {
  priceLabel: string;
  priceValue: ReactNode;
  caption?: string;
  ctaLabel: string;
  onCta: () => void;
  ctaTestID?: string;
  ctaLoading?: boolean;
  ctaDisabled?: boolean;
  ctaAppearDisabled?: boolean;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text size="caption" tone="muted">
          {priceLabel}
        </Text>
        {typeof priceValue === "string" ? (
          <Text size="xxl" weight="heavy" numberOfLines={1}>
            {priceValue}
          </Text>
        ) : (
          priceValue
        )}
        {caption ? (
          <Text size="caption" tone="muted" numberOfLines={1}>
            {caption}
          </Text>
        ) : null}
      </View>
      <Button
        testID={ctaTestID}
        label={ctaLabel}
        onPress={onCta}
        loading={ctaLoading}
        disabled={ctaDisabled}
        appearDisabled={ctaAppearDisabled}
        style={{ minHeight: 48, minWidth: 132, paddingHorizontal: space.xl }}
      />
    </View>
  );
}

export function StickyPriceBarSlot({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        {
          paddingHorizontal: space.xl,
          paddingTop: space.md,
          paddingBottom: Math.max(insets.bottom, space.md),
          backgroundColor: colors.surface,
        },
        shadow.sticky,
        {
          borderTopStartRadius: radius.stickyBar,
          borderTopEndRadius: radius.stickyBar,
        },
      ]}
    >
      {children}
    </View>
  );
}
