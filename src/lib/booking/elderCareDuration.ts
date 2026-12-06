/**
 * Elder-care booking duration rules — kept in sync with create_booking in
 * supabase/migrations/20261206130000_elder_care_part_a.sql (v_hours checks).
 */

export type ElderCareHourlyDurationRule = {
  kind: "hourly";
  minHours: number;
  /** null when the server enforces only a minimum (nursing visit, doctor escort). */
  maxHours: number | null;
  stepHours: number;
  /** Stepper ceiling when maxHours is null (UI only). */
  pickerMaxHours: number;
};

export type ElderCareFixedDurationRule = {
  kind: "fixed";
  hours: number;
  fixedStartTime: "18:00";
};

export type ElderCareDurationRule = ElderCareHourlyDurationRule | ElderCareFixedDurationRule;

const RULES: Record<string, ElderCareDurationRule> = {
  "elderly-companionship": {
    kind: "hourly",
    minHours: 2,
    maxHours: null,
    stepHours: 2,
    pickerMaxHours: 12,
  },
  "elderly-daily-assistance": {
    kind: "hourly",
    minHours: 4,
    maxHours: 12,
    stepHours: 2,
    pickerMaxHours: 12,
  },
  "elderly-doctor-escort": {
    kind: "hourly",
    minHours: 2,
    maxHours: null,
    stepHours: 2,
    pickerMaxHours: 12,
  },
  "elderly-overnight-assistance": {
    kind: "fixed",
    hours: 12,
    fixedStartTime: "18:00",
  },
};

export function elderCareDurationRule(
  serviceSlug: string | null | undefined,
): ElderCareDurationRule | null {
  if (!serviceSlug) return null;
  return RULES[serviceSlug] ?? null;
}

export function elderCareShowsHourlyDurationPicker(serviceSlug: string | null | undefined): boolean {
  return elderCareDurationRule(serviceSlug)?.kind === "hourly";
}

export function defaultElderCareDurationHours(serviceSlug: string | null | undefined): number | null {
  const rule = elderCareDurationRule(serviceSlug);
  if (!rule) return null;
  return rule.kind === "fixed" ? rule.hours : rule.minHours;
}

export function elderCareHourlyStepperConfig(serviceSlug: string | null | undefined): {
  min: number;
  max: number;
  step: number;
} | null {
  const rule = elderCareDurationRule(serviceSlug);
  if (!rule || rule.kind !== "hourly") return null;
  return {
    min: rule.minHours,
    max: rule.maxHours ?? rule.pickerMaxHours,
    step: rule.stepHours,
  };
}

/** Snaps to step and clamps to min/max (server bounds + picker max). */
export function normalizeElderCareDurationHours(
  hours: number,
  serviceSlug: string | null | undefined,
): number {
  const config = elderCareHourlyStepperConfig(serviceSlug);
  if (!config) return hours;
  const stepped =
    config.min + Math.round((hours - config.min) / config.step) * config.step;
  return Math.min(config.max, Math.max(config.min, stepped));
}

/** Whether duration satisfies the same rules create_booking enforces. */
export function elderCareDurationHoursValid(
  hours: number,
  serviceSlug: string | null | undefined,
): boolean {
  const rule = elderCareDurationRule(serviceSlug);
  if (!rule) return true;
  if (rule.kind === "fixed") return hours === rule.hours;
  if (!Number.isFinite(hours) || hours < rule.minHours) return false;
  if (rule.maxHours != null && hours > rule.maxHours) return false;
  return true;
}

/** Hourly elder-care duration is valid for continuing checkout; fixed packages use catalog duration. */
export function elderCareBookingDurationReady(
  hours: number,
  serviceSlug: string | null | undefined,
  options?: { fixedPackage?: boolean },
): boolean {
  if (options?.fixedPackage) return true;
  if (!elderCareDurationRule(serviceSlug)) return true;
  return elderCareDurationHoursValid(hours, serviceSlug);
}