import { cairoDateLabel, famyDateLocale } from "@shared/format/cairoTime";
import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import * as Clipboard from "expo-clipboard";
import type { FeaturedPromoCode } from "@/lib/queries";
import { money } from "@/lib/presentation";
import { Copy, Check } from "lucide-react-native";
import { colors, radius, space } from "./theme";
import { Text } from "./Text";
import { Button } from "./Button";
import { ActionError, ui } from "./Page";
import { useToast } from "./Toast";

export function PromoCard({ offer }: { offer: FeaturedPromoCode }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  return (
    <View
      style={[
        ui.card,
        {
          padding: space.lg,
          borderRadius: radius.xl + space.xs,
          backgroundColor: colors.ink,
          borderColor: colors.ink,
        },
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text size="xl" weight="heavy" tone="inverse">
            {offer.discount_type === "percentage"
              ? t("promoCodes.discountPercent", { value: offer.discount_value })
              : t("promoCodes.discountFixed", {
                  amount: money(offer.discount_value, i18n.language),
                })}
          </Text>
          <Text tone="inverse" style={{ opacity: 0.75 }}>
            {(i18n.language === "ar" ? offer.description_ar : offer.description_en) ||
              offer.description_en}
          </Text>
          {offer.expires_at && (
            <Text size="xs" weight="bold" tone="inverse" style={{ opacity: 0.6, marginTop: space.xs }}>
              {t("promoCodes.expires", {
                date: cairoDateLabel(offer.expires_at, famyDateLocale(i18n.language), {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                }),
              })}
            </Text>
          )}
          {offer.minimum_booking_amount > 0 && (
            <Text size="xs" weight="bold" tone="inverse" style={{ opacity: 0.6 }}>
              {t("promoCodes.minSpend", {
                amount: money(offer.minimum_booking_amount, i18n.language),
              })}
            </Text>
          )}
        </View>
        <Button
          label={copied ? t("mobile.copied") : offer.code}
          accessibilityLabel={t(copied ? "mobile.copied" : "promoCodes.copyCode")}
          icon={copied ? <Check size={14} color="white" /> : <Copy size={14} color="white" />}
          style={{ minHeight: 44, paddingHorizontal: space.lg, borderRadius: 999, direction: "ltr" }}
          onPress={async () => {
            try {
              if (!(await Clipboard.setStringAsync(offer.code)))
                throw new Error("Clipboard unavailable");
              setCopied(true);
              setError(false);
              toast.show(t("mobile.copied"));
            } catch {
              setError(true);
            }
          }}
        />
      </View>
      <ActionError error={error} />
    </View>
  );
}
