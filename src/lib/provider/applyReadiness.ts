import { isEgyptGovernorateCode } from "../geo/egyptGovernorates";
import { hasSelectedServicePrices } from "./priceOptions";
import {
  applyNursingDocsRequired,
  selectedIncludesElderCare,
  type ApplyCareType,
  type ApplyServiceCategory,
} from "./applyElderCare";
import type { ApplyWorkMode } from "./applyWorkMode";

export type ApplyReadinessDraft = {
  name: string;
  mode: ApplyWorkMode;
  governorate: string;
  zones: string[];
  services: string[];
  prices: Record<string, number | null>;
  front: boolean;
  back: boolean;
  agreed: boolean;
  nursingSyndicate: boolean;
  nursingQualification: boolean;
  /** Elder care only. Leave undefined to keep the older rules (nursing documents for everyone). */
  careType?: ApplyCareType | null;
  /** The mobile apply flow collects these; leave undefined where the flow does not. */
  birthDate?: string | null;
  hasPhoto?: boolean;
  /**
   * Babysitting only: the server requires a maximum number of children and at least one age
   * group (provider_onboarding_requirements, babysitting_details_required). Leave undefined where
   * the flow does not collect them.
   */
  maxChildren?: number | null;
  ageGroups?: string[];
  /** Elder care only: "male" or "female" (provider_elder_care_nurse_verified needs it). */
  gender?: string;
};

export type ApplyReadinessItem = {
  id:
    | "name"
    | "birthDate"
    | "photo"
    | "area"
    | "governorate"
    | "services"
    | "prices"
    | "careType"
    | "babysittingDetails"
    | "gender"
    | "idFront"
    | "idBack"
    | "nursingSyndicate"
    | "nursingQualification"
    | "agreement";
  /** The apply step that owns the field. */
  step: 1 | 2 | 3;
  ok: boolean;
  /** DOM id of the field to focus when the applicant taps "Complete". */
  targetId: string;
};

type ReadinessService = Parameters<typeof hasSelectedServicePrices>[0][number] &
  ApplyServiceCategory;

/**
 * Every item the apply flow needs before the application can be submitted, in the order the
 * applicant meets them. It only mirrors the existing step rules (applyBasicsReady, service prices,
 * applyIdentityStepReady); it adds no new server rule.
 */
export function buildApplyReadiness(
  draft: ApplyReadinessDraft,
  visibleServices: ReadinessService[],
): ApplyReadinessItem[] {
  const items: ApplyReadinessItem[] = [
    { id: "name", step: 1, ok: !!draft.name.trim(), targetId: "apply-name" },
  ];
  if (draft.birthDate !== undefined)
    items.push({ id: "birthDate", step: 1, ok: !!draft.birthDate, targetId: "apply-birth-date" });
  if (draft.hasPhoto !== undefined)
    items.push({ id: "photo", step: 1, ok: draft.hasPhoto, targetId: "apply-photo" });
  if (draft.mode !== "online")
    items.push({ id: "area", step: 1, ok: draft.zones.length > 0, targetId: "apply-zones" });
  // Asked once, for every provider, so the answer never depends on the mode chosen later.
  items.push({
    id: "governorate",
    step: 1,
    ok: isEgyptGovernorateCode(draft.governorate),
    targetId: "apply-governorate",
  });
  const hasServices = draft.services.length > 0;
  items.push({ id: "services", step: 2, ok: hasServices, targetId: "apply-services" });
  if (hasServices)
    items.push({
      id: "prices",
      step: 2,
      ok: hasSelectedServicePrices(visibleServices, draft.services, draft.prices),
      targetId: "apply-services",
    });
  if (draft.careType !== undefined && selectedIncludesElderCare(visibleServices, draft.services))
    items.push({ id: "careType", step: 2, ok: !!draft.careType, targetId: "apply-care-type" });
  if (draft.gender !== undefined && selectedIncludesElderCare(visibleServices, draft.services))
    items.push({
      id: "gender",
      step: 2,
      ok: draft.gender === "male" || draft.gender === "female",
      targetId: "apply-gender",
    });
  if (
    draft.ageGroups !== undefined &&
    visibleServices.some(
      (s) => draft.services.includes(s.id) && s.category?.slug === "babysitting",
    )
  )
    items.push({
      id: "babysittingDetails",
      step: 2,
      ok: (draft.maxChildren ?? 0) >= 1 && draft.ageGroups.length > 0,
      targetId: "apply-babysitting",
    });
  items.push(
    { id: "idFront", step: 3, ok: draft.front, targetId: "apply-id-front" },
    { id: "idBack", step: 3, ok: draft.back, targetId: "apply-id-back" },
  );
  if (applyNursingDocsRequired(visibleServices, draft.services, draft.careType))
    items.push(
      {
        id: "nursingSyndicate",
        step: 3,
        ok: draft.nursingSyndicate,
        targetId: "apply-nursing-nursing_syndicate_card",
      },
      {
        id: "nursingQualification",
        step: 3,
        ok: draft.nursingQualification,
        targetId: "apply-nursing-nursing_qualification",
      },
    );
  items.push({ id: "agreement", step: 3, ok: draft.agreed, targetId: "apply-agree" });
  return items;
}
