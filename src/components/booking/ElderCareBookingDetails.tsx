import { CheckChip } from "@/components/famio/CheckChip";
import { TextField } from "@/components/famio/TextField";
import {
  CAREGIVER_GENDER_PREFERENCE,
  HOME_PRESENCE,
  companionBlockedByNursing,
  elderTasksForProvider,
  nursingAnswerLocked,
  settleElderCareAnswers,
  type ElderCareProviderType,
  toggleElderTask,
  type ElderCareAnswers,
} from "@/lib/booking/elderCareDetails";
import { useTranslation } from "react-i18next";
import { CompanionCareNotice } from "@/components/booking/ElderCareTypeBadge";

export function ElderCareBookingDetails({
  serviceSlug,
  answers: rawAnswers,
  onAnswers,
  providerCareType = null,
}: {
  serviceSlug: string | null | undefined;
  answers: ElderCareAnswers;
  onAnswers: (next: ElderCareAnswers) => void;
  /** The chosen provider type: nursing tasks are for nurses, and a companion cannot take a nursing case. */
  providerCareType?: ElderCareProviderType | null;
}) {
  const { t } = useTranslation();
  const tasks = elderTasksForProvider(serviceSlug, providerCareType);
  const answers = settleElderCareAnswers(rawAnswers, serviceSlug, providerCareType);
  const change = (next: ElderCareAnswers) =>
    onAnswers(settleElderCareAnswers(next, serviceSlug, providerCareType));
  const nursingLocked = nursingAnswerLocked(answers, serviceSlug, providerCareType);

  return (
    <div className="space-y-5" id="elder-care-details">
      <p
        className="rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm text-muted-foreground"
        data-testid="elder-care-emergency-note"
      >
        {t("elderCareBooking.emergencyDisclaimer")}
      </p>
      <section>
        <p className="apply-label">{t("elderCareBooking.needsNursingTitle")}</p>
        <p className="mb-2 text-pro-12 text-muted-foreground">
          {t("elderCareBooking.needsNursingHint")}
        </p>
        <div className="apply-chips" role="radiogroup">
          {[true, false].map((value) => (
            <CheckChip
              key={String(value)}
              selected={answers.needsNursing === value}
              disabled={nursingLocked && !value}
              onClick={() => change({ ...answers, needsNursing: value })}
            >
              {t(value ? "elderCareBooking.needsNursingYes" : "elderCareBooking.needsNursingNo")}
            </CheckChip>
          ))}
        </div>
        {nursingLocked ? (
          <p
            className="mt-2 text-pro-12 text-muted-foreground"
            role="status"
            data-testid="elder-care-nursing-locked"
          >
            {t("elderCareBooking.nursingLocked")}
          </p>
        ) : null}
        {companionBlockedByNursing(providerCareType, answers.needsNursing) ? (
          <p
            className="apply-field-error mt-2"
            role="alert"
            data-testid="elder-care-nurse-required"
          >
            {t("elderCareBooking.nurseRequired")}
          </p>
        ) : null}
      </section>
      {providerCareType === "companion" ? <CompanionCareNotice /> : null}
      <section>
        <p className="apply-label">{t("elderCareBooking.tasksTitle")}</p>
        <div className="apply-chips">
          {tasks.map((task) => (
            <CheckChip
              key={task}
              selected={answers.tasks.includes(task)}
              onClick={() => change({ ...answers, tasks: toggleElderTask(answers.tasks, task) })}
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
              {t(`elderCareBooking.home.${presence}`)}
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
