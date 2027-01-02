import { useTranslation } from "react-i18next";
import { CheckChip } from "@/components/famio/CheckChip";
import {
  BABYSITTING_PETS,
  BABYSITTING_TASKS,
  HOME_PRESENCE,
  childForSitter,
  sitterMaxChildren,
  togglePet,
  toggleTask,
  type BabysittingAnswers,
  type BabysittingTerms,
} from "@/lib/booking/babysittingDetails";
import { familyMemberSelectableForBabysitting } from "@/lib/booking/babysittingRecipient";

type Member = { id: string; full_name: string | null; date_of_birth?: string | null };

/** Children shown in the babysitting picker: adults and out-of-range ages are not offered. */
export function babysittingPickerMembers<M extends Member>(
  members: M[],
  startAt: Date | null,
  childIds: string[],
): M[] {
  return members.filter(
    (m) =>
      !m.date_of_birth ||
      familyMemberSelectableForBabysitting(m, startAt).ok ||
      childIds.includes(m.id),
  );
}

/** Toggle a child, keeping the sitter's maximum. */
export function toggleBabysittingChild(childIds: string[], id: string, max: number): string[] {
  if (childIds.includes(id)) return childIds.filter((x) => x !== id);
  if (childIds.length >= max) return childIds;
  return [...childIds, id];
}

/**
 * Babysitting (web): pick one or more children the sitter takes, then the
 * same short questions as the app (tasks, who is home, pets, special needs).
 */
export function BabysittingBookingDetails({
  members,
  memberLabel,
  childIds,
  onChildIds,
  answers,
  onAnswers,
  terms,
  startAt,
}: {
  members: Member[];
  memberLabel: (m: Member) => string;
  childIds: string[];
  onChildIds: (ids: string[]) => void;
  answers: BabysittingAnswers;
  onAnswers: (next: BabysittingAnswers) => void;
  terms: BabysittingTerms | null | undefined;
  startAt: Date | null;
}) {
  const { t } = useTranslation();
  const max = sitterMaxChildren(terms);
  const full = childIds.length >= max;
  const shown = babysittingPickerMembers(members, startAt, childIds);

  return (
    <div className="space-y-4" id="babysitting-details">
      <div className="space-y-2">
        <p className="text-pro-12 text-muted-foreground">
          {t("babysittingBooking.childrenHint", { count: max })}
        </p>
        <div
          className="apply-chips"
          role="group"
          aria-label={t("babysittingBooking.childrenTitle")}
        >
          {shown.map((m) => {
            const fit = childForSitter(m, startAt, terms);
            const selected = childIds.includes(m.id);
            const blocked = !fit.ok
              ? t(`babysittingBooking.childBlocked.${fit.reason}`)
              : !selected && full
                ? t("babysittingBooking.childBlocked.full", { count: max })
                : null;
            return (
              <CheckChip
                key={m.id}
                selected={selected}
                disabled={!selected && (!fit.ok || full)}
                onClick={() => onChildIds(toggleBabysittingChild(childIds, m.id, max))}
              >
                {memberLabel(m)}
                {blocked && !selected && <span className="text-pro-12"> · {blocked}</span>}
              </CheckChip>
            );
          })}
        </div>
      </div>

      {childIds.length > 0 && (
        <>
          <fieldset className="space-y-2">
            <legend className="text-pro-14 font-bold">{t("babysittingBooking.tasksTitle")}</legend>
            <div className="apply-chips">
              {BABYSITTING_TASKS.map((task) => (
                <CheckChip
                  key={task}
                  selected={answers.tasks.includes(task)}
                  onClick={() => onAnswers({ ...answers, tasks: toggleTask(answers.tasks, task) })}
                >
                  {t(`babysittingBooking.tasks.${task}`)}
                </CheckChip>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-pro-14 font-bold">{t("babysittingBooking.homeTitle")}</legend>
            <div className="apply-chips">
              {HOME_PRESENCE.map((presence) => (
                <CheckChip
                  key={presence}
                  selected={answers.homePresence === presence}
                  onClick={() => onAnswers({ ...answers, homePresence: presence })}
                >
                  {t(`babysittingBooking.home.${presence}`)}
                </CheckChip>
              ))}
            </div>
            {answers.homePresence === "alone" ? (
              <p className="text-pro-12 text-muted-foreground">{t("babysittingBooking.homeAloneHint")}</p>
            ) : null}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-pro-14 font-bold">{t("babysittingBooking.petsTitle")}</legend>
            <div className="apply-chips">
              {BABYSITTING_PETS.map((pet) => (
                <CheckChip
                  key={pet}
                  selected={answers.pets.includes(pet)}
                  onClick={() => onAnswers({ ...answers, pets: togglePet(answers.pets, pet) })}
                >
                  {t(`babysittingBooking.pets.${pet}`)}
                </CheckChip>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-pro-14 font-bold">
              {t("babysittingBooking.specialTitle")}
            </legend>
            {terms?.special_needs_experience && (
              <p className="text-pro-12 font-bold text-success">
                {t("babysittingBooking.specialExperienceBadge")}
              </p>
            )}
            {shown
              .filter((m) => childIds.includes(m.id))
              .map((m) => {
                const on = Object.prototype.hasOwnProperty.call(answers.specialNeeds, m.id);
                return (
                  <div key={m.id} className="space-y-2">
                    <CheckChip
                      selected={on}
                      onClick={() => {
                        const next = { ...answers.specialNeeds };
                        if (on) delete next[m.id];
                        else next[m.id] = "";
                        onAnswers({ ...answers, specialNeeds: next });
                      }}
                    >
                      {t("babysittingBooking.specialFor", { name: m.full_name ?? "" })}
                    </CheckChip>
                    {on && (
                      <textarea
                        className="w-full rounded-lg border p-2 text-pro-14"
                        aria-label={t("babysittingBooking.specialNote")}
                        placeholder={t("babysittingBooking.specialNote")}
                        maxLength={300}
                        value={answers.specialNeeds[m.id] ?? ""}
                        onChange={(e) =>
                          onAnswers({
                            ...answers,
                            specialNeeds: { ...answers.specialNeeds, [m.id]: e.target.value },
                          })
                        }
                      />
                    )}
                  </div>
                );
              })}
          </fieldset>
        </>
      )}
    </div>
  );
}
