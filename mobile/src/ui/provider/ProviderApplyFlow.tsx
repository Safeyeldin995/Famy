import { useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Baby, BookOpen, Check, Sun } from "lucide-react-native";
import {
  applyStepReady,
  initialStepperPrice,
  needsServicePrice,
  serviceAllowedForMode,
  servicesForMode,
  type ApplyDraft,
  type ApplyService,
  type ApplyWorkMode,
} from "@/lib/provider/applyDraft";
import { governorateOptions, isEgyptGovernorateCode } from "@shared/geo/egyptGovernorates";
import { BottomSheetSelect } from "./BottomSheetSelect";
import { localized } from "@/lib/presentation";
import { DocumentUploadCard } from "./DocumentUploadCard";
import { ProviderPriceStepper } from "./ProviderPriceStepper";
import { proCard } from "./cards";
import { Choices, Field, ui } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, selectionControl, space } from "@/ui/theme";
import type { PickedFile } from "@/lib/provider/documentUpload";
import { ApplyDocumentChecklist } from "./ApplyDocumentChecklist";
import {
  buildApplyDocumentChecklist,
  type ProviderDocumentRow,
  type RequirementFulfillmentRow,
  type ServiceRequirementRow,
} from "@shared/provider/applyDocumentChecklist";
import { onboardingMutationErrorMessage } from "@/lib/provider/onboardingErrors";
import { buildApplyReadiness } from "@shared/provider/applyReadiness";
import { rpcErrorKey } from "@shared/rpcErrorMessage";
import { groupServicesByDoor, serviceDoor } from "@shared/provider/applyServiceDoors";
import {
  APPLY_NURSING_DOCUMENT_TYPES,
  selectedIncludesElderCare,
  type ApplyNursingDocumentType,
} from "@shared/provider/applyElderCare";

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
    file: PickedFile,
  ) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const visibleServices = servicesForMode(services, draft.mode);
  const ready = applyStepReady(step, draft, visibleServices);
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

  const readiness = buildApplyReadiness(draft, visibleServices);
  const missingItems = readiness.filter((item) => !item.ok);
  const itemLabel = (id: string) => t(`providerApply.readiness.items.${id}`);
  const fixItem = (target: { step: 1 | 2 | 3 }) => {
    setAttempted(true);
    setError("");
    setStep(target.step);
  };

  const advance = async () => {
    if (busy) return;
    setAttempted(true);
    const onThisStep = missingItems.filter((item) => item.step === step);
    // Submitting also needs the earlier steps: send the applicant there once this step is complete.
    const blocking = step === 3 && onThisStep.length === 0 ? missingItems : onThisStep;
    if (!ready || blocking.length > 0) {
      if (blocking[0]) fixItem(blocking[0]);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(step, draft);
      if (step < 3) {
        setAttempted(false);
        setStep((step + 1) as 1 | 2 | 3);
      }
    } catch (e) {
      const key = rpcErrorKey(e);
      setError(key === "common.somethingWentWrong" ? onboardingMutationErrorMessage(t, e) : t(key));
    } finally {
      setBusy(false);
    }
  };

  const chooseMode = (mode: ApplyWorkMode) =>
    setDraft((d) => {
      // Online only: drop at-home-only services the provider picked earlier
      // (approved ones stay; the server keeps them).
      const keep = d.services.filter((id) => {
        if (lockedServices.includes(id)) return true;
        const service = services.find((s) => s.id === id);
        return !service || serviceAllowedForMode(service, mode);
      });
      return { ...d, mode, services: keep };
    });

  const toggleZone = (id: string) =>
    setDraft((d) => ({
      ...d,
      zones: d.zones.includes(id) ? d.zones.filter((z) => z !== id) : [...d.zones, id],
    }));

  const toggleService = (service: ApplyService) => {
    if (lockedServices.includes(service.id)) return;
    setDraft((d) => {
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

  return (
    <View style={{ gap: space.lg }}>
      {step > 1 ? (
        <Button
          variant="ghost"
          label={t("common.back")}
          disabled={busy}
          onPress={() => {
            setError("");
            setAttempted(false);
            setStep((step - 1) as 1 | 2 | 3);
          }}
        />
      ) : null}
      <View style={{ gap: space.sm }}>
        <Text size="sm" tone="muted" weight="bold">
          {t("providerApply.step", { step })}
        </Text>
        <View
          style={{ flexDirection: "row", gap: space.xs }}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: 3, now: step }}
        >
          {[1, 2, 3].map((n) => (
            <View
              key={n}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 2,
                backgroundColor: n <= step ? colors.brand : colors.border,
              }}
            />
          ))}
        </View>
      </View>
      <Text size="title" weight="heavy">
        {t(`providerApply.${step === 1 ? "welcome" : step === 2 ? "services" : "identity"}`)}
      </Text>
      <Text tone="muted">
        {t(
          `providerApply.${step === 1 ? "welcomeHint" : step === 2 ? "servicesHint" : "identityHint"}`,
        )}
      </Text>

      {step === 1 && (
        <>
          <Field
            label={t("providerApply.name")}
            value={draft.name}
            onChangeText={(name) => setDraft((d) => ({ ...d, name }))}
            editable={!busy}
          />
          {attempted && !draft.name.trim() ? (
            <Text tone="danger" size="sm">
              {t("providerApply.missingBasics")}
            </Text>
          ) : null}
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
          {draft.mode !== "in_person" ? (
            <>
              <Text size="sm" tone="muted">
                {t("onlineNationwide.workModeOnlineHint")}
              </Text>
              <BottomSheetSelect
                label={t("onlineNationwide.governorate")}
                value={draft.governorate}
                onChange={(governorate) => setDraft((d) => ({ ...d, governorate }))}
                options={governorateOptions(i18n.language)}
                disabled={busy}
              />
              {attempted && !isEgyptGovernorateCode(draft.governorate) ? (
                <Text tone="danger" size="sm">
                  {t("onlineNationwide.governorateRequired")}
                </Text>
              ) : null}
            </>
          ) : null}
          {draft.mode !== "online" ? (
            <>
              <Text weight="bold">{t("providerApply.zones")}</Text>
              <View style={ui.wrap}>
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
                        ui.choice,
                        selected && {
                          backgroundColor: colors.brandTint,
                          borderColor: colors.brand,
                        },
                      ]}
                    >
                      <Text tone={selected ? "brand" : "default"} weight="bold">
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
            </>
          ) : null}
        </>
      )}

      {step === 2 && (
        <>
          {visibleServices.length ? (
            <Text size="sm" tone="muted">
              {t("providerApply.doorsHint")}
            </Text>
          ) : null}
          {draft.mode === "online" ? (
            <Text size="sm" tone="muted">
              {t("providerApply.musicInPersonOnly")}
            </Text>
          ) : null}
          {groupServicesByDoor(visibleServices).map(({ door, services: doorServices }) => (
            <View key={door} style={{ gap: space.md }}>
              <Text weight="heavy" accessibilityRole="header">
                {t(`providerApply.doors.${door}`)}
              </Text>
              {door === "languages" ? (
                <Text tone="muted" size="sm">
                  {t("languages.tutorGuideline")}
                </Text>
              ) : null}
              {doorServices.map((service) => {
                const selected = draft.services.includes(service.id);
                const locked = lockedServices.includes(service.id);
                const teaching = serviceDoor(service) !== "babysitting";
                const Icon = teaching
                  ? BookOpen
                  : service.category?.slug === "babysitting"
                    ? Baby
                    : Sun;
                return (
                  <View
                    key={service.id}
                    style={[proCard.card, selected && selectionControl.selected]}
                  >
                    <Pressable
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
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: selected ? colors.brandTint : colors.surface2,
                        }}
                      >
                        <Icon size={22} color={selected ? colors.brand : colors.muted} />
                      </View>
                      <Text weight="heavy" style={{ flex: 1 }}>
                        {localized(service, i18n.language)}
                        {locked ? ` (${t("mobilePro.serviceLocked")})` : ""}
                      </Text>
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 8,
                          borderWidth: 2,
                          borderColor: selected ? colors.brand : colors.border,
                          backgroundColor: selected ? colors.brandTint : colors.surface,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {selected ? <Check size={14} color={colors.brand} /> : null}
                      </View>
                    </Pressable>
                    {selected && teaching ? (
                      <Text size="xs" tone="muted">
                        {t("providerApply.teachingLater")}
                      </Text>
                    ) : null}
                    {selected && needsServicePrice(service) ? (
                      <ProviderPriceStepper
                        min={service.minimum_price ?? null}
                        max={service.maximum_price ?? null}
                        value={draft.prices[service.id] ?? null}
                        onChange={(price) =>
                          setDraft((d) => ({
                            ...d,
                            prices: { ...d.prices, [service.id]: price },
                          }))
                        }
                        disabled={busy}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
          {attempted && !draft.services.length ? (
            <Text tone="danger" size="sm">
              {t("providerApply.missingServices")}
            </Text>
          ) : null}
        </>
      )}

      {step === 3 && (
        <>
          <View
            style={[
              proCard.card,
              { gap: space.sm },
              missingItems.length === 0 && { backgroundColor: colors.successTint },
            ]}
            accessibilityRole="summary"
          >
            <Text weight="heavy">{t("providerApply.readiness.title")}</Text>
            <Text size="sm" tone="muted">
              {t(
                missingItems.length === 0
                  ? "providerApply.readiness.done"
                  : "providerApply.readiness.lead",
              )}
            </Text>
            {readiness.map((item) => (
              <View
                key={item.id}
                style={{ flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 }}
              >
                <Text style={{ flex: 1 }}>{itemLabel(item.id)}</Text>
                {item.ok ? (
                  <Text size="sm" tone="muted">
                    {t("providerApply.readiness.done_item")}
                  </Text>
                ) : (
                  <Button
                    variant="ghost"
                    label={t("providerApply.readiness.fix")}
                    accessibilityLabel={`${t("providerApply.readiness.fix")}: ${itemLabel(item.id)}`}
                    disabled={busy}
                    onPress={() => fixItem(item)}
                  />
                )}
              </View>
            ))}
          </View>
          <ApplyDocumentChecklist
            items={checklist.filter((item) => item.kind !== "identity" || item.highlight)}
          />
          <DocumentUploadCard
            title={t("providerDocuments.id_card_front")}
            statusLabel={t(`providerDocuments.${draft.front ? "pending" : "missing"}`)}
            captured={draft.front}
            disabled={busy}
            onPick={async (file) => {
              await onCapture("id_card_front", file);
              setDraft((d) => ({ ...d, front: true }));
            }}
          />
          <DocumentUploadCard
            title={t("providerDocuments.id_card_back")}
            statusLabel={t(`providerDocuments.${draft.back ? "pending" : "missing"}`)}
            captured={draft.back}
            disabled={busy}
            onPick={async (file) => {
              await onCapture("id_card_back", file);
              setDraft((d) => ({ ...d, back: true }));
            }}
          />
          {needsElderCareNursing
            ? APPLY_NURSING_DOCUMENT_TYPES.map((type) => (
                <DocumentUploadCard
                  key={type}
                  title={t(`providerDocuments.${type}`)}
                  statusLabel={t(
                    `providerDocuments.${
                      (
                        type === "nursing_syndicate_card"
                          ? draft.nursingSyndicate
                          : draft.nursingQualification
                      )
                        ? "pending"
                        : "missing"
                    }`,
                  )}
                  captured={
                    type === "nursing_syndicate_card"
                      ? draft.nursingSyndicate
                      : draft.nursingQualification
                  }
                  disabled={busy}
                  onPick={async (file) => {
                    await onCapture(type, file);
                    setDraft((d) => ({
                      ...d,
                      ...(type === "nursing_syndicate_card"
                        ? { nursingSyndicate: true }
                        : { nursingQualification: true }),
                    }));
                  }}
                />
              ))
            : null}
          <Text tone="muted" size="sm">
            {t("providerApply.cameraNotice")}
          </Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={t("providerApply.agreement")}
            accessibilityState={{ checked: draft.agreed }}
            onPress={() => setDraft((d) => ({ ...d, agreed: !d.agreed }))}
            style={[proCard.card, { flexDirection: "row", gap: space.md, alignItems: "center" }]}
          >
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 6,
                borderWidth: 2,
                borderColor: draft.agreed ? colors.brand : colors.border,
                backgroundColor: draft.agreed ? colors.brand : "transparent",
              }}
            />
            <Text style={{ flex: 1 }}>{t("providerApply.agreement")}</Text>
          </Pressable>
        </>
      )}

      {error ? <Text tone="danger">{error}</Text> : null}
      {step === 3 && attempted && missingItems.length > 0 ? (
        <Text tone="danger" size="sm">
          {t("providerApply.readiness.submitMissing", {
            items: missingItems
              .map((item) => itemLabel(item.id))
              .join(t("providerApply.readiness.separator")),
          })}
        </Text>
      ) : null}
      <Button
        label={t(step === 3 ? "providerApply.submit" : "providerApply.continue")}
        loading={busy}
        disabled={!ready && attempted && step !== 3}
        appearDisabled={step === 3 && missingItems.length > 0}
        onPress={() => void advance()}
      />
    </View>
  );
}
