import "./providerJourney.css";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Baby, BookOpen, Check, LockKeyhole, Sun } from "lucide-react";
import { StepHeader } from "@/components/famio/StepHeader";
import { StickyCta } from "@/components/famio/StickyCta";
import { TextField } from "@/components/famio/TextField";
import { CheckChip } from "@/components/famio/CheckChip";
import { ServiceCard } from "@/components/famio/ServiceCard";
import { PriceStepper, initialStepperPrice } from "@/components/famio/PriceStepper";
import { IdCaptureCard } from "@/components/famio/IdCaptureCard";
import { ApplyDocumentChecklist } from "@/components/provider/ApplyDocumentChecklist";
import {
  buildApplyDocumentChecklist,
  type RequirementFulfillmentRow,
  type ServiceRequirementRow,
  type ProviderDocumentRow,
} from "@/lib/provider/applyDocumentChecklist";
import { hasSelectedServicePrices, needsServicePrice } from "@/lib/provider/priceOptions";
import { isFixedPackage, servicePriceUnit } from "@/lib/pricing/servicePackages";
import { applyServiceSubtitle } from "@/lib/provider/applyServiceSubtitle";
import { groupServicesByDoor, serviceDoor } from "@/lib/provider/applyServiceDoors";
import { BottomSheetSelect } from "@/components/famio/BottomSheetSelect";
import { governorateOptions, isEgyptGovernorateCode } from "@/lib/geo/egyptGovernorates";
import {
  applyBasicsReady,
  serviceAllowedForMode,
  servicesForMode,
  type ApplyWorkMode,
} from "@/lib/provider/applyWorkMode";
import {
  APPLY_NURSING_DOCUMENT_TYPES,
  applyIdentityStepReady,
  selectedIncludesElderCare,
  type ApplyNursingDocumentType,
} from "@/lib/provider/applyElderCare";

export type ApplyService = {
  id: string;
  slug?: string | null;
  name_en: string;
  name_ar: string;
  category?: { slug?: string | null; online_allowed?: boolean | null } | null;
  online_allowed?: boolean | null;
  provider_pricing_allowed?: boolean | null;
  minimum_price?: number | null;
  maximum_price?: number | null;
  pricing_model?: string | null;
  duration_min?: number | null;
  fixed_start_time?: string | null;
};
export type ApplyDraft = {
  name: string;
  /** How the provider will work; online only needs no service zone. */
  mode: ApplyWorkMode;
  /** Governorate of residence (code); required when working online. */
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
export function applyStepReady(step: number, draft: ApplyDraft, services: ApplyService[]) {
  if (step === 1) return applyBasicsReady(draft);
  if (step === 2)
    return (
      draft.services.length > 0 && hasSelectedServicePrices(services, draft.services, draft.prices)
    );
  return applyIdentityStepReady(draft, services, draft.services);
}
export function ProviderApplyFlow({
  initial,
  initialStep = 1,
  zones,
  services,
  lockedServices = [],
  documents = [],
  requirements = [],
  fulfillments = [],
  changesRequested = false,
  onSave,
  onCapture,
}: {
  initial: ApplyDraft;
  initialStep?: 1 | 2 | 3;
  zones: { id: string; name_en: string; name_ar: string }[];
  services: ApplyService[];
  lockedServices?: string[];
  documents?: ProviderDocumentRow[];
  requirements?: ServiceRequirementRow[];
  fulfillments?: RequirementFulfillmentRow[];
  changesRequested?: boolean;
  onSave: (step: number, draft: ApplyDraft) => Promise<void>;
  onCapture: (
    type: "id_card_front" | "id_card_back" | ApplyNursingDocumentType,
    file: File,
  ) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<number>(initialStep);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [captureError, setCaptureError] = useState<string | null>(null);
  const ar = i18n.language.startsWith("ar");
  const visibleServices = servicesForMode(services, draft.mode);
  const ready = applyStepReady(step, draft, visibleServices);
  const chooseMode = (mode: ApplyWorkMode) =>
    setDraft((d) => ({
      ...d,
      mode,
      // Online only: drop at-home-only services picked earlier (approved ones stay).
      services: d.services.filter((id) => {
        if (lockedServices.includes(id)) return true;
        const service = services.find((s) => s.id === id);
        return !service || serviceAllowedForMode(service, mode);
      }),
    }));
  const needsElderCareNursing = selectedIncludesElderCare(services, draft.services);
  const checklist = buildApplyDocumentChecklist({
    selectedServiceIds: draft.services,
    services,
    requirements,
    documents,
    fulfillments,
    captured: {
      front: draft.front,
      back: draft.back,
      nursingSyndicate: draft.nursingSyndicate,
      nursingQualification: draft.nursingQualification,
    },
    changesRequested,
  });
  const advance = async () => {
    if (busy) return;
    setAttempted(true);
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      await onSave(step, draft);
      if (step < 3) {
        setAttempted(false);
        setStep(step + 1);
      }
    } catch {
      setError(t("providerApply.saveError"));
    } finally {
      setBusy(false);
    }
  };
  const capture = async (
    type: "id_card_front" | "id_card_back" | ApplyNursingDocumentType,
    file: File,
  ) => {
    setBusy(true);
    setCaptureError(null);
    try {
      await onCapture(type, file);
      setError("");
      setDraft((d) => {
        if (type === "id_card_front") return { ...d, front: true };
        if (type === "id_card_back") return { ...d, back: true };
        if (type === "nursing_syndicate_card") return { ...d, nursingSyndicate: true };
        return { ...d, nursingQualification: true };
      });
    } catch {
      setCaptureError(type);
    } finally {
      setBusy(false);
    }
  };
  const toggleService = (service: ApplyService) =>
    setDraft((d) => ({
      ...d,
      services: d.services.includes(service.id)
        ? d.services.filter((id) => id !== service.id)
        : [...d.services, service.id],
      prices: {
        ...d.prices,
        [service.id]:
          d.prices[service.id] ??
          initialStepperPrice(service.minimum_price ?? null, service.maximum_price ?? null),
      },
    }));
  return (
    <main className="apply-ui apply-screen provider-journey-apply" dir={ar ? "rtl" : "ltr"}>
      <StepHeader
        step={step}
        onBack={
          step > 1 && !busy
            ? () => {
                setError("");
                setAttempted(false);
                setStep(step - 1);
              }
            : undefined
        }
      />
      <div className="apply-content">
        <h1 className="apply-title">
          {t(`providerApply.${step === 1 ? "welcome" : step === 2 ? "services" : "identity"}`)}
        </h1>
        <p className="apply-subtitle">
          {t(
            `providerApply.${step === 1 ? "welcomeHint" : step === 2 ? "servicesHint" : "identityHint"}`,
          )}
        </p>
        {step === 1 && (
          <>
            <TextField
              autoComplete="name"
              aria-invalid={attempted && !draft.name.trim() ? true : undefined}
              aria-describedby={attempted && !draft.name.trim() ? "apply-name-error" : undefined}
              label={t("providerApply.name")}
              value={draft.name}
              disabled={busy}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            />
            {attempted && !draft.name.trim() && (
              <p id="apply-name-error" className="text-pro-12 text-coral">
                {t("proRound2.nameRequired")}
              </p>
            )}
            <div>
              <span className="apply-label">{t("onlineNationwide.workMode")}</span>
              <div
                className="apply-chips"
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
            {draft.mode !== "in_person" && (
              <div>
                <p className="mb-2 text-pro-12 text-muted-foreground">
                  {t("onlineNationwide.workModeOnlineHint")}
                </p>
                <BottomSheetSelect
                  label={t("onlineNationwide.governorate")}
                  value={draft.governorate}
                  disabled={busy}
                  onChange={(governorate) => setDraft((d) => ({ ...d, governorate }))}
                  options={governorateOptions(i18n.language)}
                />
                {attempted && !isEgyptGovernorateCode(draft.governorate) && (
                  <p className="text-pro-12 text-coral">
                    {t("onlineNationwide.governorateRequired")}
                  </p>
                )}
              </div>
            )}
            {draft.mode !== "online" && (
              <div>
                <span className="apply-label">{t("providerApply.zones")}</span>
                <div className="apply-chips">
                  {zones.map((zone) => (
                    <CheckChip
                      key={zone.id}
                      selected={draft.zones.includes(zone.id)}
                      disabled={busy}
                      onClick={() =>
                        setDraft((d) => ({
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
                {attempted && draft.zones.length === 0 && (
                  <p className="text-pro-12 text-coral">{t("proRound2.zonesRequired")}</p>
                )}
                <p className="mt-2 text-pro-12 text-muted-foreground">
                  {t("providerApply.zonesHint")}
                </p>
              </div>
            )}
          </>
        )}
        {step === 2 && (
          <>
            {attempted && !ready && (
              <p className="text-pro-12 text-coral">{t("proRound2.servicesRequired")}</p>
            )}
            {visibleServices.length === 0 && <p>{t("providerApply.noServices")}</p>}
            {visibleServices.length > 0 && (
              <p className="text-pro-12 text-muted-foreground">{t("providerApply.doorsHint")}</p>
            )}
            {draft.mode === "online" && (
              <p className="text-pro-12 leading-relaxed text-muted-foreground">
                {t("providerApply.musicInPersonOnly")}
              </p>
            )}
            {groupServicesByDoor(visibleServices).map(({ door, services: doorServices }) => (
              <section key={door} className="grid gap-3" aria-labelledby={`apply-door-${door}`}>
                <h2 id={`apply-door-${door}`} className="apply-label !mb-0">
                  {t(`providerApply.doors.${door}`)}
                </h2>
                {door === "languages" ? (
                  <p className="text-pro-12 leading-relaxed text-muted-foreground">
                    {t("languages.tutorGuideline")}
                  </p>
                ) : null}
                {doorServices.map((service) => {
                  const tutoring = serviceDoor(service) !== "babysitting";
                  const fixed = isFixedPackage(service);
                  const unit = servicePriceUnit(service);
                  const unitText = tutoring
                    ? t("pricePicker.sessionUnit")
                    : t(unit.key, unit.values);
                  return (
                    <ServiceCard
                      key={service.id}
                      title={ar ? service.name_ar : service.name_en}
                      subtitle={applyServiceSubtitle(service, t)}
                      selected={draft.services.includes(service.id)}
                      disabled={busy || lockedServices.includes(service.id)}
                      onClick={() => toggleService(service)}
                      icon={
                        tutoring ? (
                          <BookOpen size={22} />
                        ) : fixed ? (
                          <Sun size={22} />
                        ) : (
                          <Baby size={22} />
                        )
                      }
                    >
                      {tutoring ? (
                        <p className="text-xs text-muted-foreground">
                          {t("providerApply.teachingLater")}
                        </p>
                      ) : needsServicePrice(service) ? (
                        <PriceStepper
                          min={service.minimum_price ?? null}
                          max={service.maximum_price ?? null}
                          value={draft.prices[service.id] ?? null}
                          onChange={(price) =>
                            setDraft((d) => ({
                              ...d,
                              prices: { ...d.prices, [service.id]: price },
                            }))
                          }
                          unitLabel={unitText}
                          disabled={busy}
                        />
                      ) : null}
                    </ServiceCard>
                  );
                })}
              </section>
            ))}
          </>
        )}
        {step === 3 && (
          <>
            <ApplyDocumentChecklist items={checklist} />
            <IdCaptureCard
              title={t("providerApply.front")}
              captured={draft.front}
              disabled={busy}
              onCapture={(file) => void capture("id_card_front", file)}
            />
            {(captureError === "id_card_front" || (attempted && !draft.front)) && (
              <p
                role={captureError === "id_card_front" ? "alert" : undefined}
                className="text-pro-12 text-coral"
              >
                {t(
                  captureError === "id_card_front"
                    ? "proRound2.uploadError"
                    : "proRound2.frontRequired",
                )}
              </p>
            )}
            <IdCaptureCard
              title={t("providerApply.back")}
              captured={draft.back}
              disabled={busy}
              onCapture={(file) => void capture("id_card_back", file)}
            />
            {needsElderCareNursing
              ? APPLY_NURSING_DOCUMENT_TYPES.map((type) => (
                  <IdCaptureCard
                    key={type}
                    title={t(`providerDocuments.${type}`)}
                    captured={
                      type === "nursing_syndicate_card"
                        ? draft.nursingSyndicate
                        : draft.nursingQualification
                    }
                    disabled={busy}
                    onCapture={(file) => void capture(type, file)}
                  />
                ))
              : null}
            {(captureError === "id_card_back" || (attempted && !draft.back)) && (
              <p
                role={captureError === "id_card_back" ? "alert" : undefined}
                className="text-pro-12 text-coral"
              >
                {t(
                  captureError === "id_card_back"
                    ? "proRound2.uploadError"
                    : "proRound2.backRequired",
                )}
              </p>
            )}
            <p className="apply-note">
              <LockKeyhole size={18} className="shrink-0" />
              {t("providerApply.privacy")}
            </p>
            <p className="apply-note">{t("providerApply.cameraNotice")}</p>
            <label className="apply-agree">
              <input
                className="sr-only"
                type="checkbox"
                disabled={busy}
                checked={draft.agreed}
                onChange={(e) => setDraft((d) => ({ ...d, agreed: e.target.checked }))}
              />
              <span className={`apply-checkbox ${draft.agreed ? "on" : ""}`}>
                {draft.agreed && <Check size={14} />}
              </span>
              {t("providerApply.agreement")}
            </label>
            {attempted && !draft.agreed && (
              <p className="text-pro-12 text-coral">{t("proRound2.agreementRequired")}</p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-coral">
            {error}
          </p>
        )}
      </div>
      <StickyCta
        disabled={busy}
        onClick={() => void advance()}
        hint={
          attempted && !ready
            ? t(
                `providerApply.${step === 1 ? "missingBasics" : step === 2 ? "missingServices" : "missingIdentity"}`,
              )
            : undefined
        }
      >
        {t(
          busy
            ? "providerApply.saving"
            : step === 3
              ? "providerApply.submit"
              : "providerApply.next",
        )}
      </StickyCta>
    </main>
  );
}
