import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Text } from "../Text";
import { colors, radius, space } from "../theme";
import {
  elderCareTypeLabelKey,
  type ElderCareProviderType,
} from "@shared/booking/elderCareDetails";

/** «ممرض / ممرضة» or «مرافق / مرافقة» on elder-care provider cards and profiles. */
export function ElderCareTypeLabel({
  careType,
  gender,
}: {
  careType: ElderCareProviderType | null | undefined;
  gender?: string | null;
}) {
  const { t } = useTranslation();
  if (!careType) return null;
  return (
    <Text size="xs" weight="bold" tone="brand" testID="elder-care-type-badge">
      {t(elderCareTypeLabelKey(careType, gender))}
    </Text>
  );
}

/** Companion bookings: what a companion does not do, and who to call in an emergency. */
export function CompanionCareNotice() {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="text"
      testID="elder-care-companion-notice"
      style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surface2 }}
    >
      <Text size="sm">{t("elderCareBooking.companionNotice")}</Text>
    </View>
  );
}
