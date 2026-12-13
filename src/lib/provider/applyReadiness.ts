import { isEgyptGovernorateCode } from "../geo/egyptGovernorates";
import { hasSelectedServicePrices } from "./priceOptions";
import { selectedIncludesElderCare, type ApplyServiceCategory } from "./applyElderCare";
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
};

export type ApplyReadinessItem = {
  id:
    | "name"
    | "area"
    | "governorate"
    | "services"
    | "prices"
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
  if (draft.mode !== "online")
    items.push({ id: "area", step: 1, ok: draft.zones.length > 0, targetId: "apply-zones" });
  if (draft.mode !== "in_person")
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
  items.push(
    { id: "idFront", step: 3, ok: draft.front, targetId: "apply-id-front" },
    { id: "idBack", step: 3, ok: draft.back, targetId: "apply-id-back" },
  );
  if (selectedIncludesElderCare(visibleServices, draft.services))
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
