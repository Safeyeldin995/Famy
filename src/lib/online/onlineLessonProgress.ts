import { onlineLessonJourneyIndex } from "./onlineLessonJourney";

/** Four milestones shown on the web lesson page (and compact surfaces). */
export const ONLINE_LESSON_PROGRESS_STEP_KEYS = [
  "requested",
  "accepted",
  "paid",
  "lesson",
] as const;

export type OnlineLessonProgressStepKey = (typeof ONLINE_LESSON_PROGRESS_STEP_KEYS)[number];

/** Maps the shared journey index (0–5, or -1) to the active compact step (0–3). */
export function onlineLessonProgressActiveIndex(journeyIndex: number): number {
  if (journeyIndex < 0) return -1;
  if (journeyIndex === 0) return 1;
  if (journeyIndex === 1) return 2;
  if (journeyIndex >= 2 && journeyIndex < 5) return 3;
  return 4;
}

export type OnlineLessonProgressStepState = "done" | "current" | "upcoming";

export function onlineLessonProgressStepStates(
  journeyIndex: number,
): OnlineLessonProgressStepState[] {
  const active = onlineLessonProgressActiveIndex(journeyIndex);
  if (active < 0) {
    return ONLINE_LESSON_PROGRESS_STEP_KEYS.map(() => "upcoming");
  }
  return ONLINE_LESSON_PROGRESS_STEP_KEYS.map((_, i) => {
    if (journeyIndex >= 5) return "done";
    if (i < active) return "done";
    if (i === active) return "current";
    return "upcoming";
  });
}

export function onlineLessonJourneyIndexFromBooking(input: {
  status: string;
  paymentCaptured: boolean;
  now?: number;
  startAt: string;
  endAt: string;
}): number {
  return onlineLessonJourneyIndex(
    input.status,
    input.paymentCaptured,
    input.now ?? Date.now(),
    input.startAt,
    input.endAt,
  );
}
