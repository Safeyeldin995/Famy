import { CheckChip } from "@/components/famio/CheckChip";
import { TextField } from "@/components/famio/TextField";
import {
  CAREGIVER_GENDER_PREFERENCE,
  HOME_PRESENCE,
  elderTasksForService,
  toggleElderTask,
  type ElderCareAnswers,
} from "@/lib/booking/elderCareDetails";
import { useTranslation } from "react-i18next";

export function ElderCareBookingDetails({
  serviceSlug,
  answers,
  onAnswers,
}: {
  serviceSlug: string | null | undefined;
  answers: ElderCareAnswers;
  onAnswers: (next: ElderCareAnswers) => void;
}) {
  const { t } = useTranslation();
  const tasks = elderTasksForService(serviceSlug);

  return (
    <div className="space-y-5" id="elder-care-details">
      <p
        className="rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm text-muted-foreground"
        data-testid="elder-care-emergency-note"
      >
        {t("elderCareBooking.emergencyDisclaimer")}
      </p>
      <section>
        <p className="apply-label">{t("elderCareBooking.tasksTitle")}</p>
        <div className="apply-chips">
          {tasks.map((task) => (
            <CheckChip
              key={task}
              selected={answers.tasks.includes(task)}
              onClick={() =>
                onAnswers({ ...answers, tasks: toggleElderTask(answers.tasks, task) })
              }
            >
              {t(`elderCareBooking.tasks.${task}`)}
            </CheckChip>
          ))}
        </div>
      </section>

      <section>
        <p className="apply-label">{t("elderCareBooking.caregiverGenderTitle")}</p>
        <div className="apply-chips">
          {CAREGIVER_GENDER_PREFERENCE.map((g) => (
            <CheckChip
              key={g}
              selected={answers.caregiverGender === g}
              onClick={() => onAnswers({ ...answers, caregiverGender: g })}
            >
              {t(`elderCareBooking.caregiverGender.${g}`)}
            </CheckChip>
          ))}
        </div>
      </section>

      <section>
        <p className="apply-label">{t("elderCareBooking.homeTitle")}</p>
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
      </section>

      <section className="space-y-3 rounded-2xl border border-border/60 p-4">
        <p className="apply-label">{t("elderCareBooking.accessTitle")}</p>
        <TextField
          label={t("elderCareBooking.landmark")}
          value={answers.addressAccess.landmark}
          onChange={(e) =>
            onAnswers({
              ...answers,
              addressAccess: { ...answers.addressAccess, landmark: e.target.value },
            })
          }
        />
        <TextField
          label={t("elderCareBooking.floor")}
          value={answers.addressAccess.floor}
          onChange={(e) =>
            onAnswers({
              ...answers,
              addressAccess: { ...answers.addressAccess, floor: e.target.value },
            })
          }
        />
        <div>
          <p className="text-pro-12 font-semibold text-muted-foreground">
            {t("elderCareBooking.elevatorLabel")}
          </p>
          <div className="apply-chips">
            {[
              { v: true as const, label: t("elderCareBooking.elevatorYes") },
              { v: false as const, label: t("elderCareBooking.elevatorNo") },
            ].map((row) => (
              <CheckChip
                key={String(row.v)}
                selected={answers.addressAccess.hasElevator === row.v}
                onClick={() =>
                  onAnswers({
                    ...answers,
                    addressAccess: { ...answers.addressAccess, hasElevator: row.v },
                  })
                }
              >
                {row.label}
              </CheckChip>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}