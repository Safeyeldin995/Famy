import AsyncStorage from "@react-native-async-storage/async-storage";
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
] as const;

export type SavedApplyDraft = { step: 1 | 2 | 3; draft: Partial<ApplyDraft> };

const key = (providerId: string) => `famy.providerApply.v1.${providerId}`;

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
    return { step, draft };
  } catch {
    return null;
  }
}

/**
 * What the applicant typed on this phone wins over the saved copy, because it may be newer.
 * Uploaded documents and the photo always come from the server.
 */
export function mergeSavedApplyDraft(
  server: ApplyDraft,
  saved: SavedApplyDraft | null,
  validIds: { services: string[]; zones: string[] },
): ApplyDraft {
  if (!saved) return server;
  const d = saved.draft;
  return {
    ...server,
    ...d,
    services: (d.services ?? server.services).filter((id) => validIds.services.includes(id)),
    zones: (d.zones ?? server.zones).filter((id) => validIds.zones.includes(id)),
    front: server.front,
    back: server.back,
    nursingSyndicate: server.nursingSyndicate,
    nursingQualification: server.nursingQualification,
    hasPhoto: server.hasPhoto,
  };
}

export async function loadSavedApplyDraft(providerId: string): Promise<SavedApplyDraft | null> {
  try {
    return parseSavedApplyDraft(await AsyncStorage.getItem(key(providerId)));
  } catch {
    return null;
  }
}

export async function storeApplyDraft(providerId: string, step: number, draft: ApplyDraft) {
  try {
    await AsyncStorage.setItem(key(providerId), serializeApplyDraft(step, draft));
  } catch {
    // The server copy still holds every completed step.
  }
}

export async function clearSavedApplyDraft(providerId: string) {
  try {
    await AsyncStorage.removeItem(key(providerId));
  } catch {
    // Nothing to clear.
  }
}
