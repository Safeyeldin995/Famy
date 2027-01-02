import "./providerJourney.css";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Check, LockKeyhole } from "lucide-react";
import { CheckChip } from "@/components/famio/CheckChip";
import { TextField } from "@/components/famio/TextField";
import { PriceStepper } from "@/components/famio/PriceStepper";
import { NumberStepper } from "@/components/famio/NumberStepper";
import { IdCaptureCard } from "@/components/famio/IdCaptureCard";
import { BottomSheetSelect } from "@/components/famio/BottomSheetSelect";
import { ProviderApplyLayout } from "@/components/provider/ProviderApplyLayout";
import {
  elderCareChoices,
  initialStepperPrice,
  servicesForCareType,
  withCareType,
  withCareTypeRange,
  withoutNurseOnlyServices,
  type ApplyDraft,
  type ApplyService,
} from "@/lib/provider/applyDraft";
import {
  APPLY_WORK_TYPES,
  inferApplyWorkType,
  modeForWorkType,
  servicesForWorkType,
  workTypeFixesMode,
  type ApplyWorkType,
} from "@/lib/provider/applyWorkType";
import {
  serviceAllowedForMode,
  servicesForMode,
  type ApplyWorkMode,
} from "@/lib/provider/applyWorkMode";
import {
  APPLY_NURSING_DOCUMENT_TYPES,
  selectedIncludesElderCare,
  type ApplyNursingDocumentType,
} from "@/lib/provider/applyElderCare";
import { groupServicesByDoor } from "@/lib/provider/applyServiceDoors";
import { formatProviderPriceUnit } from "@/lib/pricing/providerPriceUnit";
import { needsServicePrice } from "@/lib/provider/priceOptions";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { ApplyTeachingSetup, applyTeachingServiceRows } from "@/components/provider/ApplyTeachingSetup";
import { setupDateOfBirth } from "@/lib/provider/setupHelpers";
import { governorateOptions } from "@/lib/geo/egyptGovernorates";
import { rpcErrorKey, rpcErrorParams } from "@/lib/rpcErrorMessage";
import {
  applyBlockingItems,
  applyShownItems,
  readMissingCodes,
  serverMissingItems,
  serverMissingLabelKey,
  type ServerMissingItem,
} from "@/lib/provider/applyServerMissing";

export type { ApplyDraft, ApplyService };

type Step = 1 | 2 | 3;
const AUTOSAVE_MS = 1200;
const WORK_TYPE_KEYS: Record<ApplyWorkType, [string, string]> = {
  babysitting: ["typeBabysitting", "typeBabysittingHint"],
  elder_care: ["typeElderCare", "typeElderCareHint"],
  teacher: ["typeTeacher", "typeTeacherHint"],
};

export function ProviderApplyFlow({
  initial,
  initialStep = 1,
  zones,
  services,
  lockedServices = [],
  onSave,
  onCapture,
  onPhoto,
  companionRange = null,
  ageGroupOptions = [],
  initialMissing = [],
  loadMissing,
  providerId,
  onTeachingChanged,
  teachingDraftUnsaved = null,
}: {
  /** Child age groups (child_age_groups), asked when babysitting is chosen. */
  ageGroupOptions?: { code: string; name_ar: string; name_en: string }[];
  initial: ApplyDraft;
  initialStep?: Step;
  zones: { id: string; name_en: string; name_ar: string }[];
  services: ApplyService[];
  lockedServices?: string[];
  /** Server companion hourly range; null hides the companion option. */
  companionRange?: { min: number; max: number } | null;
  /** `autosave` saves the step quietly (no submit, no navigation). */
  onSave: (step: number, draft: ApplyDraft, options?: { autosave?: boolean }) => Promise<void>;
  onCapture: (
    type: "id_card_front" | "id_card_back" | ApplyNursingDocumentType,
    file: File,
  ) => Promise<void>;
  onPhoto: (file: File) => Promise<void>;
  /** The server's missing list when the wizard opened (provider_onboarding_submittable). */
  initialMissing?: string[];
  /** Reads the server's missing list again; called after each save. */
  loadMissing: () => Promise<string[]>;
  /** Provider id for the grouped teaching editor on step 2. */
  providerId: string;
  /** Called after a teaching group is saved (refresh submittable). */
  onTeachingChanged?: () => void;
  /** Set when the grouped teaching editor still has an unsaved subject. */
  teachingDraftUnsaved?: { current: boolean } | null;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  // A companion never carries the home nursing visit, also from an older saved application.
  const [draft, setDraft] = useState(() => withoutNurseOnlyServices(initial, services));
  const [step, setStep] = useState<Step>(initialStep);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What the server still misses (provider_onboarding_requirements). The server is the only
  // source of readiness: no client copy of the rules.
  const [server, setServer] = useState<{ items: ServerMissingItem[]; draft: ApplyDraft }>(() => ({
    items: serverMissingItems(initialMissing),
    draft: initial,
  }));
  const listShown = useRef(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [workType, setWorkType] = useState<ApplyWorkType | null>(() =>
    inferApplyWorkType(services, initial.services),
  );
  const [pendingType, setPendingType] = useState<ApplyWorkType | null>(null);
  // Step 2 opens one question at a time; a returning applicant with services already has answered them.
  const [typeOpen, setTypeOpen] = useState(false);
  const [modeChosen, setModeChosen] = useState(initial.services.length > 0);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const changed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const visibleServices = servicesForMode(services, draft.mode);
  const typeServices = servicesForCareType(
    servicesForWorkType(visibleServices, workType),
    draft.careType,
  );
  const modeFixed = workTypeFixesMode(workType);
  const priced = withCareTypeRange(visibleServices, draft, companionRange);
  // Listed after a Next or submit the server refused, and always on the last step.
  const shownMissing =
    attempted || step === 3 ? applyShownItems(step, server.items, draft, server.draft) : [];
  listShown.current = attempted || step === 3;
  const shownCodes = new Set(shownMissing.map((item) => item.code));
  // A field the server reported missing after an attempt, until the applicant fills it in.
  const need = (code: string) => attempted && shownCodes.has(code);
  const elderCare = selectedIncludesElderCare(services, draft.services);
  const choices = elderCareChoices(companionRange);
  const needsNursing = elderCare && draft.careType === "nurse";
  const babysitting = services.some(
    (s) => draft.services.includes(s.id) && s.category?.slug === "babysitting",
  );
  const teachingServiceRows = applyTeachingServiceRows(typeServices, draft.services);
  const showTeachingSetup =
    workType === "teacher" && teachingServiceRows.length > 0 && !!providerId;
  const birthInvalid =
    !!draft.birthDate &&
    !setupDateOfBirth(
      draft.birthDate.slice(0, 4),
      draft.birthDate.slice(5, 7),
      draft.birthDate.slice(8, 10),
    );
  const bad = (cond: boolean) => (cond ? "apply-invalid" : "");
  const nameMissing = need("legal_name_required");
  const birthMissing = need("personal_details_incomplete");
  const governorateMissing = need("governorate_required");
  const photoMissing = need("profile_photo_required");
  const zonesMissing = need("zone_required");
  const genderMissing = need("gender_required");
  const agreementMissing = need("accuracy_confirmation_required");
  const babysittingHint = need("babysitting_details_required");
  const teachingMissing = need("teaching_required");

  // After a quiet save or an upload, read the server list again while it is on screen.
  const refreshMissing = async (savedDraft: ApplyDraft) => {
    if (!listShown.current) return;
    setServer({ items: serverMissingItems(await loadMissing()), draft: savedDraft });
  };

  // Autosave: a finished step is saved quietly after a pause. Saves run one at a time, and Next
  // cancels the pending one and waits for the running one.
  useEffect(() => {
    if (!changed.current || busy) return;
    if (step < 3 && !birthInvalid) {
      timer.current = setTimeout(() => {
        timer.current = null;
        queue.current = queue.current
          .then(() => onSave(step, draft, { autosave: true }))
          .then(() => {
            setSaved(true);
            return refreshMissing(draft);
          })
          .catch(() => undefined);
      }, AUTOSAVE_MS);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, step]);

  useEffect(() => {
    if (!focusTarget) return;
    const el = document.getElementById(focusTarget) ?? document.getElementById("apply-work-type");
    el?.scrollIntoView?.({ block: "center" });
    el?.focus({ preventScroll: true });
    setFocusTarget(null);
  }, [focusTarget, step]);

  // With the companion option hidden, elder care applicants apply as nurses.
  useEffect(() => {
    if (elderCare && !draft.careType && choices.length === 1)
      edit((d) => withCareType(d, choices[0], services, companionRange));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elderCare, draft.careType]);

  const edit = (patch: Partial<ApplyDraft> | ((d: ApplyDraft) => ApplyDraft)) => {
    changed.current = true;
    setSaved(false);
    setDraft((d) =>
      withoutNurseOnlyServices(
        typeof patch === "function" ? patch(d) : { ...d, ...patch },
        services,
      ),
    );
  };
  const goTo = (target: Step) => {
    changed.current = true;
    setError("");
    setStep(target);
  };
  const openServerItem = (item: ServerMissingItem) => {
    setAttempted(true);
    if (item.step !== step) goTo(item.step);
    setFocusTarget(item.targetId);
  };

  const advance = async () => {
    if (busy) return;
    setAttempted(true);
    if (step === 2 && teachingDraftUnsaved?.current) {
      setError(t("pro.onboardingWizard.errors.teaching_unsaved"));
      setFocusTarget("apply-teaching");
      return;
    }
    if (birthInvalid) {
      setFocusTarget("apply-birth-date");
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setBusy(true);
    setError("");
    try {
      await queue.current;
      if (step === 3) {
        // Submit judges the whole application: save every step as shown first, so the server
        // never judges an older copy (for example a draft restored on this phone).
        await onSave(1, draft, { autosave: true });
        await onSave(2, draft, { autosave: true });
      }
      await onSave(step, draft);
      setSaved(true);
      if (step < 3) {
        // The server decides: Next needs this step and the ones before it complete.
        const items = serverMissingItems(await loadMissing());
        setServer({ items, draft });
        const blocking = applyBlockingItems(step, items);
        if (blocking.length > 0) {
          openServerItem(blocking[0]);
          return;
        }
        setAttempted(false);
        goTo((step + 1) as Step);
      }
    } catch (e) {
      const missing = serverMissingItems(readMissingCodes(e));
      if (missing.length > 0) {
        // The server's own list: show each item and open the first one.
        setServer({ items: missing, draft });
        openServerItem(missing[0]);
        return;
      }
      const key = rpcErrorKey(e);
      setError(
        t(key === "common.somethingWentWrong" ? "providerApply.saveError" : key, rpcErrorParams(e)),
      );
    } finally {
      setBusy(false);
    }
  };

  const upload = async (kind: string, run: () => Promise<void>, patch: Partial<ApplyDraft>) => {
    setBusy(true);
    setUploadError(null);
    try {
      await run();
      edit(patch);
      await refreshMissing({ ...draft, ...patch }).catch(() => undefined);
    } catch {
      setUploadError(kind);
    } finally {
      setBusy(false);
    }
  };

  const chooseMode = (mode: ApplyWorkMode) => {
    setModeChosen(true);
    edit((d) => ({
      ...d,
      mode,
      services: d.services.filter((id) => {
        if (lockedServices.includes(id)) return true;
        const service = services.find((s) => s.id === id);
        return !service || serviceAllowedForMode(service, mode);
      }),
    }));
  };

  const applyWorkType = (type: ApplyWorkType) => {
    setWorkType(type);
    setPendingType(null);
    edit((d) => {
      const keep = d.services.filter((id) => lockedServices.includes(id));
      const only = servicesForWorkType(services, type);
      // One service only (for example babysitting): pick it for the applicant.
      const auto = !keep.length && only.length === 1 ? only[0] : null;
      return {
        ...d,
        mode: modeForWorkType(type, d.mode),
        // The care type stays as saved: the screen shows what the server holds (it cannot be
        // cleared there), so the server never judges a choice the applicant does not see.
        services: auto ? [auto.id] : keep,
        prices: auto
          ? {
              ...d.prices,
              [auto.id]:
                d.prices[auto.id] ??
                initialStepperPrice(auto.minimum_price ?? null, auto.maximum_price ?? null),
            }
          : d.prices,
      };
    });
  };
  const chooseWorkType = (type: ApplyWorkType) => {
    if (type === workType) return;
    const hasPicked = draft.services.some((id) => !lockedServices.includes(id));
    if (!workType || !hasPicked) applyWorkType(type);
    else setPendingType(type);
  };

  const toggleService = (service: ApplyService) => {
    if (lockedServices.includes(service.id)) return;
    // The care type is asked first, so a new price starts inside that type's range.
    const { minimum_price, maximum_price } = priced.find((s) => s.id === service.id) ?? service;
    edit((d) => {
      const on = d.services.includes(service.id);
      return {
        ...d,
        services: on ? d.services.filter((id) => id !== service.id) : [...d.services, service.id],
        prices: {
          ...d.prices,
          [service.id]:
            d.prices[service.id] ??
            initialStepperPrice(minimum_price ?? null, maximum_price ?? null),
        },
      };
    });
  };

  const err = (text: string, id?: string) => (
    <p id={id} role="alert" className="apply-field-error">
      {text}
    </p>
  );
  const docTile = (
    id: string,
    title: string,
    captured: boolean,
    type: "id_card_front" | "id_card_back" | ApplyNursingDocumentType,
    required: string,
  ) => {
    const missing =
      !captured &&
      need(
        type === "id_card_front" || type === "id_card_back"
          ? "national_id_required"
          : "nursing_documents_required",
      );
    return (
      <div key={id} className="grid gap-1">
        <div id={id} tabIndex={-1} className={bad(missing)}>
          <IdCaptureCard
            title={title}
            captured={captured}
            disabled={busy}
            allowReplace
            onCapture={(file) =>
              void upload(
                type,
                () => onCapture(type, file),
                type === "id_card_front"
                  ? { front: true }
                  : type === "id_card_back"
                    ? { back: true }
                    : type === "nursing_syndicate_card"
                      ? { nursingSyndicate: true }
                      : { nursingQualification: true },
              )
            }
          />
        </div>
        {uploadError === type ? err(t("proRound2.uploadError")) : missing ? err(required) : null}
      </div>
    );
  };

  const stepKey = `step${step}`;
  // Each section of step 2 shows once the one before it is answered (or after a failed Next).
  const modeAnswered = modeFixed || modeChosen || attempted;
  const showMode = !!workType && !modeFixed;
  const showZones = !!workType && modeAnswered && draft.mode !== "online";
  const showServices =
    !!workType && modeAnswered && (draft.mode === "online" || draft.zones.length > 0 || attempted);
  return (
    <ProviderApplyLayout step={step} saved={saved}>
      <main className="apply-ui apply-wizard" dir={ar ? "rtl" : "ltr"}>
        <div className="apply-wizard-progress">
          <p className="apply-wizard-count">{t("providerApply.wizard.stepLabel", { step })}</p>
          <div
            className="apply-wizard-bar"
            role="progressbar"
            aria-label={t("providerApply.wizard.stepLabel", { step })}
            aria-valuemin={1}
            aria-valuemax={3}
            aria-valuenow={step}
          >
            <span style={{ width: `${(step / 3) * 100}%` }} />
          </div>
          {step > 1 && !busy ? (
            <button
              type="button"
              className="apply-wizard-back"
              onClick={() => goTo((step - 1) as Step)}
            >
              {t("providerApply.wizard.back")}
            </button>
          ) : null}
        </div>
        <h1 className="apply-title">{t(`providerApply.wizard.${stepKey}Title`)}</h1>
        <p className="apply-subtitle">{t(`providerApply.wizard.${stepKey}Hint`)}</p>
        <p className="apply-wizard-saved lg:hidden">
          {t(saved ? "providerApply.wizard.saved" : "providerApply.wizard.saveHint")}
        </p>

        {step === 1 && (
          <div className="apply-wizard-grid">
            <div className="apply-span">
              <TextField
                id="apply-name"
                autoComplete="name"
                aria-invalid={nameMissing ? true : undefined}
                aria-describedby={nameMissing ? "apply-name-error" : undefined}
                label={t("providerApply.wizard.name")}
                value={draft.name}
                disabled={busy}
                onChange={(e) => edit({ name: e.target.value })}
              />
              {nameMissing ? err(t("proRound2.nameRequired"), "apply-name-error") : null}
            </div>
            <div>
              <label className="apply-label" htmlFor="apply-birth-date">
                {t("providerApply.wizard.birthDate")}
              </label>
              <input
                id="apply-birth-date"
                type="date"
                className="apply-input"
                dir="ltr"
                value={draft.birthDate}
                disabled={busy}
                aria-invalid={birthMissing || birthInvalid ? true : undefined}
                onChange={(e) => edit({ birthDate: e.target.value })}
              />
              {birthInvalid
                ? err(t("providerApply.wizard.birthDateInvalid"))
                : birthMissing
                  ? err(t("providerApply.wizard.birthDateRequired"))
                  : null}
            </div>
            <div id="apply-governorate" tabIndex={-1} className={bad(governorateMissing)}>
              <BottomSheetSelect
                label={t("providerApply.wizard.governorate")}
                value={draft.governorate}
                disabled={busy}
                onChange={(governorate) => edit({ governorate })}
                options={governorateOptions(i18n.language)}
              />
              {governorateMissing ? err(t("providerApply.wizard.governorateRequired")) : null}
            </div>
            <div className="apply-span">
              <span className="apply-label">{t("providerApply.wizard.photoLabel")}</span>
              <div id="apply-photo" tabIndex={-1} className={bad(photoMissing)}>
                <IdCaptureCard
                  title={t(
                    draft.hasPhoto
                      ? "providerApply.wizard.photoDone"
                      : "providerApply.wizard.photoTitle",
                  )}
                  captured={draft.hasPhoto}
                  disabled={busy}
                  allowReplace
                  onCapture={(file) =>
                    void upload("photo", () => onPhoto(file), { hasPhoto: true })
                  }
                />
              </div>
              {uploadError === "photo" ? (
                err(t("proRound2.uploadError"))
              ) : photoMissing ? (
                err(t("providerApply.wizard.photoRequired"))
              ) : (
                <p className="apply-hint">{t("providerApply.wizard.photoHint")}</p>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="apply-wizard-stack">
            <div id="apply-work-type" tabIndex={-1}>
              <span className="apply-label">{t("providerApply.wizard.typeLabel")}</span>
              <div
                className="apply-type-cards"
                role="radiogroup"
                aria-label={t("providerApply.wizard.typeLabel")}
              >
                {APPLY_WORK_TYPES.filter((type) => typeOpen || !workType || type === workType).map(
                  (type) => (
                    <button
                      key={type}
                      type="button"
                      role="radio"
                      aria-checked={workType === type}
                      disabled={busy}
                      className={`apply-type-card ${workType === type ? "on" : ""}`}
                      onClick={() => {
                        chooseWorkType(type);
                        setTypeOpen(false);
                      }}
                    >
                      {workType === type ? (
                        <span className="apply-type-check" aria-hidden="true">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      ) : null}
                      <strong>{t(`providerApply.wizard.${WORK_TYPE_KEYS[type][0]}`)}</strong>
                      <span>{t(`providerApply.wizard.${WORK_TYPE_KEYS[type][1]}`)}</span>
                    </button>
                  ),
                )}
              </div>
              {workType && !typeOpen ? (
                <button
                  type="button"
                  className="apply-link"
                  onClick={() => {
                    setTypeOpen(true);
                    setFocusTarget("apply-work-type");
                  }}
                >
                  {t("providerApply.wizard.change")}
                </button>
              ) : null}
              {need("service_required") && !workType
                ? err(t("providerApply.wizard.typeRequired"))
                : null}
              {pendingType ? (
                <div
                  className="apply-type-confirm"
                  role="alertdialog"
                  aria-label={t("providerApply.wizard.typeChangeTitle")}
                >
                  <strong>{t("providerApply.wizard.typeChangeTitle")}</strong>
                  <p>{t("providerApply.wizard.typeChangeBody")}</p>
                  <div>
                    <button type="button" onClick={() => applyWorkType(pendingType)}>
                      {t("providerApply.wizard.typeChangeConfirm")}
                    </button>
                    <button type="button" onClick={() => setPendingType(null)}>
                      {t("providerApply.wizard.typeChangeCancel")}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {showMode ? (
              <div>
                <span className="apply-label">{t("onlineNationwide.workMode")}</span>
                <div
                  className="apply-chips apply-chips-ink"
                  role="radiogroup"
                  aria-label={t("onlineNationwide.workMode")}
                >
                  {(
                    [
                      ["in_person", "onlineNationwide.workModeInPerson"],
                      ["online", "onlineNationwide.workModeOnline"],
                      ["both", "onlineNationwide.workModeBoth"],
                    ] as const
                  ).map(([mode, key]) => (
                    <CheckChip
                      key={mode}
                      selected={draft.mode === mode}
                      disabled={busy}
                      onClick={() => chooseMode(mode)}
                    >
                      {t(key)}
                    </CheckChip>
                  ))}
                </div>
              </div>
            ) : null}

            {showZones ? (
              <div>
                <span className="apply-label">{t("providerApply.wizard.zones")}</span>
                <div
                  id="apply-zones"
                  tabIndex={-1}
                  className={`apply-chips apply-chips-ink ${bad(zonesMissing)}`}
                >
                  {zones.map((zone) => (
                    <CheckChip
                      key={zone.id}
                      selected={draft.zones.includes(zone.id)}
                      disabled={busy}
                      onClick={() =>
                        edit((d) => ({
                          ...d,
                          zones: d.zones.includes(zone.id)
                            ? d.zones.filter((id) => id !== zone.id)
                            : [...d.zones, zone.id],
                        }))
                      }
                    >
                      {ar ? zone.name_ar : zone.name_en}
                    </CheckChip>
                  ))}
                </div>
                {zonesMissing ? err(t("proRound2.zonesRequired")) : null}
                <p className="apply-hint">{t("providerApply.zonesHint")}</p>
              </div>
            ) : null}

            {showServices ? (
              <div id="apply-services" tabIndex={-1} className="apply-wizard-stack">
                {elderCare || workType === "elder_care" ? (
                  <div>
                    <span className="apply-label">{t("providerSetup.elderCareType")}</span>
                    <div id="apply-care-type" tabIndex={-1} className="apply-care-types">
                      {choices.length > 1 ? (
                        choices.map((care) => (
                          <button
                            key={care}
                            type="button"
                            role="radio"
                            aria-checked={draft.careType === care}
                            className={`apply-type-card ${draft.careType === care ? "on" : ""}`}
                            onClick={() =>
                              edit((d) => withCareType(d, care, services, companionRange))
                            }
                          >
                            {draft.careType === care ? (
                              <span className="apply-type-check" aria-hidden="true">
                                <Check size={12} strokeWidth={3} />
                              </span>
                            ) : null}
                            <strong>
                              {t(
                                care === "nurse"
                                  ? "providerApply.wizard.careNurse"
                                  : "providerApply.wizard.careCompanion",
                              )}
                            </strong>
                            <span>
                              {t(
                                care === "nurse"
                                  ? "providerApply.wizard.careNurseHint"
                                  : "providerApply.wizard.careCompanionHint",
                              )}
                            </span>
                          </button>
                        ))
                      ) : (
                        <p className="apply-hint">{t("providerApply.wizard.careNurseOnly")}</p>
                      )}
                    </div>
                    {draft.careType === "companion" ? (
                      <p className="apply-hint" data-testid="apply-companion-no-visit">
                        {t("providerApply.wizard.careCompanionNoVisit")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <span className="apply-label">{t("providerApply.wizard.servicesLabel")}</span>
                {typeServices.length === 0 ? <p>{t("providerApply.noServices")}</p> : null}
                {groupServicesByDoor(typeServices).flatMap(({ services: doorServices }) =>
                  doorServices.map((service) => {
                    const selected = draft.services.includes(service.id);
                    const locked = lockedServices.includes(service.id);
                    const pricedService = priced.find((s) => s.id === service.id) ?? service;
                    return (
                      <div
                        key={service.id}
                        className={`apply-service-card ${selected ? "on" : ""}`}
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={selected}
                          disabled={busy || locked}
                          className="apply-service-toggle"
                          onClick={() => toggleService(service)}
                        >
                          <span>{ar ? service.name_ar : service.name_en}</span>
                          <span className={`apply-checkbox ${selected ? "on" : ""}`}>
                            {selected && <Check size={14} />}
                          </span>
                        </button>
                        {selected &&
                        !needsServicePrice(service) &&
                        service.provider_pricing_allowed === false &&
                        !isTutoringCategorySlug(service.category?.slug) ? (
                          <p className="apply-hint" data-testid="apply-price-famy">
                            {t("proHome.famyPriceNote")}
                          </p>
                        ) : null}
                        {selected && needsServicePrice(service) ? (
                          <PriceStepper
                            min={pricedService.minimum_price ?? null}
                            max={pricedService.maximum_price ?? null}
                            value={draft.prices[service.id] ?? null}
                            onChange={(price) =>
                              edit((d) => ({ ...d, prices: { ...d.prices, [service.id]: price } }))
                            }
                            unitLabel={formatProviderPriceUnit(t, pricedService)}
                            disabled={busy}
                          />
                        ) : null}
                      </div>
                    );
                  }),
                )}
                {need("service_required") && !!workType
                  ? err(t("providerApply.missingServices"))
                  : null}
                {showTeachingSetup ? (
                  <div className={bad(teachingMissing)} id="apply-teaching">
                    <ApplyTeachingSetup
                      providerId={providerId}
                      services={teachingServiceRows}
                      onChanged={onTeachingChanged}
                      onUnsavedDraftChange={(unsaved) => {
                        if (teachingDraftUnsaved) teachingDraftUnsaved.current = unsaved;
                      }}
                    />
                  </div>
                ) : null}
                {teachingMissing ? err(t("pro.onboardingWizard.errors.teaching_required")) : null}
                {babysitting ? (
                  <div
                    id="apply-babysitting"
                    tabIndex={-1}
                    className={`apply-wizard-stack ${bad(babysittingHint)}`}
                  >
                    <span className="apply-label">{t("providerApply.wizard.maxChildren")}</span>
                    <NumberStepper
                      value={draft.maxChildren ?? 1}
                      min={1}
                      max={6}
                      unitLabel={t("providerSetup.children")}
                      onChange={(maxChildren) => edit({ maxChildren })}
                    />
                    <span className="apply-label">{t("providerApply.wizard.childAges")}</span>
                    <div
                      className="apply-chips apply-chips-ink"
                      role="group"
                      aria-label={t("providerApply.wizard.childAges")}
                    >
                      {ageGroupOptions.map((row) => (
                        <CheckChip
                          key={row.code}
                          selected={draft.ageGroups.includes(row.code)}
                          disabled={busy}
                          onClick={() =>
                            edit((d) => ({
                              ...d,
                              maxChildren: d.maxChildren ?? 1,
                              ageGroups: d.ageGroups.includes(row.code)
                                ? d.ageGroups.filter((c) => c !== row.code)
                                : [...d.ageGroups, row.code],
                            }))
                          }
                        >
                          {ar ? row.name_ar : row.name_en}
                        </CheckChip>
                      ))}
                    </div>
                    {babysittingHint ? err(t("providerApply.wizard.babysittingRequired")) : null}
                  </div>
                ) : null}
                {elderCare ? (
                  <div id="apply-gender" tabIndex={-1} className={bad(genderMissing)}>
                    <span className="apply-label">{t("providerApply.wizard.gender")}</span>
                    <div
                      className="apply-chips apply-chips-ink"
                      role="radiogroup"
                      aria-label={t("providerApply.wizard.gender")}
                    >
                      {(["female", "male"] as const).map((gender) => (
                        <CheckChip
                          key={gender}
                          selected={draft.gender === gender}
                          disabled={busy}
                          onClick={() => edit({ gender })}
                        >
                          {t(`pro.onboardingWizard.${gender}`)}
                        </CheckChip>
                      ))}
                    </div>
                    {genderMissing ? err(t("providerApply.wizard.genderRequired")) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {step === 3 && (
          <div className="apply-wizard-stack">
            {docTile(
              "apply-id-front",
              t("providerApply.wizard.idFront"),
              draft.front,
              "id_card_front",
              t("proRound2.frontRequired"),
            )}
            {docTile(
              "apply-id-back",
              t("providerApply.wizard.idBack"),
              draft.back,
              "id_card_back",
              t("proRound2.backRequired"),
            )}
            {needsNursing
              ? APPLY_NURSING_DOCUMENT_TYPES.map((type) =>
                  docTile(
                    `apply-nursing-${type}`,
                    t(
                      `providerApply.wizard.${type === "nursing_syndicate_card" ? "nursingSyndicate" : "nursingQualification"}`,
                    ),
                    type === "nursing_syndicate_card"
                      ? draft.nursingSyndicate
                      : draft.nursingQualification,
                    type,
                    t(
                      `providerApply.readiness.items.${type === "nursing_syndicate_card" ? "nursingSyndicate" : "nursingQualification"}`,
                    ),
                  ),
                )
              : null}
            <p className="apply-note">
              <LockKeyhole size={18} className="shrink-0" />
              {t("providerApply.privacy")}
            </p>
            <label className={`apply-agree ${bad(agreementMissing)}`}>
              <input
                id="apply-agree"
                className="sr-only"
                type="checkbox"
                disabled={busy}
                checked={draft.agreed}
                onChange={(e) => edit({ agreed: e.target.checked })}
              />
              <span className={`apply-checkbox ${draft.agreed ? "on" : ""}`}>
                {draft.agreed && <Check size={14} />}
              </span>
              {t("providerApply.wizard.agreement")}
            </label>
            {agreementMissing ? err(t("proRound2.agreementRequired")) : null}
          </div>
        )}

        {shownMissing.length > 0 ? (
          <section
            className="apply-readiness"
            aria-labelledby="apply-missing-title"
            data-testid="apply-missing"
          >
            <h2 id="apply-missing-title">{t("providerApply.readiness.title")}</h2>
            <ul>
              {shownMissing.map((item) => (
                <li key={item.code} className="missing">
                  <span className="state" aria-hidden="true">
                    <AlertCircle size={13} />
                  </span>
                  <span>{t(serverMissingLabelKey(item.code))}</span>
                  <button type="button" disabled={busy} onClick={() => openServerItem(item)}>
                    {t("providerApply.wizard.complete")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {error ? err(error) : null}

        <div className="apply-wizard-cta">
          <button
            type="button"
            className="apply-primary"
            disabled={busy}
            onClick={() => void advance()}
          >
            {t(
              busy
                ? "providerApply.saving"
                : step === 3
                  ? "providerApply.wizard.submit"
                  : "providerApply.next",
            )}
          </button>
        </div>
      </main>
    </ProviderApplyLayout>
  );
}
