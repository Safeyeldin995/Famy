import { useTranslation } from "react-i18next";
import { Baby } from "lucide-react";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { joinUiParts } from "@/lib/format/uiJoin";
import { formatEgyptPhoneInternationalDisplay } from "@/lib/otp/normalizePhone";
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

function Line({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-3 text-pro-13">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-end font-bold">{value}</span>
    </p>
  );
}

/** Provider / customer: parent's babysitting answers and each child (same rules as the app). */
export function BabysittingDetailsCard({
  details,
  childCount,
  children,
  status,
}: {
  details: unknown;
  childCount: number | null | undefined;
  children: ChildRow[] | null | undefined;
  status: string;
}) {
  const { t, i18n } = useTranslation();
  const parsed: StoredBabysittingDetails = parseStoredBabysittingDetails(details);
  const rows = [...(children ?? [])].sort((a, b) => a.position - b.position);
  const summary = parsed?.children ?? [];
  const count = Math.max(childCount ?? 1, rows.length, summary.length, 1);
  if (!parsed && count <= 1 && rows.length <= 1) return null;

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
    <section
      className="space-y-3 rounded-xl border border-border/60 bg-surface p-4 text-pro-13"
      data-testid="pro-babysitting-details"
    >
      <div className="flex items-center gap-2">
        <Baby className="h-4 w-4 shrink-0 text-brand-text" aria-hidden />
        <h3 className="flex-1 text-pro-14 font-extrabold">{t("babysittingBooking.detailsTitle")}</h3>
        <span className="text-pro-12 text-muted-foreground">
          {t("babysittingBooking.childrenCount", { count })}
        </span>
      </div>
      {rows.length
        ? rows.map((child) => {
            const age = child.date_of_birth
              ? memberAgeTranslation(child.date_of_birth)
              : { key: "memberAge.unknown", count: 0 };
            return (
              <div key={child.position} className="space-y-1 border-t border-border/50 pt-2">
                <p className="font-bold">
                  {joinUiParts(
                    [
                      child.full_name ??
                        t("babysittingBooking.childLine", { position: child.position }),
                      t(age.key, { count: age.count }),
                    ],
                    i18n.language,
                  )}
                </p>
                {child.special_needs ? (
                  <p className="font-bold text-brand-text">{t("babysittingBooking.specialYes")}</p>
                ) : null}
                {child.special_needs_note ? (
                  <p>{t("babysittingBooking.specialNoteLine", { value: child.special_needs_note })}</p>
                ) : null}
                {child.allergies ? (
                  <p>{t("babysittingBooking.allergies", { value: child.allergies })}</p>
                ) : null}
                {child.medical_notes ? (
                  <p>{t("babysittingBooking.medical", { value: child.medical_notes })}</p>
                ) : null}
                {child.emergency_contact_phone ? (
                  <p>
                    {t("babysittingBooking.emergency", {
                      value: joinUiParts(
                        [
                          child.emergency_contact_name ?? "",
                          formatEgyptPhoneInternationalDisplay(child.emergency_contact_phone),
                        ].filter(Boolean),
                        i18n.language,
                      ),
                    })}
                  </p>
                ) : null}
              </div>
            );
          })
        : summary.map((child, index) => (
            <div key={child.position ?? index} className="space-y-1 border-t border-border/50 pt-2">
              <p className="font-bold">
                {joinUiParts(
                  [
                    t("babysittingBooking.childLine", { position: child.position ?? index + 1 }),
                    child.age_group ? t(`babysittingBooking.ageGroups.${child.age_group}`) : "",
                  ].filter(Boolean),
                  i18n.language,
                )}
              </p>
              {child.special_needs ? (
                <p className="font-bold text-brand-text">{t("babysittingBooking.specialYes")}</p>
              ) : null}
            </div>
          ))}
      {!rows.length && status === "pending" ? (
        <p className="text-pro-12 text-muted-foreground">{t("babysittingBooking.namesAfterConfirm")}</p>
      ) : null}
      {tasks ? <Line label={t("babysittingBooking.tasksTitle")} value={tasks} /> : null}
      {home ? <Line label={t("babysittingBooking.homeTitle")} value={home} /> : null}
      {pets ? <Line label={t("babysittingBooking.petsTitle")} value={pets} /> : null}
    </section>
  );
}