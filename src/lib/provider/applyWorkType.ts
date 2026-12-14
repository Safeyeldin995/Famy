import type { ApplyWorkMode } from "./applyWorkMode";

/**
 * The first question in application step 2: what kind of work the applicant does. It decides
 * which services are shown and whether the work mode is asked. It is derived from the real
 * service categories, so no service name is hardcoded and the server stores nothing new.
 */
export type ApplyWorkType = "babysitting" | "elder_care" | "teacher";

export const APPLY_WORK_TYPES: readonly ApplyWorkType[] = ["babysitting", "elder_care", "teacher"];

type TypedService = { id: string; category?: { slug?: string | null } | null };

/** Babysitting and elder care are their own categories; every other service is teaching. */
export function applyWorkTypeOf(service: TypedService): ApplyWorkType {
  const category = service.category?.slug ?? "";
  if (category === "babysitting") return "babysitting";
  if (category === "elderly-care") return "elder_care";
  return "teacher";
}

export function servicesForWorkType<T extends TypedService>(
  services: T[],
  type: ApplyWorkType | null,
): T[] {
  return type ? services.filter((s) => applyWorkTypeOf(s) === type) : [];
}

/** The type of a saved draft, taken from its first picked service. Null when nothing is picked. */
export function inferApplyWorkType(
  services: TypedService[],
  selectedServiceIds: string[],
): ApplyWorkType | null {
  const first = services.find((s) => selectedServiceIds.includes(s.id));
  return first ? applyWorkTypeOf(first) : null;
}

/** Babysitting and elder care are done at the client's home only, so the mode is not asked. */
export function workTypeFixesMode(type: ApplyWorkType | null): boolean {
  return type === "babysitting" || type === "elder_care";
}

export function modeForWorkType(type: ApplyWorkType, current: ApplyWorkMode): ApplyWorkMode {
  return workTypeFixesMode(type) ? "in_person" : current;
}
