import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ApplyDraft } from "./applyDraft";

export {
  serializeApplyDraft,
  parseSavedApplyDraft,
  type SavedApplyDraft,
} from "./applyDraftStorage";
import {
  serializeApplyDraft,
  parseSavedApplyDraft,
  type SavedApplyDraft,
} from "./applyDraftStorage";

const key = (providerId: string) => `famy.providerApply.v1.${providerId}`;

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
