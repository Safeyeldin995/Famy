import { useEffect, useRef, useState, type ReactNode } from "react";
import { I18nManager, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import {
  applyItemStep,
  applyReadinessFor,
  applyStepReady,
  elderCareChoices,
  initialStepperPrice,
  needsServicePrice,
  serviceAllowedForMode,
  servicesForMode,
  withCareTypeRange,
  type ApplyDraft,
  type ApplyService,
  type ApplyWorkMode,
} from "@/lib/provider/applyDraft";
import { governorateOptions, isEgyptGovernorateCode } from "@shared/geo/egyptGovernorates";
import { COMPANION_PRICE_RANGE, selectedIncludesElderCare } from "@shared/provider/applyElderCare";
import { setupDateOfBirth } from "@shared/provider/setupHelpers";
import { groupServicesByDoor } from "@shared/provider/applyServiceDoors";
import { rpcErrorKey } from "@shared/rpcErrorMessage";
import { onboardingMutationErrorMessage } from "@/lib/provider/onboardingErrors";
import type { PickedFile } from "@/lib/provider/documentUpload";
import { localized } from "@/lib/presentation";
import { BottomSheetSelect } from "./BottomSheetSelect";
import { DocumentUploadCard } from "./DocumentUploadCard";
import { ProviderPriceStepper } from "./ProviderPriceStepper";
import { Choices, Field } from "@/ui/Page";
import { DateField } from "@/ui/DateField";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";

type Step = 1 | 2 | 3;
type NursingType = "nursing_syndicate_card" | "nursing_qualification";

const AUTOSAVE_MS = 800;

export function ProviderApplyFlow({
  initial,
  initialStep = 1,
  zones,
  services,
  lockedServices = [],
  onSave,
  onDraftChange,
  onCapture,
  onPhoto,
  frame,
}: {
  initial: ApplyDraft;
  initialStep?: Step;
  zones: { id: string; name_en: string; name_ar: string }[];
  services: ApplyService[];
  lockedServices?: string[];
  /** `autosave` saves the step quietly (no submit, no navigation). */
  onSave: (step: number, draft: ApplyDraft, options?: { autosave?: boolean }) => Promise<void>;
  /** Called after every change so the phone keeps the draft, even when the app is killed. */
  onDraftChange?: (step: number, draft: ApplyDraft) => void;
  onCapture: (
    type: "id_card_front" | "id_card_back" | NursingType,
    file: PickedFile,
  ) => Promise<void>;
  onPhoto: (file: PickedFile) => Promise<void>;
  /** Places the scrolling body and the sticky footer inside the screen. */
  frame: (parts: { body: ReactNode; footer: ReactNode }) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<Step>(initialStep);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const changed = useRef(false);

  const visibleServices = servicesForMode(services, draft.mode);
  const priced = withCareTypeRange(visibleServices, draft);
  const readiness = applyReadinessFor(draft, visibleServices);
  const missingItems = readiness.filter((item) => !item.ok);
  const itemLabel = (id: string) => t(`providerApply.readiness.items.${id}`);
  const stepReady = applyStepReady(step, draft, visibleServices);
  const elderCare = selectedIncludesElderCare(services, draft.services);
  const choices = elderCareChoices();
  const needsNursing = elderCare && draft.careType === "nurse";
  const birthInvalid =
    !!draft.birthDate &&
    !setupDateOfBirth(
      draft.birthDate.slice(0, 4),
      draft.birthDate.slice(5, 7),
      draft.birthDate.slice(8, 10),
    );

  // Autosave: keep a copy on the phone at once, and save a finished step to the server quietly.
  useEffect(() => {
    if (!changed.current) return;
    const timer = setTimeout(() => {
      onDraftChange?.(step, draft);
      if (step < 3 && applyStepReady(step, draft, visibleServices)) {
        onSave(step, draft, { autosave: true })
          .then(() => setSaved(true))
          .catch(() => undefined);
      } else {
        setSaved(true);
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, step]);

  const edit = (patch: Partial<ApplyDraft> | ((d: ApplyDraft) => ApplyDraft)) => {
    changed.current = true;
    setSaved(false);
    setDraft((d) => (typeof patch === "function" ? patch(d) : { ...d, ...patch }));
  };

  const goTo = (target: Step) => {
    changed.current = true;
    setError("");
    setStep(target);
  };

  const advance = async () => {
    if (busy) return;
    setAttempted(true);
    const blocking = missingItems.filter((item) =>
      step === 3 ? true : applyItemStep(item) === step,
    );
    if (blocking.length > 0 || birthInvalid) {
      // Submitting needs the earlier steps too: send the applicant to the first one missing.
      if (step === 3 && blocking[0] && applyItemStep(blocking[0]) !== 3)
        goTo(applyItemStep(blocking[0]));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(step, draft);
      if (step < 3) {
        setAttempted(false);
        goTo((step + 1) as Step);
      }
    } catch (e) {
      const key = rpcErrorKey(e);
      setError(key === "common.somethingWentWrong" ? onboardingMutationErrorMessage(t, e) : t(key));
    } finally {
      setBusy(false);
    }
  };

  const chooseMode = (mode: ApplyWorkMode) =>
    edit((d) => {
      const keep = d.services.filter((id) => {
        if (lockedServices.includes(id)) return true;
        const service = services.find((s) => s.id === id);
        return !service || serviceAllowedForMode(service, mode);
      });
      return { ...d, mode, services: keep };
    });

  const toggleZone = (id: string) =>
    edit((d) => ({
      ...d,
      zones: d.zones.includes(id) ? d.zones.filter((z) => z !== id) : [...d.zones, id],
    }));

  const toggleService = (service: ApplyService) => {
    if (lockedServices.includes(service.id)) return;
    edit((d) => {
      const on = d.services.includes(service.id);
      return {
        ...d,
        services: on ? d.services.filter((id) => id !== service.id) : [...d.services, service.id],
        prices: {
          ...d.prices,
          [service.id]:
            d.prices[service.id] ??
            initialStepperPrice(service.minimum_price ?? null, service.maximum_price ?? null),
        },
      };
    });
  };

  // With the companion option hidden, elder care applicants apply as nurses.
  useEffect(() => {
    if (elderCare && !draft.careType && choices.length === 1) edit({ careType: choices[0] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elderCare, draft.careType]);

  const BackIcon = I18nManager.isRTL ? ChevronRight : ChevronLeft;
  const stepKey = step === 1 ? "step1" : step === 2 ? "step2" : "step3";
  const mark = (picked: boolean) => ({
    backgroundColor: picked ? colors.plum : colors.surface,
    borderColor: picked ? colors.plum : colors.border,
  });

  const missingBox =
    step === 3 && missingItems.length > 0 ? (
      <View
        testID="apply-missing"
        accessibilityRole="summary"
        accessibilityLiveRegion="polite"
        style={{
          backgroundColor: colors.warningTint,
          borderRadius: radius.md,
          padding: space.md,
          gap: space.xs,
        }}
      >
        <Text weight="heavy">
          {t(
            missingItems.length === 1
              ? "providerApply.wizard.missing.one"
              : missingItems.length === 2
                ? "providerApply.wizard.missing.two"
                : "providerApply.wizard.missing.many",
            { count: missingItems.length },
          )}
        </Text>
        {missingItems.map((item) => (
          <Pressable
            key={item.id}
            testID={`apply-missing-${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={itemLabel(item.id)}
            onPress={() => goTo(applyItemStep(item))}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text size="sm" weight="bold" style={{ color: colors.chipPendingFg }}>
              {itemLabel(item.id)}
            </Text>
          </Pressable>
        ))}
      </View>
    ) : null;

  const body = (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <View
          style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
        >
          {step > 1 ? (
            <Pressable
              testID="apply-back"
              accessibilityRole="button"
              accessibilityLabel={t("providerApply.wizard.back")}
              disabled={busy}
              onPress={() => {
                setAttempted(false);
                goTo((step - 1) as Step);
              }}
              style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.xs }}
            >
              <BackIcon size={20} color={colors.plum} />
              <Text weight="heavy">{t("providerApply.wizard.back")}</Text>
            </Pressable>
          ) : (
            <Text weight="heavy">{t("providerApply.wizard.header")}</Text>
          )}
          <Text size="sm" tone="muted" testID="apply-step">
            {t("providerApply.wizard.stepLabel", { step })}
          </Text>
        </View>
        <View
          style={{ flexDirection: "row", gap: 6 }}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: 3, now: step }}
        >
          {[1, 2, 3].map((n) => (
            <View
              key={n}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 3,
                backgroundColor: n <= step ? colors.brand : colors.border,
              }}
            />
          ))}
        </View>
      </View>
      <View>
        <Text size="title" weight="heavy" accessibilityRole="header">
          {t(`providerApply.wizard.${stepKey}Title`)}
        </Text>
        <Text tone="muted" size="sm">
          {t(`providerApply.wizard.${stepKey}Hint`)}
        </Text>
      </View>

      {step === 1 && (
        <>
          <Field
            testID="apply-name"
            label={t("providerApply.wizard.name")}
            value={draft.name}
            onChangeText={(name) => edit({ name })}
            editable={!busy}
            autoComplete="name"
          />
          {attempted && !draft.name.trim() ? (
            <Text tone="danger" size="sm">
              {t("providerApply.missingBasics")}
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }} testID="apply-birth-date">
              <DateField
                label={t("providerApply.wizard.birthDate")}
                value={draft.birthDate}
                onChange={(birthDate) => edit({ birthDate })}
                maximumDate={new Date()}
              />
            </View>
            <View style={{ flex: 1 }} testID="apply-governorate">
              <BottomSheetSelect
                label={t("providerApply.wizard.governorate")}
                value={draft.governorate}
                onChange={(governorate) => edit({ governorate })}
                options={governorateOptions(i18n.language)}
                disabled={busy}
              />
            </View>
          </View>
          {birthInvalid || (attempted && !draft.birthDate) ? (
            <Text tone="danger" size="sm">
              {t(
                birthInvalid
                  ? "providerApply.wizard.birthDateInvalid"
                  : "providerApply.wizard.birthDateRequired",
              )}
            </Text>
          ) : null}
          {attempted && draft.mode !== "in_person" && !isEgyptGovernorateCode(draft.governorate) ? (
            <Text tone="danger" size="sm">
              {t("providerApply.wizard.governorateRequired")}
            </Text>
          ) : null}
          <View style={{ gap: space.sm }}>
            <Text weight="bold">{t("providerApply.wizard.photoLabel")}</Text>
            <DocumentUploadCard
              testID="apply-photo"
              title={t("providerApply.wizard.photoTitle")}
              statusLabel=""
              captured={draft.hasPhoto}
              disabled={busy}
              tile={{
                hint: t("providerApply.wizard.photoHint"),
                doneHint: t("providerApply.wizard.photoDone"),
              }}
              onPick={async (file) => {
                await onPhoto(file);
                edit({ hasPhoto: true });
              }}
            />
            {attempted && !draft.hasPhoto ? (
              <Text tone="danger" size="sm">
                {t("providerApply.wizard.photoRequired")}
              </Text>
            ) : null}
          </View>
        </>
      )}

      {step === 2 && (
        <>
          <Choices
            label={t("onlineNationwide.workMode")}
            value={draft.mode}
            onChange={(v) =>
              chooseMode(v === "online" ? "online" : v === "both" ? "both" : "in_person")
            }
            options={[
              { value: "in_person", label: t("onlineNationwide.workModeInPerson") },
              { value: "online", label: t("onlineNationwide.workModeOnline") },
              { value: "both", label: t("onlineNationwide.workModeBoth") },
            ]}
          />
          {draft.mode !== "online" ? (
            <View style={{ gap: space.sm }} testID="apply-zones">
              <Text weight="bold">{t("providerApply.wizard.zones")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {zones.map((z) => {
                  const selected = draft.zones.includes(z.id);
                  return (
                    <Pressable
                      key={z.id}
                      accessibilityRole="checkbox"
                      accessibilityLabel={localized(z, i18n.language)}
                      accessibilityState={{ checked: selected }}
                      onPress={() => toggleZone(z.id)}
                      style={[
                        {
                          minHeight: 44,
                          paddingHorizontal: space.md,
                          borderRadius: radius.pill,
                          borderWidth: 1,
                          justifyContent: "center",
                        },
                        mark(selected),
                      ]}
                    >
                      <Text
                        weight="bold"
                        size="sm"
                        style={selected ? { color: colors.background } : undefined}
                      >
                        {localized(z, i18n.language)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {attempted && !draft.zones.length ? (
                <Text tone="danger" size="sm">
                  {t("providerApply.missingBasics")}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={{ gap: space.md }} testID="apply-services">
            {groupServicesByDoor(visibleServices).flatMap(({ services: doorServices }) =>
              doorServices.map((service) => {
                const selected = draft.services.includes(service.id);
                const locked = lockedServices.includes(service.id);
                const isElder = selectedIncludesElderCare([service], [service.id]);
                const pricedService = priced.find((s) => s.id === service.id) ?? service;
                return (
                  <View
                    key={service.id}
                    style={{
                      borderRadius: radius.lg,
                      padding: space.md,
                      gap: space.md,
                      backgroundColor: colors.surface,
                      borderWidth: selected ? 2 : 1,
                      borderColor: selected ? colors.brand : colors.border,
                    }}
                  >
                    <Pressable
                      testID={`apply-service-${service.slug ?? service.id}`}
                      accessibilityRole="checkbox"
                      accessibilityLabel={localized(service, i18n.language)}
                      accessibilityState={{ checked: selected, disabled: locked }}
                      onPress={() => toggleService(service)}
                      disabled={busy || locked}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: space.md,
                        minHeight: 44,
                      }}
                    >
                      <Text weight="heavy" style={{ flex: 1 }}>
                        {localized(service, i18n.language)}
                        {locked ? ` (${t("mobilePro.serviceLocked")})` : ""}
                      </Text>
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 8,
                          borderWidth: 1.5,
                          borderColor: selected ? colors.brand : colors.border,
                          backgroundColor: selected ? colors.brand : colors.surface,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {selected ? <Check size={14} color={colors.background} /> : null}
                      </View>
                    </Pressable>
                    {selected && isElder ? (
                      <View style={{ gap: space.sm }} testID="apply-care-type">
                        {choices.length > 1 ? (
                          choices.map((care) => {
                            const picked = draft.careType === care;
                            return (
                              <Pressable
                                key={care}
                                testID={`apply-care-${care}`}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: picked }}
                                accessibilityLabel={t(
                                  care === "nurse"
                                    ? "providerApply.wizard.careNurse"
                                    : "providerApply.wizard.careCompanion",
                                )}
                                onPress={() => edit({ careType: care })}
                                style={{
                                  borderRadius: radius.md,
                                  padding: space.md,
                                  borderWidth: picked ? 2 : 1,
                                  borderColor: picked ? colors.plum : colors.border,
                                  backgroundColor: picked ? colors.surface : colors.surface2,
                                }}
                              >
                                <Text weight="heavy">
                                  {t(
                                    care === "nurse"
                                      ? "providerApply.wizard.careNurse"
                                      : "providerApply.wizard.careCompanion",
                                  )}
                                </Text>
                                <Text size="sm" tone="muted">
                                  {t(
                                    care === "nurse"
                                      ? "providerApply.wizard.careNurseHint"
                                      : "providerApply.wizard.careCompanionHint",
                                  )}
                                </Text>
                              </Pressable>
                            );
                          })
                        ) : (
                          <Text size="sm" tone="muted">
                            {t("providerApply.wizard.careNurseOnly")}
                          </Text>
                        )}
                      </View>
                    ) : null}
                    {selected && needsServicePrice(service) ? (
                      <ProviderPriceStepper
                        min={
                          isElder && draft.careType === "companion" && COMPANION_PRICE_RANGE
                            ? COMPANION_PRICE_RANGE.min
                            : (pricedService.minimum_price ?? null)
                        }
                        max={
                          isElder && draft.careType === "companion" && COMPANION_PRICE_RANGE
                            ? COMPANION_PRICE_RANGE.max
                            : (pricedService.maximum_price ?? null)
                        }
                        value={draft.prices[service.id] ?? null}
                        onChange={(price) =>
                          edit((d) => ({ ...d, prices: { ...d.prices, [service.id]: price } }))
                        }
                        disabled={busy}
                      />
                    ) : null}
                  </View>
                );
              }),
            )}
          </View>
          {attempted && !draft.services.length ? (
            <Text tone="danger" size="sm">
              {t("providerApply.missingServices")}
            </Text>
          ) : null}
        </>
      )}

      {step === 3 && (
        <>
          <DocumentUploadCard
            testID="apply-id-front"
            title={t("providerApply.wizard.idFront")}
            statusLabel=""
            captured={draft.front}
            disabled={busy}
            tile={{
              hint: t("providerApply.wizard.docEmpty"),
              doneHint: t("providerApply.wizard.docDone"),
            }}
            onPick={async (file) => {
              await onCapture("id_card_front", file);
              edit({ front: true });
            }}
          />
          <DocumentUploadCard
            testID="apply-id-back"
            title={t("providerApply.wizard.idBack")}
            statusLabel=""
            captured={draft.back}
            disabled={busy}
            tile={{
              hint: t("providerApply.wizard.docEmpty"),
              doneHint: t("providerApply.wizard.docDone"),
            }}
            onPick={async (file) => {
              await onCapture("id_card_back", file);
              edit({ back: true });
            }}
          />
          {needsNursing
            ? (["nursing_syndicate_card", "nursing_qualification"] as const).map((type) => {
                const done =
                  type === "nursing_syndicate_card"
                    ? draft.nursingSyndicate
                    : draft.nursingQualification;
                return (
                  <DocumentUploadCard
                    key={type}
                    testID={`apply-nursing-${type}`}
                    title={t(
                      type === "nursing_syndicate_card"
                        ? "providerApply.wizard.nursingSyndicate"
                        : "providerApply.wizard.nursingQualification",
                    )}
                    statusLabel=""
                    captured={done}
                    disabled={busy}
                    tile={{
                      hint: t("providerApply.wizard.docEmpty"),
                      doneHint: t("providerApply.wizard.docDone"),
                    }}
                    onPick={async (file) => {
                      await onCapture(type, file);
                      edit(
                        type === "nursing_syndicate_card"
                          ? { nursingSyndicate: true }
                          : { nursingQualification: true },
                      );
                    }}
                  />
                );
              })
            : null}
          {missingBox}
          <Pressable
            testID="apply-agree"
            accessibilityRole="checkbox"
            accessibilityLabel={t("providerApply.wizard.agreement")}
            accessibilityState={{ checked: draft.agreed }}
            onPress={() => edit({ agreed: !draft.agreed })}
            style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start", minHeight: 44 }}
          >
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 8,
                borderWidth: 1.5,
                borderColor: draft.agreed ? colors.brand : colors.border,
                backgroundColor: draft.agreed ? colors.brand : colors.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {draft.agreed ? <Check size={14} color={colors.background} /> : null}
            </View>
            <Text size="sm" style={{ flex: 1 }}>
              {t("providerApply.wizard.agreement")}
            </Text>
          </Pressable>
          <Text tone="muted" size="sm">
            {t("providerApply.cameraNotice")}
          </Text>
        </>
      )}

      {error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );

  const footer = (
    <>
      {step < 3 ? (
        <Text size="sm" tone="muted" style={{ textAlign: "center" }} testID="apply-saved">
          {t(saved ? "providerApply.wizard.saved" : "providerApply.wizard.saveHint")}
        </Text>
      ) : null}
      <Button
        testID="apply-continue"
        label={t(step === 3 ? "providerApply.submit" : "providerApply.next")}
        loading={busy}
        appearDisabled={step === 3 ? missingItems.length > 0 : !stepReady}
        onPress={() => void advance()}
      />
    </>
  );

  return <>{frame({ body, footer })}</>;
}
