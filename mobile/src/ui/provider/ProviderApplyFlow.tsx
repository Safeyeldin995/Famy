import {
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
} from "react";
import { AccessibilityInfo, Alert, I18nManager, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  Baby,
  Check,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  HeartHandshake,
} from "lucide-react-native";
import {
  elderCareChoices,
  initialStepperPrice,
  needsServicePrice,
  serviceAllowedForMode,
  servicesForMode,
  servicesForCareType,
  withCareType,
  withCareTypeRange,
  withoutNurseOnlyServices,
  type ApplyDraft,
  type ApplyService,
  type ApplyWorkMode,
} from "@/lib/provider/applyDraft";
import { governorateOptions } from "@shared/geo/egyptGovernorates";
import { selectedIncludesElderCare } from "@shared/provider/applyElderCare";
import { setupDateOfBirth } from "@shared/provider/setupHelpers";
import {
  APPLY_WORK_TYPES,
  inferApplyWorkType,
  modeForWorkType,
  servicesForWorkType,
  workTypeFixesMode,
  type ApplyWorkType,
} from "@shared/provider/applyWorkType";
import { groupServicesByDoor } from "@shared/provider/applyServiceDoors";
import { rpcErrorKey, rpcErrorParams } from "@shared/rpcErrorMessage";
import { onboardingMutationErrorMessage } from "@/lib/provider/onboardingErrors";
import {
  applyBlockingItems,
  applyShownItems,
  readMissingCodes,
  serverMissingItems,
  serverMissingLabelKey,
  type ServerMissingItem,
} from "@shared/provider/applyServerMissing";
import type { PickedFile } from "@/lib/provider/documentUpload";
import { localized } from "@/lib/presentation";
import { BottomSheetSelect } from "./BottomSheetSelect";
import { DocumentUploadCard } from "./DocumentUploadCard";
import { formatProviderPriceUnit } from "@shared/pricing/providerPriceUnit";
import {
  ApplyTeachingSetup,
  applyTeachingServiceRows,
} from "./ApplyTeachingSetup";
import { ProviderPriceStepper } from "./ProviderPriceStepper";
import { Choices, Field } from "@/ui/Page";
import { DateField } from "@/ui/DateField";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, selectionControl, space } from "@/ui/theme";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";

type Step = 1 | 2 | 3;
type NursingType = "nursing_syndicate_card" | "nursing_qualification";

const AUTOSAVE_MS = 800;

const WORK_TYPE_UI: Record<
  ApplyWorkType,
  { Icon: typeof Baby; title: string; hint: string; testID: string }
> = {
  babysitting: {
    Icon: Baby,
    title: "providerApply.wizard.typeBabysitting",
    hint: "providerApply.wizard.typeBabysittingHint",
    testID: "apply-type-babysitting",
  },
  elder_care: {
    Icon: HeartHandshake,
    title: "providerApply.wizard.typeElderCare",
    hint: "providerApply.wizard.typeElderCareHint",
    testID: "apply-type-elder-care",
  },
  teacher: {
    Icon: GraduationCap,
    title: "providerApply.wizard.typeTeacher",
    hint: "providerApply.wizard.typeTeacherHint",
    testID: "apply-type-teacher",
  },
};

export function ProviderApplyFlow({
  initial,
  initialStep = 1,
  zones,
  services,
  lockedServices = [],
  companionRange = null,
  companionRangeStatus = "ready",
  ageGroupOptions = [],
  onRetryCompanionRange,
  initialMissing = [],
  loadMissing,
  onSave,
  onDraftChange,
  onCapture,
  onPhoto,
  frame,
  providerId,
  teachingDraftUnsaved,
  onTeachingChanged,
}: {
  initial: ApplyDraft;
  initialStep?: Step;
  zones: { id: string; name_en: string; name_ar: string }[];
  services: ApplyService[];
  lockedServices?: string[];
  /** Server companion hourly range; null hides the companion option. */
  companionRange?: { min: number; max: number } | null;
  /** While the range loads, or fails, a companion price cannot be picked. */
  companionRangeStatus?: "ready" | "loading" | "error";
  /** Child age groups (child_age_groups), asked when babysitting is chosen. */
  ageGroupOptions?: { code: string; name_ar: string; name_en: string }[];
  onRetryCompanionRange?: () => void;
  /** The server's missing list when the wizard opened (provider_onboarding_submittable). */
  initialMissing?: string[];
  /** Reads the server's missing list again; called after each save. */
  loadMissing: () => Promise<string[]>;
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
  frame: (parts: {
    body: ReactNode;
    footer: ReactNode;
    scrollRef: RefObject<KeyboardAwareScrollViewRef | null>;
  }) => ReactNode;
  providerId?: string;
  teachingDraftUnsaved?: MutableRefObject<boolean>;
  onTeachingChanged?: () => void;
}) {
  const { t, i18n } = useTranslation();
  // A companion never carries the home nursing visit, also from a draft kept on this device.
  const [draft, setDraft] = useState(() => withoutNurseOnlyServices(initial, services));
  const [step, setStep] = useState<Step>(initialStep);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What the server still misses (provider_onboarding_requirements). The server is the only
  // source of readiness: no client copy of the rules (shared with the web wizard).
  const [server, setServer] = useState<{ items: ServerMissingItem[]; draft: ApplyDraft }>(() => ({
    items: serverMissingItems(initialMissing),
    draft: initial,
  }));
  const listShown = useRef(false);
  const [saved, setSaved] = useState(false);
  const [workType, setWorkType] = useState<ApplyWorkType | null>(() =>
    inferApplyWorkType(services, initial.services),
  );
  // One question at a time: the work type collapses to the chosen card; each next section shows
  // after the one before it is answered (or after a failed Next, so the missing list can jump to it).
  const [reopenTypes, setReopenTypes] = useState(false);
  const [modeAnswered, setModeAnswered] = useState(
    () => !!inferApplyWorkType(services, initial.services),
  );
  const [zonesSeen, setZonesSeen] = useState(initial.zones.length > 0);
  const scrollRef = useRef<KeyboardAwareScrollViewRef | null>(null);
  const firstTypeCard = useRef<ComponentRef<typeof View> | null>(null);
  const sectionY = useRef<Record<string, number>>({});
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
  const teachingMissing = need("teaching_required");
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

  // Autosave: keep a copy on the phone at once; save a finished step to the server quietly after
  // a pause. Saves run one at a time, and Next cancels the pending one and waits for the running one.
  useEffect(() => {
    if (!changed.current) return;
    onDraftChange?.(step, draft);
    if (busy) return;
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
    } else {
      setSaved(true);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, step]);

  // After a quiet save or an upload, read the server list again while it is on screen.
  async function refreshMissing(savedDraft: ApplyDraft) {
    if (!listShown.current) return;
    setServer({ items: serverMissingItems(await loadMissing()), draft: savedDraft });
  }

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

  // An upload is saved on the server at once: read the server list again.
  const uploaded = (patch: Partial<ApplyDraft>) => {
    edit(patch);
    void refreshMissing({ ...draft, ...patch }).catch(() => undefined);
  };

  const goTo = (target: Step) => {
    changed.current = true;
    setError("");
    setStep(target);
  };

  const scrollToAnchor = (key: string) => {
    setTimeout(() => {
      const y = key === "top" ? 0 : (sectionY.current[key] ?? 0);
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 180);
  };
  const openServerItem = (item: ServerMissingItem) => {
    setAttempted(true);
    if (item.step !== step) goTo(item.step);
    scrollToAnchor(item.anchor);
  };

  const advance = async () => {
    if (busy) return;
    setAttempted(true);
    if (step === 2 && teachingDraftUnsaved?.current) {
      setError(t("pro.onboardingWizard.errors.teaching_unsaved"));
      scrollToAnchor("apply-teaching");
      return;
    }
    if (birthInvalid) {
      scrollToAnchor("top");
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
        key === "common.somethingWentWrong"
          ? onboardingMutationErrorMessage(t, e)
          : t(key, rpcErrorParams(e)),
      );
    } finally {
      setBusy(false);
    }
  };

  const chooseMode = (mode: ApplyWorkMode) => {
    setModeAnswered(true);
    edit((d) => {
      const keep = d.services.filter((id) => {
        if (lockedServices.includes(id)) return true;
        const service = services.find((s) => s.id === id);
        return !service || serviceAllowedForMode(service, mode);
      });
      return { ...d, mode, services: keep };
    });
  };

  const applyWorkType = (type: ApplyWorkType) => {
    setWorkType(type);
    setReopenTypes(false);
    setModeAnswered(false);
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
    if (!workType || !hasPicked) {
      applyWorkType(type);
      return;
    }
    Alert.alert(
      t("providerApply.wizard.typeChangeTitle"),
      t("providerApply.wizard.typeChangeBody"),
      [
        { text: t("providerApply.wizard.typeChangeCancel"), style: "cancel" },
        {
          text: t("providerApply.wizard.typeChangeConfirm"),
          style: "destructive",
          onPress: () => applyWorkType(type),
        },
      ],
    );
  };

  const toggleZone = (id: string) => {
    setZonesSeen(true);
    edit((d) => ({
      ...d,
      zones: d.zones.includes(id) ? d.zones.filter((z) => z !== id) : [...d.zones, id],
    }));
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

  // With the companion option hidden, elder care applicants apply as nurses.
  useEffect(() => {
    if (elderCare && !draft.careType && choices.length === 1)
      edit((d) => withCareType(d, choices[0], services, companionRange));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elderCare, draft.careType]);

  const BackIcon = I18nManager.isRTL ? ChevronRight : ChevronLeft;
  const stepKey = step === 1 ? "step1" : step === 2 ? "step2" : "step3";
  // Light pink tint, 2px pink border, dark ink text. Never an ink-filled selected state.
  const mark = (picked: boolean) =>
    picked
      ? selectionControl.selected
      : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 2 };

  // Hourly companion prices follow the server range; overnight keeps the service range.
  const companionHourly = (isElder: boolean, slug: string | null | undefined) =>
    isElder && draft.careType === "companion" && slug !== "elderly-overnight-assistance";

  const showModeQuestion = !!workType && !modeFixed;
  const modeDone = modeFixed || modeAnswered || attempted;
  const showZones = !!workType && modeDone && draft.mode !== "online";
  const showServices =
    !!workType && modeDone && (draft.mode === "online" || zonesSeen || attempted);
  const showTypeCards = !workType || reopenTypes;
  const anchor = (key: string) => ({
    onLayout: (e: { nativeEvent: { layout: { y: number } } }) => {
      sectionY.current[key] = e.nativeEvent.layout.y;
    },
  });
  const body = (
    <View style={{ gap: space.lg, paddingBottom: space.xl }}>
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
              style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.xs }}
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
          {need("legal_name_required") ? (
            <Text tone="danger" size="sm">
              {t("providerApply.missingBasics")}
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }} testID="apply-birth-date">
              <DateField
                label={t("providerApply.wizard.birthDate")}
                value={draft.birthDate}
                displayValue={draft.birthDate.split("-").reverse().join("/")}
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
          {birthInvalid || need("personal_details_incomplete") ? (
            <Text tone="danger" size="sm">
              {t(
                birthInvalid
                  ? "providerApply.wizard.birthDateInvalid"
                  : "providerApply.wizard.birthDateRequired",
              )}
            </Text>
          ) : null}
          {need("governorate_required") ? (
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
                uploaded({ hasPhoto: true });
              }}
            />
            {need("profile_photo_required") ? (
              <Text tone="danger" size="sm">
                {t("providerApply.wizard.photoRequired")}
              </Text>
            ) : null}
          </View>
        </>
      )}

      {step === 2 && (
        <>
          <View
            style={{ gap: space.sm }}
            testID="apply-type"
            accessibilityRole="radiogroup"
            {...anchor("type")}
          >
            <Text weight="bold" size="md">
              {t("providerApply.wizard.typeLabel")}
            </Text>
            {APPLY_WORK_TYPES.filter((type) => showTypeCards || type === workType).map((type) => {
              const ui = WORK_TYPE_UI[type];
              const picked = workType === type;
              return (
                <Pressable
                  key={type}
                  ref={type === APPLY_WORK_TYPES[0] ? firstTypeCard : undefined}
                  testID={ui.testID}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: picked }}
                  accessibilityLabel={t(ui.title)}
                  disabled={busy}
                  onPress={() => {
                    if (picked) setReopenTypes(false);
                    else chooseWorkType(type);
                  }}
                  style={[
                    {
                      flexDirection: "row",
                      alignItems: "center",
                      gap: space.md,
                      minHeight: 72,
                      borderRadius: radius.lg,
                      padding: space.md,
                    },
                    mark(picked),
                  ]}
                >
                  <ui.Icon size={32} color={picked ? colors.brand : colors.plum} />
                  <View style={{ flex: 1 }}>
                    <Text weight="heavy" size="md">
                      {t(ui.title)}
                    </Text>
                    <Text tone="muted">{t(ui.hint)}</Text>
                  </View>
                  {picked ? <Check size={22} color={colors.brand} /> : null}
                </Pressable>
              );
            })}
            {workType && !reopenTypes ? (
              <Pressable
                testID="apply-type-change"
                accessibilityRole="button"
                accessibilityLabel={t("providerApply.wizard.change")}
                onPress={() => {
                  setReopenTypes(true);
                  scrollToAnchor("type");
                  // The button is gone now: a screen reader continues from the first card.
                  setTimeout(() => {
                    if (firstTypeCard.current)
                      AccessibilityInfo.sendAccessibilityEvent(firstTypeCard.current, "focus");
                  }, 180);
                }}
                style={{ minHeight: 48, justifyContent: "center", alignSelf: "flex-start" }}
              >
                <Text weight="heavy" tone="brand" size="md">
                  {t("providerApply.wizard.change")}
                </Text>
              </Pressable>
            ) : null}
            {need("service_required") && !workType ? (
              <Text tone="danger">{t("providerApply.missingServices")}</Text>
            ) : null}
          </View>
          {showModeQuestion ? (
            <View style={{ gap: space.sm }} testID="apply-mode" {...anchor("mode")}>
              <Text weight="bold" size="md">
                {t("onlineNationwide.workMode")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {(
                  [
                    ["in_person", "onlineNationwide.workModeInPerson"],
                    ["online", "onlineNationwide.workModeOnline"],
                    ["both", "onlineNationwide.workModeBoth"],
                  ] as const
                ).map(([value, key]) => {
                  const picked = modeAnswered && draft.mode === value;
                  return (
                    <Pressable
                      key={value}
                      testID={`apply-mode-${value}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: picked }}
                      accessibilityLabel={t(key)}
                      onPress={() => chooseMode(value)}
                      style={[
                        {
                          minHeight: 48,
                          paddingHorizontal: space.lg,
                          borderRadius: radius.pill,
                          justifyContent: "center",
                          flexDirection: "row",
                          alignItems: "center",
                          gap: space.xs,
                        },
                        mark(picked),
                      ]}
                    >
                      <Text weight="bold" size="md">
                        {t(key)}
                      </Text>
                      {picked ? <Check size={18} color={colors.brand} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          {showZones ? (
            <View style={{ gap: space.sm }} testID="apply-zones" {...anchor("zones")}>
              <Text weight="bold" size="md">
                {t("providerApply.wizard.zones")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {zones.map((z) => {
                  const selected = draft.zones.includes(z.id);
                  return (
                    <Pressable
                      key={z.id}
                      testID={`apply-zone-${z.id}`}
                      accessibilityRole="checkbox"
                      accessibilityLabel={localized(z, i18n.language)}
                      accessibilityState={{ checked: selected }}
                      onPress={() => toggleZone(z.id)}
                      style={[
                        {
                          minHeight: 48,
                          paddingHorizontal: space.md,
                          borderRadius: radius.pill,
                          justifyContent: "center",
                          flexDirection: "row",
                          alignItems: "center",
                          gap: space.xs,
                        },
                        mark(selected),
                      ]}
                    >
                      <Text weight="bold" size="md">
                        {localized(z, i18n.language)}
                      </Text>
                      {selected ? <Check size={18} color={colors.brand} /> : null}
                    </Pressable>
                  );
                })}
              </View>
              {need("zone_required") ? (
                <Text tone="danger">{t("providerApply.missingBasics")}</Text>
              ) : null}
            </View>
          ) : null}
          {showServices ? (
            <View style={{ gap: space.md }} testID="apply-services" {...anchor("services")}>
              {elderCare || workType === "elder_care" ? (
                <View style={{ gap: space.sm }} testID="apply-care-type">
                  <Text weight="bold">{t("providerSetup.elderCareType")}</Text>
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
                          onPress={() =>
                            edit((d) => withCareType(d, care, services, companionRange))
                          }
                          style={{
                            borderRadius: radius.md,
                            padding: space.md,
                            ...mark(picked),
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
                  {draft.careType === "companion" ? (
                    <Text size="sm" tone="muted" testID="apply-companion-no-visit">
                      {t("providerApply.wizard.careCompanionNoVisit")}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {groupServicesByDoor(typeServices).flatMap(({ services: doorServices }) =>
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
                        ...mark(selected),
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
                          minHeight: 48,
                        }}
                      >
                        <Text weight="heavy" size="md" style={{ flex: 1 }}>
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
                            backgroundColor: colors.surface,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {selected ? <Check size={16} color={colors.brand} /> : null}
                        </View>
                      </Pressable>
                      {selected && needsServicePrice(service) ? (
                        companionHourly(isElder, service.slug) && !companionRange ? (
                          companionRangeStatus === "error" ? (
                            <View style={{ gap: space.sm }} testID="apply-companion-range-error">
                              <Text tone="danger" size="sm">
                                {t("common.somethingWentWrong")}
                              </Text>
                              {onRetryCompanionRange ? (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={t("common.retry")}
                                  onPress={onRetryCompanionRange}
                                  style={{ minHeight: 44, justifyContent: "center" }}
                                >
                                  <Text weight="bold" tone="brand">
                                    {t("common.retry")}
                                  </Text>
                                </Pressable>
                              ) : null}
                            </View>
                          ) : (
                            <Text tone="muted" size="sm" testID="apply-companion-range-loading">
                              {t("common.loading")}
                            </Text>
                          )
                        ) : (
                          <ProviderPriceStepper
                            min={pricedService.minimum_price ?? null}
                            max={pricedService.maximum_price ?? null}
                            value={draft.prices[service.id] ?? null}
                            onChange={(price) =>
                              edit((d) => ({ ...d, prices: { ...d.prices, [service.id]: price } }))
                            }
                            unitLabel={formatProviderPriceUnit(t, pricedService)}
                            disabled={busy}
                          />
                        )
                      ) : null}
                    </View>
                  );
                }),
              )}
            </View>
          ) : null}
          {need("service_required") && showServices ? (
            <Text tone="danger" size="sm">
              {t("providerApply.missingServices")}
            </Text>
          ) : null}
          {showTeachingSetup ? (
            <View testID="apply-teaching" style={{ gap: space.sm }} {...anchor("apply-teaching")}>
              <ApplyTeachingSetup
                providerId={providerId!}
                services={teachingServiceRows}
                onChanged={() => {
                  void refreshMissing(draft).catch(() => undefined);
                  onTeachingChanged?.();
                }}
                onUnsavedDraftChange={(unsaved) => {
                  if (teachingDraftUnsaved) teachingDraftUnsaved.current = unsaved;
                }}
              />
              {teachingMissing ? (
                <Text tone="danger" size="sm">
                  {t("pro.onboardingWizard.errors.teaching_required")}
                </Text>
              ) : null}
            </View>
          ) : null}
          {babysitting ? (
            <View style={{ gap: space.sm }} testID="apply-babysitting">
              <BottomSheetSelect
                label={t("providerApply.wizard.maxChildren")}
                value={String(draft.maxChildren ?? 1)}
                options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }))}
                onChange={(value) => edit({ maxChildren: Number(value) })}
              />
              <Text weight="bold">{t("providerApply.wizard.childAges")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {ageGroupOptions.map((g) => {
                  const picked = draft.ageGroups.includes(g.code);
                  return (
                    <Button
                      key={g.code}
                      testID={`apply-age-${g.code}`}
                      variant={picked ? "primary" : "secondary"}
                      label={i18n.language === "ar" ? g.name_ar : g.name_en}
                      onPress={() =>
                        edit((d) => ({
                          ...d,
                          maxChildren: d.maxChildren ?? 1,
                          ageGroups: picked
                            ? d.ageGroups.filter((c) => c !== g.code)
                            : [...d.ageGroups, g.code],
                        }))
                      }
                    />
                  );
                })}
              </View>
              {need("babysitting_details_required") ? (
                <Text tone="danger" size="sm">
                  {t("providerApply.wizard.babysittingRequired")}
                </Text>
              ) : null}
            </View>
          ) : null}
          {elderCare ? (
            <View style={{ gap: space.sm }} testID="apply-gender">
              <Choices
                label={t("providerApply.wizard.gender")}
                value={draft.gender}
                onChange={(gender) => edit({ gender })}
                options={[
                  { value: "female", label: t("pro.onboardingWizard.female") },
                  { value: "male", label: t("pro.onboardingWizard.male") },
                ]}
              />
              {need("gender_required") ? (
                <Text tone="danger" size="sm">
                  {t("providerApply.wizard.genderRequired")}
                </Text>
              ) : null}
            </View>
          ) : null}
        </>
      )}

      {step === 3 && (
        <>
          <View {...anchor("idFront")}>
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
                uploaded({ front: true });
              }}
            />
          </View>
          <View {...anchor("idBack")}>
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
                uploaded({ back: true });
              }}
            />
          </View>
          {needsNursing
            ? (["nursing_syndicate_card", "nursing_qualification"] as const).map((type) => {
                const done =
                  type === "nursing_syndicate_card"
                    ? draft.nursingSyndicate
                    : draft.nursingQualification;
                return (
                  <View key={type} {...anchor("nursing")}>
                    <DocumentUploadCard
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
                        uploaded(
                          type === "nursing_syndicate_card"
                            ? { nursingSyndicate: true }
                            : { nursingQualification: true },
                        );
                      }}
                    />
                  </View>
                );
              })
            : null}
          <Pressable
            testID="apply-agree"
            accessibilityRole="checkbox"
            accessibilityLabel={t("providerApply.wizard.agreement")}
            accessibilityState={{ checked: draft.agreed }}
            onPress={() => edit({ agreed: !draft.agreed })}
            onLayout={(e) => {
              sectionY.current.agreement = e.nativeEvent.layout.y;
            }}
            style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start", minHeight: 48 }}
          >
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 8,
                borderWidth: 2,
                borderColor: draft.agreed ? colors.brand : colors.border,
                backgroundColor: draft.agreed ? colors.brandTint : colors.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {draft.agreed ? <Check size={16} color={colors.brand} /> : null}
            </View>
            <Text style={{ flex: 1 }}>{t("providerApply.wizard.agreement")}</Text>
          </Pressable>
          <Text tone="muted">{t("providerApply.cameraNotice")}</Text>
        </>
      )}

      {shownMissing.length > 0 ? (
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
          <Text weight="heavy" size="md">
            {t("providerApply.wizard.missingCount", { count: shownMissing.length })}
          </Text>
          {shownMissing.map((item) => (
            <Pressable
              key={item.code}
              testID={`apply-missing-${item.code}`}
              accessibilityRole="button"
              accessibilityLabel={[
                t(serverMissingLabelKey(item.code)),
                t("providerApply.wizard.complete"),
              ].join(" - ")}
              onPress={() => openServerItem(item)}
              style={{
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: space.md,
              }}
            >
              <Text style={{ flex: 1 }}>{t(serverMissingLabelKey(item.code))}</Text>
              <Text weight="heavy" tone="brand">
                {t("providerApply.wizard.complete")}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );

  // Solid bar with a top border; the page adds the safe-area inset under it.
  const footer = (
    <View
      style={{
        marginHorizontal: -space.lg,
        marginTop: -space.md,
        paddingHorizontal: space.lg,
        paddingTop: space.md,
        gap: space.sm,
        backgroundColor: colors.surface,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      {step < 3 ? (
        <Text tone="muted" style={{ textAlign: "center" }} testID="apply-saved">
          {t(saved ? "providerApply.wizard.saved" : "providerApply.wizard.saveHint")}
        </Text>
      ) : null}
      <Button
        testID="apply-continue"
        label={t(step === 3 ? "providerApply.submit" : "providerApply.next")}
        loading={busy}
        onPress={() => void advance()}
      />
    </View>
  );

  return <>{frame({ body, footer, scrollRef })}</>;
}
