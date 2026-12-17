// Pure (no storage) serialization of the apply draft, so it can be unit tested.
import type { ApplyDraft } from "./applyDraft";

/** Fields the applicant types or picks. Uploads (ID, nursing, photo) come from the server. */
const LOCAL_KEYS = [
  "name",
  "mode",
  "governorate",
  "zones",
  "services",
  "prices",
  "agreed",
  "careType",
  "birthDate",
  "maxChildren",
  "ageGroups",
  "gender",
] as const;

export type SavedApplyDraft = { step: 1 | 2 | 3; draft: Partial<ApplyDraft> };

export function serializeApplyDraft(step: number, draft: ApplyDraft): string {
  const picked: Partial<ApplyDraft> = {};
  for (const k of LOCAL_KEYS) (picked as Record<string, unknown>)[k] = draft[k];
  return JSON.stringify({ step, draft: picked });
}

/** Parses a stored draft; anything malformed is ignored so a bad value never blocks the form. */
export function parseSavedApplyDraft(raw: string | null | undefined): SavedApplyDraft | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { step?: unknown; draft?: Record<string, unknown> };
    const step = data.step === 2 || data.step === 3 ? data.step : 1;
    const d = data.draft;
    if (!d || typeof d !== "object") return null;
    const draft: Partial<ApplyDraft> = {};
    if (typeof d.name === "string") draft.name = d.name;
    if (d.mode === "in_person" || d.mode === "online" || d.mode === "both") draft.mode = d.mode;
    if (typeof d.governorate === "string") draft.governorate = d.governorate;
    if (Array.isArray(d.zones)) draft.zones = d.zones.filter((z) => typeof z === "string");
    if (Array.isArray(d.services)) draft.services = d.services.filter((z) => typeof z === "string");
    if (d.prices && typeof d.prices === "object") {
      draft.prices = Object.fromEntries(
        Object.entries(d.prices as Record<string, unknown>).filter(
          ([, v]) => v === null || typeof v === "number",
        ),
      ) as Record<string, number | null>;
    }
    if (typeof d.agreed === "boolean") draft.agreed = d.agreed;
    if (d.careType === "nurse" || d.careType === "companion" || d.careType === null)
      draft.careType = d.careType;
    if (typeof d.birthDate === "string") draft.birthDate = d.birthDate;
    if (
      d.maxChildren === null ||
      (typeof d.maxChildren === "number" && Number.isInteger(d.maxChildren))
    )
      draft.maxChildren = d.maxChildren;
    if (Array.isArray(d.ageGroups))
      draft.ageGroups = d.ageGroups.filter((z) => typeof z === "string");
    if (d.gender === "" || d.gender === "male" || d.gender === "female") draft.gender = d.gender;
    return { step, draft };
  } catch {
    return null;
  }
}
