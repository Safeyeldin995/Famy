import { useTranslation } from "react-i18next";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { joinUiParts } from "@/lib/format/uiJoin";
import {
  elderCareAddressAccessLines,
  parseStoredElderCareDetails,
  type StoredElderCareDetails,
} from "@/lib/booking/elderCareDetails";
import { formatBookingElderConditions } from "@/lib/booking/elderBookingEmbed";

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

export function AdminElderCareDetails({
  details,
  caregiverGenderPreference,
  elder,
}: {
  details: unknown;
  caregiverGenderPreference?: string | null;
  elder: ElderRow | null | undefined;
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
    <div className="mb-3 space-y-2 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("elderCareBooking.detailsTitle")}
      </p>
      {elder ? (
        <div className="space-y-0.5 border-t border-border/60 pt-2">
          <p className="font-semibold">
            {elder.full_name}
            {elder.date_of_birth
              ? ` · ${t(memberAgeTranslation(elder.date_of_birth).key, {
                  count: memberAgeTranslation(elder.date_of_birth).count,
                })}`
              : ""}
          </p>
          {elder.elder_mobility ? (
            <p>
              {t("elderCareBooking.mobilityLine", {
                value: t(`familyMembers.elderMobility.${elder.elder_mobility}`),
              })}
            </p>
          ) : null}
          {formatBookingElderConditions(elder.elder_conditions, i18n.language) ? (
            <p>
              {t("elderCareBooking.conditionsLine", {
                value: formatBookingElderConditions(elder.elder_conditions, i18n.language),
              })}
            </p>
          ) : null}
          {elder.medications ? (
            <p>{t("elderCareBooking.medicationsLine", { value: elder.medications })}</p>
          ) : null}
          {elder.allergies ? (
            <p>{t("babysittingBooking.allergies", { value: elder.allergies })}</p>
          ) : null}
          {elder.medical_notes ? (
            <p>{t("babysittingBooking.medical", { value: elder.medical_notes })}</p>
          ) : null}
          {elder.doctor_phone ? (
            <p>
              {t("elderCareBooking.doctorLine", {
                value: joinUiParts(
                  [elder.doctor_name ?? "", elder.doctor_phone].filter(Boolean),
                  i18n.language,
                ),
              })}
            </p>
          ) : null}
          {elder.emergency_contact_phone ? (
            <p>
              {t("babysittingBooking.emergency", {
                value: joinUiParts(
                  [elder.emergency_contact_name ?? "", elder.emergency_contact_phone].filter(
                    Boolean,
                  ),
                  i18n.language,
                ),
              })}
            </p>
          ) : null}
        </div>
      ) : null}
      {gender ? (
        <p>
          <span className="text-muted-foreground">
            {t("elderCareBooking.caregiverGenderTitle")}:
          </span>{" "}
          {gender}
        </p>
      ) : null}
      {tasks ? (
        <p>
          <span className="text-muted-foreground">{t("elderCareBooking.tasksTitle")}:</span> {tasks}
        </p>
      ) : null}
      {home ? (
        <p>
          <span className="text-muted-foreground">{t("elderCareBooking.homeTitle")}:</span> {home}
        </p>
      ) : null}
      {elderCareAddressAccessLines(parsed?.address_access).map((line) => (
        <p key={line.labelKey}>
          <span className="text-muted-foreground">{t(line.labelKey)}:</span>{" "}
          {line.value ?? t(line.valueKey!)}
        </p>
      ))}
    </div>
  );
}
