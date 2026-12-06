import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { HeartHandshake } from "lucide-react-native";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { joinUiParts } from "@shared/format/uiJoin";
import { formatEgyptPhoneInternationalDisplay } from "@shared/otp/normalizePhone";
import { memberAgeTranslation } from "@shared/familyMemberAge";
import { proCard } from "./cards";
import {
  elderCareAddressAccessLines,
  parseStoredElderCareDetails,
  type StoredElderCareDetails,
} from "@shared/booking/elderCareDetails";
import { formatBookingElderConditions } from "@shared/booking/elderBookingEmbed";

type ElderRow = {
  full_name: string | null;
  relationship: string | null;
  date_of_birth: string | null;
  elder_mobility: string | null;
  elder_conditions?: string[] | null;
  medications: string | null;
  allergies: string | null;
  medical_notes: string | null;
  doctor_name: string | null;
  doctor_phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
};

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={proCard.row}>
      <Text tone="muted" size="sm" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text weight="bold" size="sm" style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

export function ElderCareDetailsCard({
  details,
  caregiverGenderPreference,
  elder,
  status,
}: {
  details: unknown;
  caregiverGenderPreference?: string | null;
  elder: ElderRow | null | undefined;
  status: string;
}) {
  const { t, i18n } = useTranslation();
  const parsed: StoredElderCareDetails = parseStoredElderCareDetails(details);
  if (!parsed && !elder && !caregiverGenderPreference) return null;

  const list = (keys: string[] | null | undefined, prefix: string) =>
    keys?.length
      ? joinUiParts(
          keys.map((k) => t(`${prefix}.${k}`)),
          i18n.language,
        )
      : "";
  const tasks = list(parsed?.tasks, "elderCareBooking.tasks");
  const home = parsed?.home_presence ? t(`babysittingBooking.home.${parsed.home_presence}`) : "";
  const gender = caregiverGenderPreference
    ? t(`elderCareBooking.caregiverGender.${caregiverGenderPreference}`)
    : "";

  return (
    <View style={{ gap: space.sm }} nativeID="pro-elder-care-details">
      <View style={proCard.row}>
        <HeartHandshake size={16} color={colors.brand} />
        <Text weight="bold" style={{ flex: 1 }}>
          {t("elderCareBooking.detailsTitle")}
        </Text>
      </View>
      {elder ? (
        <View
          style={{
            gap: 4,
            paddingVertical: space.xs,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <Text weight="bold">
            {joinUiParts(
              [
                elder.full_name ?? "",
                elder.date_of_birth
                  ? t(memberAgeTranslation(elder.date_of_birth).key, {
                      count: memberAgeTranslation(elder.date_of_birth).count,
                    })
                  : "",
              ].filter(Boolean),
              i18n.language,
            )}
          </Text>
          {elder.elder_mobility ? (
            <Text size="sm">
              {t("elderCareBooking.mobilityLine", {
                value: t(`familyMembers.elderMobilityLevels.${elder.elder_mobility}`),
              })}
            </Text>
          ) : null}
          {formatBookingElderConditions(elder.elder_conditions, i18n.language) ? (
            <Text size="sm">
              {t("elderCareBooking.conditionsLine", {
                value: formatBookingElderConditions(elder.elder_conditions, i18n.language),
              })}
            </Text>
          ) : null}
          {elder.medications ? (
            <Text size="sm">
              {t("elderCareBooking.medicationsLine", { value: elder.medications })}
            </Text>
          ) : null}
          {elder.allergies ? (
            <Text size="sm">{t("babysittingBooking.allergies", { value: elder.allergies })}</Text>
          ) : null}
          {elder.medical_notes ? (
            <Text size="sm">{t("babysittingBooking.medical", { value: elder.medical_notes })}</Text>
          ) : null}
          {elder.doctor_phone ? (
            <Text size="sm">
              {t("elderCareBooking.doctorLine", {
                value: joinUiParts(
                  [
                    elder.doctor_name ?? "",
                    formatEgyptPhoneInternationalDisplay(elder.doctor_phone),
                  ].filter(Boolean),
                  i18n.language,
                ),
              })}
            </Text>
          ) : null}
          {elder.emergency_contact_phone ? (
            <Text size="sm">
              {t("babysittingBooking.emergency", {
                value: joinUiParts(
                  [
                    elder.emergency_contact_name ?? "",
                    formatEgyptPhoneInternationalDisplay(elder.emergency_contact_phone),
                  ].filter(Boolean),
                  i18n.language,
                ),
              })}
            </Text>
          ) : null}
        </View>
      ) : status === "pending" ? (
        <Text size="sm" tone="muted">
          {t("elderCareBooking.namesAfterConfirm")}
        </Text>
      ) : null}
      {gender ? <Line label={t("elderCareBooking.caregiverGenderTitle")} value={gender} /> : null}
      {tasks ? <Line label={t("elderCareBooking.tasksTitle")} value={tasks} /> : null}
      {home ? <Line label={t("elderCareBooking.homeTitle")} value={home} /> : null}
      {elderCareAddressAccessLines(parsed?.address_access).map((line) => (
        <Line
          key={line.labelKey}
          label={t(line.labelKey)}
          value={line.value ?? t(line.valueKey!)}
        />
      ))}
    </View>
  );
}
