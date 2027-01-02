import { useTranslation } from "react-i18next";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { joinUiParts } from "@/lib/format/uiJoin";
import {
  babysittingCardFooterLines,
  shouldShowBabysittingDetailsCard,
  babysittingSpecialNeedsLabelKey,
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
  gender?: string | null;
};

/** Babysitting: every child of the booking and what the parent asked for. */
export function AdminBabysittingDetails({
  details,
  childCount,
  children,
  supervisionMode,
}: {
  details: unknown;
  childCount: number | null | undefined;
  children: ChildRow[] | null | undefined;
  supervisionMode?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const parsed: StoredBabysittingDetails = parseStoredBabysittingDetails(details);
  const rows = [...(children ?? [])].sort((a, b) => a.position - b.position);
  if (
    !shouldShowBabysittingDetailsCard({
      parsed,
      childCount,
      childrenLength: rows.length,
      supervisionMode,
    })
  ) {
    return null;
  }

  const footer = babysittingCardFooterLines(parsed, supervisionMode, t, (parts) =>
    joinUiParts(parts, i18n.language),
  );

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
            <p className="font-semibold text-primary">
              {t(babysittingSpecialNeedsLabelKey(child.gender))}
            </p>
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
      {footer.map((row) => (
        <p key={row.label}>
          <span className="text-muted-foreground">{row.label}:</span> {row.value}
        </p>
      ))}
    </div>
  );
}
