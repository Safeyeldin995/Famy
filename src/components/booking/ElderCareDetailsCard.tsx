import { useTranslation } from "react-i18next";
import { HeartHandshake } from "lucide-react";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { joinUiParts } from "@/lib/format/uiJoin";
import {
  elderCareAddressAccessLines,
  parseStoredElderCareDetails,
} from "@/lib/booking/elderCareDetails";
import {
  formatBookingElderConditions,
  parseBookingElderEmbed,
  type BookingElderEmbed,
} from "@/lib/booking/elderBookingEmbed";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p>
      <span className="text-muted-foreground">{label}:</span> {value}
    </p>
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
  elder: BookingElderEmbed | null;
  status: string;
}) {
  const { t, i18n } = useTranslation();
  const parsed = parseStoredElderCareDetails(details);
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
    <div className="space-y-2 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        <HeartHandshake className="h-4 w-4 text-brand" aria-hidden />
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
                value: t(`familyMembers.elderMobilityLevels.${elder.elder_mobility}`),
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
        </div>
      ) : status === "pending" ? (
        <p className="text-muted-foreground">{t("elderCareBooking.namesAfterConfirm")}</p>
      ) : null}
      {gender ? <Row label={t("elderCareBooking.caregiverGenderTitle")} value={gender} /> : null}
      {tasks ? <Row label={t("elderCareBooking.tasksTitle")} value={tasks} /> : null}
      {home ? <Row label={t("elderCareBooking.homeTitle")} value={home} /> : null}
      {elderCareAddressAccessLines(parsed?.address_access).map((line) => (
        <Row key={line.labelKey} label={t(line.labelKey)} value={line.value ?? t(line.valueKey!)} />
      ))}
    </div>
  );
}

export function elderEmbedFromBooking(booking: { elder?: unknown } | null | undefined) {
  return parseBookingElderEmbed(booking?.elder);
}