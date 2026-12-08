import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../Button";
import { Text } from "../Text";
import { colors, radius, shadow, space } from "../theme";

export function StickyPriceBar({
  priceLabel,
  priceValue,
  priceSuffix,
  ctaLabel,
  onCta,
  ctaTestID,
  ctaLoading,
  ctaDisabled,
}: {
  priceLabel: string;
  priceValue: string;
  priceSuffix?: string;
  ctaLabel: string;
  onCta: () => void;
  ctaTestID?: string;
  ctaLoading?: boolean;
  ctaDisabled?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: space.lg,
          paddingHorizontal: space.xl,
          paddingTop: space.md,
          paddingBottom: Math.max(insets.bottom, space.md),
          backgroundColor: colors.surface,
        },
        shadow.sticky,
        {
          borderTopLeftRadius: radius.stickyBar,
          borderTopRightRadius: radius.stickyBar,
        },
      ]}
    >
      <View style={{ flex: 1, gap: space.xs }}>
        <Text size="caption" tone="muted">
          {priceLabel}
        </Text>
        <Text size="h2" weight="bold">
          {priceValue}
          {priceSuffix ? (
            <Text size="caption" tone="muted">
              {" "}
              {priceSuffix}
            </Text>
          ) : null}
        </Text>
      </View>
      <Button
        testID={ctaTestID}
        label={ctaLabel}
        onPress={onCta}
        loading={ctaLoading}
        disabled={ctaDisabled}
        style={{ minWidth: 168 }}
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
          borderTopLeftRadius: radius.stickyBar,
          borderTopRightRadius: radius.stickyBar,
        },
      ]}
    >
      {children}
    </View>
  );
}
