import { hasAnswer, readFailed } from "@shared/query/readPolicy";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { groupTeachingRows, teachingLevelDiff } from "@shared/tutoring/teachingGroups";
import { teachingGroupSaveErrorKey } from "@shared/tutoring/teachingUpsertErrors";
import { allowedDurationsForSubject } from "@shared/tutoring/teachingCapabilities";
import { teachingLevelsForServiceAndCurriculum } from "@shared/tutoring/teachingLevelFilters";
import {
  isTeachingCurriculumNa,
  serviceRequiresTeachingCurriculum,
  TEACHING_CURRICULUM_NA_CODE,
  isLessonServiceSlug,
} from "@shared/tutoring/lessonServices";
import { joinUiParts, uiListSeparator } from "@shared/format/uiJoin";
import { LessonIllustration } from "@/ui/lessons/LessonIllustration";
import { LessonSubjectChips } from "@/ui/lessons/LessonSubjectChips";
import { isPriceInRange } from "@shared/provider/priceOptions";
import {
  useMyTeachingCapabilities,
  useRemoveTeachingCapability,
  useSaveTeachingGroup,
  useTeachingCurricula,
  useTeachingLevels,
  useTeachingSubjects,
  useTeachingSubjectServices,
  useTeachingServiceLevels,
  useSetTeachingAudience,
} from "@/lib/provider/teachingQueries";
import { isLearnerAudience, type LearnerAudience } from "@shared/tutoring/lessonServices";
import {
  confirmedTeachingAudience,
  isLanguageSubjectCode,
} from "@shared/tutoring/teachingAudience";
import { TeachingAudiencePicker } from "./TeachingAudiencePicker";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { space } from "@/ui/theme";
import { BottomSheetSelect } from "./BottomSheetSelect";
import { formatProviderPriceUnit } from "@shared/pricing/providerPriceUnit";
import { ProviderPriceStepper } from "./ProviderPriceStepper";
import { proCard } from "./cards";
import type { DemandPrefill } from "@shared/provider/tutorDemandInsights";
import { teachingSetupPrefill } from "@shared/provider/teachingSetupPrefill";
import { teachingMissingChoice } from "@shared/tutoring/teachingEditorState";

type Named = { id: string; code?: string | null; name_ar: string; name_en: string };
type SubjectRow = { id: string; code: string; name_ar: string; name_en: string };
type TeachingService = Named & {
  slug?: string | null;
  minimum_price?: number | null;
  maximum_price?: number | null;
  allowed_session_durations?: number[] | null;
};
type TeachingRow = {
  id: string;
  provider_id: string;
  service_id: string;
  subject_id: string;
  curriculum_id: string;
  level_id: string;
  session_duration_min: number;
  session_price: number;
  status: string;
  learner_audience?: string | null;
  learner_audience_confirmed?: boolean | null;
};

/** «بتدرس لمين؟» for one saved language: kids, adults or both (saved right away). */
function AudienceChoices({ serviceId, subjectId, audience, confirmed }: {
  serviceId: string;
  subjectId: string;
  audience: string | null | undefined;
  /** false = still on the silent default (issue 632): nothing shown as chosen. */
  confirmed?: boolean;
}) {
  const { t } = useTranslation();
  const set = useSetTeachingAudience();
  const current: LearnerAudience | null =
    confirmed === false ? null : isLearnerAudience(audience) ? audience : "all";
  const shown = set.isPending && set.variables ? set.variables.audience : current;
  return (
    <View style={{ gap: space.xs }}>
      <TeachingAudiencePicker
        value={shown}
        disabled={set.isPending}
        onChange={(value) => {
          if (value === current) return;
          set.mutate({ serviceId, subjectId, audience: value });
        }}
      />
      {set.isError ? (
        <Text tone="danger" size="sm">
          {t("languages.audienceSaveError")}
        </Text>
      ) : null}
    </View>
  );
}

type TeachingDraftSnapshot = {
  serviceId: string;
  subjectId: string;
  curriculumId: string;
  levelIds: string[];
  duration: number;
  price: number | null;
};

export function TeachingGroupsSetup({
  providerId,
  services: offeredServices,
  initial,
  variant = "screen",
  draftStorageKey,
  onUnsavedDraftChange,
  onSaved,
}: {
  providerId: string;
  services: TeachingService[];
  /** Prefill from «الطلبة بيدوروا على إيه» (service / subject / curriculum / level ids). */
  initial?: DemandPrefill;
  variant?: "screen" | "embedded";
  draftStorageKey?: string;
  onUnsavedDraftChange?: (unsaved: boolean) => void;
  /** Apply wizard: stay on step after save. */
  onSaved?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  const name = (row: { name_ar?: string; name_en?: string }) =>
    ar ? (row.name_ar ?? row.name_en ?? "") : (row.name_en ?? row.name_ar ?? "");
  const rowsQ = useMyTeachingCapabilities(providerId);
  const subjectsQ = useTeachingSubjects();
  const curriculaQ = useTeachingCurricula();
  const levelsQ = useTeachingLevels();
  const linksQ = useTeachingSubjectServices();
  const serviceLevelsQ = useTeachingServiceLevels();
  // Only services with linked teaching subjects, whatever category they sit in.
  const services = linksQ.data
    ? offeredServices.filter((row) =>
        (linksQ.data as { service_id: string }[]).some((link) => link.service_id === row.id),
      )
    : offeredServices;
  const saveGroup = useSaveTeachingGroup();
  const removeGroup = useRemoveTeachingCapability();
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState("");
  const [curriculumId, setCurriculumId] = useState("");
  const [levelIds, setLevelIds] = useState<string[]>([]);
  const [duration, setDuration] = useState(60);
  const [price, setPrice] = useState<number | null>(null);
  // issue 632: «بتدرس لمين؟» for a language — a required choice, never a silent default.
  const [audience, setAudience] = useState<LearnerAudience | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draftReady, setDraftReady] = useState(!draftStorageKey);
  const restoredDraft = useRef<TeachingDraftSnapshot | null>(null);

  const queries = [rowsQ, subjectsQ, curriculaQ, levelsQ, linksQ, serviceLevelsQ];
  const allReady = queries.every(hasAnswer);
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !allReady || !initial?.service) return;
    prefilled.current = true;
    const start = teachingSetupPrefill(initial, {
      services,
      subjects: (subjectsQ.data ?? []) as { id: string }[],
      curricula: (curriculaQ.data ?? []) as { id: string; code: string }[],
      links: (linksQ.data ?? []) as { subject_id: string; service_id: string }[],
      rows: (rowsQ.data ?? []) as TeachingRow[],
    });
    if (!start) return;
    setServiceId(start.serviceId);
    setSubjectId(start.subjectId);
    setCurriculumId(start.curriculumId);
    setLevelIds(start.levelIds);
    if (start.durationMin) setDuration(start.durationMin);
    if (start.price != null) setPrice(start.price);
  }, [allReady, initial, services, subjectsQ.data, curriculaQ.data, linksQ.data, rowsQ.data]);
  useEffect(() => {
    if (!draftStorageKey || restoredDraft.current) return;
    let live = true;
    void AsyncStorage.getItem(draftStorageKey)
      .then((raw) => {
        if (!live) return;
        try {
          restoredDraft.current = raw ? (JSON.parse(raw) as TeachingDraftSnapshot) : null;
        } catch {
          restoredDraft.current = null;
        }
        const d = restoredDraft.current;
        if (d?.serviceId) setServiceId(d.serviceId);
        if (d?.subjectId) setSubjectId(d.subjectId);
        if (d?.curriculumId) setCurriculumId(d.curriculumId);
        if (Array.isArray(d?.levelIds)) setLevelIds(d.levelIds);
        if (d?.duration) setDuration(d.duration);
        if (d?.price != null) setPrice(d.price);
      })
      .finally(() => {
        if (live) setDraftReady(true);
      });
    return () => {
      live = false;
    };
  }, [draftStorageKey]);
  if (queries.some((query) => query.isLoading) || !draftReady) {
    return <Text>{t("common.loading")}</Text>;
  }
  if (queries.some(readFailed))
    return <Text tone="danger">{t("providerApply.saveError")}</Text>;

  const rows = (rowsQ.data ?? []) as TeachingRow[];
  const subjects = (subjectsQ.data ?? []) as Named[];
  const curricula = (curriculaQ.data ?? []) as Named[];
  const levels = (levelsQ.data ?? []) as Named[];
  const links = (linksQ.data ?? []) as { subject_id: string; service_id: string }[];
  const service = services.find((row) => row.id === serviceId);
  const requiresCurriculum = serviceRequiresTeachingCurriculum(service?.slug);
  const naCurriculumId =
    curricula.find((row) => row.code === TEACHING_CURRICULUM_NA_CODE)?.id ?? "";
  const effectiveCurriculumId = requiresCurriculum ? curriculumId : naCurriculumId;
  const subject = subjects.find((row) => row.id === subjectId);
  const curriculum = curricula.find((row) => row.id === effectiveCurriculumId);
  const serviceLevels = (serviceLevelsQ.data ?? []) as { service_id: string; level_id: string }[];
  const saved = rows.filter(
    (row) =>
      row.service_id === serviceId &&
      row.subject_id === subjectId &&
      row.curriculum_id === effectiveCurriculumId,
  );
  const diff = teachingLevelDiff(saved, levelIds);
  const chosen = [...new Set([...levelIds, ...diff.lockedApproved.map((row) => row.level_id)])];
  const groups = groupTeachingRows(rows);
  const availableSubjects = subjects.filter((row) =>
    links.some((link) => link.service_id === serviceId && link.subject_id === row.id),
  );
  const availableLevels = teachingLevelsForServiceAndCurriculum(
    serviceId,
    curriculum?.code,
    levels,
    serviceLevels,
  );
  const selectableCurricula = curricula.filter((row) => !isTeachingCurriculumNa(row.code));
  const durations = allowedDurationsForSubject(
    (subject as Named & { max_session_duration_min?: number })?.max_session_duration_min ?? 120,
    service?.allowed_session_durations ?? [60, 90, 120, 180],
  );
  const locked = saved.some((row) => row.status === "approved") ? saved[0] : undefined;
  const effectiveDuration =
    locked?.session_duration_min ??
    (durations.some((value) => value === duration) ? duration : durations[0]);
  const effectivePrice = locked?.session_price ?? price;
  const isLanguage = isLanguageSubjectCode(subject?.code);
  const effectiveAudience = isLanguage
    ? (audience ?? confirmedTeachingAudience(rows, serviceId, subjectId))
    : null;
  const missingChoice =
    teachingMissingChoice(
      subjectId,
      effectiveCurriculumId,
      chosen,
      isPriceInRange(effectivePrice, service?.minimum_price ?? null, service?.maximum_price ?? null),
      requiresCurriculum,
    ) ?? (isLanguage && !effectiveAudience ? "audience" : null);
  const valid =
    (!isLanguage || !!effectiveAudience) &&
    !!service &&
    !!subjectId &&
    !!effectiveCurriculumId &&
    chosen.length > 0 &&
    !!effectiveDuration &&
    isPriceInRange(effectivePrice, service.minimum_price ?? null, service.maximum_price ?? null);

  useEffect(() => {
    if (!draftStorageKey) return;
    void AsyncStorage.setItem(
      draftStorageKey,
      JSON.stringify({
        serviceId,
        subjectId,
        curriculumId,
        levelIds,
        duration,
        price,
      } satisfies TeachingDraftSnapshot),
    ).catch(() => undefined);
  }, [draftStorageKey, serviceId, subjectId, curriculumId, levelIds, duration, price]);

  useEffect(() => {
    if (!onUnsavedDraftChange) return;
    if (!subjectId) {
      onUnsavedDraftChange(false);
      return;
    }
    onUnsavedDraftChange(!!missingChoice);
  }, [onUnsavedDraftChange, subjectId, missingChoice]);

  const resetChoice = () => {
    setAudience(null);
    setSubjectId("");
    setCurriculumId("");
    setLevelIds([]);
    setPrice(null);
    setError("");
  };
  const save = async () => {
    if (!valid || effectivePrice == null) return;
    setBusy(true);
    setError("");
    try {
      await saveGroup.mutateAsync({
        serviceId,
        subjectId,
        curriculumId: effectiveCurriculumId,
        levelIds: chosen,
        sessionDurationMin: effectiveDuration,
        sessionPrice: effectivePrice,
        ...(isLanguage && effectiveAudience ? { learnerAudience: effectiveAudience } : {}),
      });
      resetChoice();
      if (draftStorageKey) void AsyncStorage.removeItem(draftStorageKey).catch(() => undefined);
      if (variant === "embedded") onSaved?.();
      else router.back();
    } catch (e) {
      setError(t(teachingGroupSaveErrorKey(e, "providerApply.saveError")));
    } finally {
      setBusy(false);
    }
  };

  const embedded = variant === "embedded";
  return (
    <View style={{ gap: space.lg }}>
      {!embedded ? <Text tone="muted">{t("providerSetup.hints.subjects")}</Text> : null}
      {groups.map((group) => {
        const first = group.first;
        const subjectName = subjects.find((row) => row.id === first.subject_id);
        const curriculumName = curricula.find((row) => row.id === first.curriculum_id);
        const removable = teachingLevelDiff(group.rows, []).removable.map((row) => row.id);
        return (
          <View key={group.key} style={[proCard.card, { gap: space.sm }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              {subjectName?.code ? (
                <LessonIllustration
                  subjectCode={subjectName.code}
                  accessibilityLabel={subjectName ? name(subjectName) : ""}
                  width={40}
                  height={40}
                />
              ) : null}
              <Text weight="bold" style={{ flex: 1 }}>
              {subjectName ? name(subjectName) : ""}
              {curriculumName && !isTeachingCurriculumNa(curriculumName.code)
                ? `${uiListSeparator(i18n.language)}${name(curriculumName)}`
                : ""}
              </Text>
            </View>
            <Text tone="muted" size="sm">
              {group.rows
                .map((row) => {
                  const level = levels.find((entry) => entry.id === row.level_id);
                  return level ? name(level) : "";
                })
                .join(uiListSeparator(i18n.language))}
              {uiListSeparator(i18n.language)}
              {first.session_price} {t("pricePicker.sessionUnit")}
            </Text>
            {subjectName?.code?.startsWith("lang_") ? (
              <AudienceChoices
                serviceId={first.service_id}
                subjectId={first.subject_id}
                audience={first.learner_audience}
                confirmed={
                  group.rows.some((row) => row.learner_audience_confirmed === true)
                    ? true
                    : group.rows.some((row) => row.learner_audience_confirmed === false)
                      ? false
                      : undefined
                }
              />
            ) : null}
            <Text tone="muted" size="sm">
              {[...new Set(group.rows.map((row) => row.status))]
                .map((status) => t(`providerSetup.status.${status}`))
                .join(uiListSeparator(i18n.language))}
            </Text>
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Button
                variant="secondary"
                label={t("common.edit")}
                onPress={() => {
                  setAudience(null);
                  setServiceId(first.service_id);
                  setSubjectId(first.subject_id);
                  setCurriculumId(first.curriculum_id);
                  setLevelIds(group.rows.map((row) => row.level_id));
                  setDuration(first.session_duration_min);
                  setPrice(first.session_price);
                }}
              />
              {removable.length > 0 && (
                <Button
                  variant="secondary"
                  label={t("providerClarity.removeSubject")}
                  onPress={() => {
                    setBusy(true);
                    void removeGroup
                      .mutateAsync(removable)
                      .catch(() => setError(t("providerApply.saveError")))
                      .finally(() => setBusy(false));
                  }}
                />
              )}
            </View>
          </View>
        );
      })}
      <Text weight="bold">
        {t(groups.length === 0 ? "providerSetup.addSubject" : "providerSetup.addSubjectGroup")}
      </Text>
      {!services.length && <Text tone="muted">{t("providerSetup.noTeachingServices")}</Text>}
      <BottomSheetSelect
        label={t("teaching.service")}
        value={serviceId}
        options={services.map((row) => ({ value: row.id, label: name(row) }))}
        onChange={(value) => {
          setServiceId(value);
          resetChoice();
        }}
      />
      <LessonSubjectChips
        serviceSlug={service?.slug}
        subjects={availableSubjects as SubjectRow[]}
        value={subjectId}
        label={name}
        onChange={(value) => {
          setSubjectId(value);
          setAudience(null);
          setLevelIds([]);
        }}
      />
      {!isLessonServiceSlug(service?.slug) ? (
        <BottomSheetSelect
          label={t("teaching.subject")}
          value={subjectId}
          options={availableSubjects.map((row) => ({ value: row.id, label: name(row) }))}
          onChange={(value) => {
            setSubjectId(value);
            setAudience(null);
            setLevelIds([]);
          }}
        />
      ) : null}
      {missingChoice === "subject" ? (
        <Text tone="muted" size="sm">
          {t("teaching.missing.subject")}
        </Text>
      ) : null}
      {requiresCurriculum && missingChoice === "curriculum" ? (
        <Text tone="muted" size="sm">
          {t("teaching.missing.curriculum")}
        </Text>
      ) : null}
      {requiresCurriculum ? (
        <BottomSheetSelect
          label={t("teaching.curriculum")}
          value={curriculumId}
          options={selectableCurricula.map((row) => ({ value: row.id, label: name(row) }))}
          onChange={(value) => {
            setCurriculumId(value);
            setLevelIds([]);
          }}
        />
      ) : null}
      {isLanguage ? (
        <TeachingAudiencePicker value={effectiveAudience} onChange={setAudience} />
      ) : null}
      {subjectId && (requiresCurriculum ? curriculumId : naCurriculumId) ? (
        <View style={{ gap: space.sm }}>
          <Text weight="bold">{t("teaching.level")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {availableLevels.map((row) => {
              const selected = chosen.includes(row.id);
              const lockedLevel = diff.lockedApproved.some((entry) => entry.level_id === row.id);
              return (
                <Button
                  key={row.id}
                  variant={selected ? "primary" : "secondary"}
                  label={name(row)}
                  onPress={() => {
                    if (!lockedLevel)
                      setLevelIds((current) =>
                        selected ? current.filter((id) => id !== row.id) : [...current, row.id],
                      );
                  }}
                />
              );
            })}
          </View>
          {!!diff.lockedApproved.length && (
            <Text tone="muted" size="sm">
              {t("providerSetup.approvedLocked")}
            </Text>
          )}
        </View>
      ) : missingChoice === "level" ? (
        <Text tone="muted" size="sm">
          {t("teaching.missing.level")}
        </Text>
      ) : null}
      <Text weight="bold">{t("providerSetup.duration")}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {[...new Set([...durations, ...(locked ? [locked.session_duration_min] : [])])].map(
          (value) => (
            <Button
              key={value}
              variant={effectiveDuration === value ? "primary" : "secondary"}
              label={`${value} ${t("scheduleUi.minutes")}`}
              onPress={() => {
                if (!locked) setDuration(value);
              }}
            />
          ),
        )}
      </View>
      {locked && (
        <Text tone="muted" size="sm">
          {t("providerSetup.approvedPriceLocked")}
        </Text>
      )}
      <ProviderPriceStepper
        min={service?.minimum_price ?? null}
        max={service?.maximum_price ?? null}
        value={effectivePrice}
        onChange={setPrice}
        disabled={!!locked}
        unitLabel={formatProviderPriceUnit(t, service ?? undefined)}
      />
      {embedded &&
      missingChoice &&
      missingChoice !== "subject" &&
      missingChoice !== "curriculum" &&
      missingChoice !== "level" ? (
        <Text tone="muted" size="sm">
          {t(`teaching.missing.${missingChoice}`)}
        </Text>
      ) : null}
      {error ? <Text tone="danger">{error}</Text> : null}
      <Button
        testID={embedded ? "apply-teaching-save" : undefined}
        label={t("providerSetup.saveSubject")}
        disabled={!valid || !!missingChoice}
        loading={busy}
        onPress={() => void save()}
      />
    </View>
  );
}
