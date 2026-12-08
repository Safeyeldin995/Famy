import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Text } from "@/ui/Text";
import { CustomerQuestionBlock } from "./Primitives";
import { space } from "@/ui/theme";

type RequirementRow = {
  id: string;
  name_ar: string;
  name_en: string;
  required_during_booking?: boolean | null;
  fulfillment_mode?: string | null;
};

export function BookingVisitRequirements({
  supervisionRequired,
  requirements,
  supervisionChosen = false,
}: {
  /** From bookingNeedsSupervision: children only, never an adult booking for themself. */
  supervisionRequired: boolean;
  requirements: RequirementRow[];
  /** Once the supervision choice is made it is no longer "required before booking" (issue 799). */
  supervisionChosen?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === "ar";
  const supervision = supervisionRequired && !supervisionChosen;
  const items = requirements
    .filter((row) => row.required_during_booking && row.fulfillment_mode !== "either")
    .map((row) => (ar ? row.name_ar : row.name_en) || row.name_en);
  if (!items.length && !supervision) return null;
  return (
    <CustomerQuestionBlock title={t("bookFlow.visitRequirementsTitle")}>
      <View nativeID="booking-visit-requirements" style={{ gap: space.sm }}>
        {supervision ? (
          <Text size="caption" tone="muted">
            • {t("bookFlow.visitRequirementSupervision")}
          </Text>
        ) : null}
        {items.map((item) => (
          <Text key={item} size="caption" tone="muted">
            • {item}
          </Text>
        ))}
      </View>
    </CustomerQuestionBlock>
  );
}
