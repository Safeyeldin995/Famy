import { useTranslation } from "react-i18next";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { joinUiParts } from "@/lib/format/uiJoin";
import {
  parseStoredBabysittingDetails,
  type StoredBabysittingDetails,
} from "@/lib/booking/babysittingDetails";

type ChildRow = {
  position: number;
  full_name: string | null;
  date_of_birth: string | null;
  allergies: string | null;
  medical_notes: string | null;
  special_needs: boolean;
  special_needs_note: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
};

/** Babysitting: every child of the booking and what the parent asked for. */
export function AdminBabysittingDetails({
  details,
  childCount,
  children,
}: {
  details: unknown;
  childCount: number | null | undefined;
  children: ChildRow[] | null | undefined;
}) {
  const { t, i18n } = useTranslation();
  const parsed: StoredBabysittingDetails = parseStoredBabysittingDetails(details);
  const rows = [...(children ?? [])].sort((a, b) => a.position - b.position);
  if (!parsed && (childCount ?? 1) <= 1 && rows.length <= 1) return null;
  const list = (keys: string[] | null | undefined, prefix: string) =>
    keys?.length
      ? joinUiParts(
          keys.map((k) => t(`${prefix}.${k}`)),
          i18n.language,
        )
      : "";
  const tasks = list(parsed?.tasks, "babysittingBooking.tasks");
  const pets = list(parsed?.pets, "babysittingBooking.pets");
  const home = parsed?.home_presence ? t(`babysittingBooking.home.${parsed.home_presence}`) : "";

  return (
    <div className="mb-3 space-y-2 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("babysittingBooking.detailsTitle")} ·{" "}
        {t("babysittingBooking.childrenCount", { count: Math.max(childCount ?? 1, rows.length) })}
      </p>
      {rows.map((child) => (
        <div key={child.position} className="space-y-0.5 border-t border-border/60 pt-2">
          <p className="font-semibold">
            {child.full_name ?? t("babysittingBooking.childLine", { position: child.position })}
            {child.date_of_birth
              ? ` · ${t(memberAgeTranslation(child.date_of_birth).key, {
                  count: memberAgeTranslation(child.date_of_birth).count,
                })}`
              : ""}
          </p>
          {child.special_needs && (
            <p className="font-semibold text-primary">{t("babysittingBooking.specialYes")}</p>
          )}
          {child.special_needs_note && (
            <p>{t("babysittingBooking.specialNoteLine", { value: child.special_needs_note })}</p>
          )}
          {child.allergies && (
            <p>{t("babysittingBooking.allergies", { value: child.allergies })}</p>
          )}
          {child.medical_notes && (
            <p>{t("babysittingBooking.medical", { value: child.medical_notes })}</p>
          )}
          {child.emergency_contact_phone && (
            <p>
              {t("babysittingBooking.emergency", { value: child.emergency_contact_name ?? "" })}{" "}
              <span dir="ltr">{child.emergency_contact_phone}</span>
            </p>
          )}
        </div>
      ))}
      {tasks && (
        <p>
          <span className="text-muted-foreground">{t("babysittingBooking.tasksTitle")}:</span>{" "}
          {tasks}
        </p>
      )}
      {home && (
        <p>
          <span className="text-muted-foreground">{t("babysittingBooking.homeTitle")}</span> {home}
        </p>
      )}
      {pets && (
        <p>
          <span className="text-muted-foreground">{t("babysittingBooking.petsTitle")}</span> {pets}
        </p>
      )}
    </div>
  );
}
