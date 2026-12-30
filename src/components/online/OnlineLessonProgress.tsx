import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { currentLang } from "@/lib/i18n";
import {
  ONLINE_LESSON_PROGRESS_STEP_KEYS,
  onlineLessonProgressStepStates,
} from "@/lib/online/onlineLessonProgress";
import { ICON_STROKE } from "@/lib/icons/constants";

type Props = {
  journeyIndex: number;
  /** Wraps the four compact milestones (web detail, booking home, app variants). */
  className?: string;
};

export function OnlineLessonProgress({ journeyIndex, className }: Props) {
  const { t } = useTranslation();
  const states = onlineLessonProgressStepStates(journeyIndex);
  const rtl = currentLang() === "ar";
  const steps = rtl
    ? [...ONLINE_LESSON_PROGRESS_STEP_KEYS].reverse()
    : [...ONLINE_LESSON_PROGRESS_STEP_KEYS];
  const statesOrdered = rtl ? [...states].reverse() : states;

  return (
    <ol
      className={`flex w-full items-center gap-0 ${className ?? ""}`}
      aria-label={t("onlineWeb.steps.label")}
      dir={rtl ? "rtl" : "ltr"}
    >
      {steps.map((key, i) => {
        const state = statesOrdered[i];
        const done = state === "done";
        const current = state === "current";
        const label = t(`onlineWeb.steps.${key}`);
        return (
          <li
            key={key}
            aria-current={current ? "step" : undefined}
            className="flex min-w-0 flex-1 flex-col items-center"
          >
            <div className="flex w-full items-center">
              {i > 0 ? (
                <span
                  aria-hidden
                  className={`h-0.5 min-w-2 flex-1 ${done || current ? "bg-brand" : "bg-[var(--site-line)]"}`}
                />
              ) : (
                <span className="min-w-2 flex-1" aria-hidden />
              )}
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 ${
                  done
                    ? "border-brand bg-brand text-brand-foreground"
                    : current
                      ? "border-brand bg-brand/15"
                      : "border-[var(--site-line)] bg-white"
                }`}
              >
                {done ? (
                  <Check className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden />
                ) : (
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${current ? "bg-brand" : "bg-[var(--site-line)]"}`}
                    aria-hidden
                  />
                )}
              </span>
              {i < steps.length - 1 ? (
                <span
                  aria-hidden
                  className={`h-0.5 min-w-2 flex-1 ${
                    statesOrdered[i + 1] === "done" || statesOrdered[i + 1] === "current"
                      ? "bg-brand"
                      : "bg-[var(--site-line)]"
                  }`}
                />
              ) : (
                <span className="min-w-2 flex-1" aria-hidden />
              )}
            </div>
            <span
              className={`mt-1.5 px-0.5 text-center text-pro-11 leading-tight ${
                current
                  ? "font-bold text-foreground"
                  : done
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground"
              }`}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
