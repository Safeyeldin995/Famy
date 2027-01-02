import { BottomSheetMultiSelect } from "./BottomSheetMultiSelect";
import {
  missingTeachingServices,
  gradeSummary,
  teachingDuration,
} from "@/lib/provider/teachingSetupStatus";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SetupScreen } from "@/components/famio/SetupScreen";
import { BottomSheetSelect } from "@/components/famio/BottomSheetSelect";
import { CheckChip } from "@/components/famio/CheckChip";
import { formatProviderPriceUnit } from "@/lib/pricing/providerPriceUnit";
import { PriceStepper } from "@/components/famio/PriceStepper";
import type {
  ProviderTeachingCapabilityRow,
  TeachingCurriculumRow,
  TeachingLevelRow,
  TeachingSubjectRow,
  TeachingSubjectServiceRow,
} from "@/lib/db/teaching-queries";
import type { SaveTeachingGroup } from "@/lib/db/teaching-group-queries";
import { groupTeachingRows, teachingLevelDiff } from "@/lib/tutoring/teachingGroups";
import { teachingGroupSaveErrorKey } from "@/lib/tutoring/teachingUpsertErrors";
import { effectiveTeachingGroupStatuses } from "@/lib/provider/providerServiceReview";
import { teachingLevelsForServiceAndCurriculum } from "@/lib/tutoring/teachingLevelFilters";
import { allowedDurationsForSubject } from "@/lib/tutoring/teachingCapabilities";
import { teachingMissingChoice } from "@/lib/tutoring/teachingEditorState";
import { isPriceInRange } from "@/lib/provider/priceOptions";
import {
  isTeachingCurriculumNa,
  isLessonServiceSlug,
  serviceRequiresTeachingCurriculum,
  TEACHING_CURRICULUM_NA_CODE,
} from "@/lib/tutoring/lessonServices";
import type { TeachingServiceLevelRow } from "@/lib/db/teaching-queries";
import { LessonIllustration } from "@/components/lessons/LessonIllustration";
import { LessonSubjectChipRow } from "@/components/lessons/LessonSubjectChipRow";
import type { DemandPrefill } from "@/lib/provider/tutorDemandInsights";
import { teachingSetupPrefill } from "@/lib/provider/teachingSetupPrefill";
import { TeachingAudienceChips, TeachingAudiencePicker } from "./TeachingAudienceChips";
import type { LearnerAudience } from "@/lib/tutoring/lessonServices";
import { confirmedTeachingAudience, isLanguageSubjectCode } from "@/lib/tutoring/teachingAudience";
export type SetupTeachingService = {
  id: string;
  slug?: string | null;
  name_ar: string;
  name_en: string;
  minimum_price?: number | null;
  maximum_price?: number | null;
  allowed_session_durations?: number[] | null;
};
export function GroupedTeachingSetup({
  services,
  subjects,
  curricula,
  levels,
  links,
  serviceLevels,
  rows,
  serviceStatuses = {},
  rejectionMessages = {},
  onSave,
  onRemove,
  onBack,
  initial,
  variant = "screen",
  draftStorageKey,
  onUnsavedDraftChange,
}: {
  services: SetupTeachingService[];
  subjects: TeachingSubjectRow[];
  curricula: TeachingCurriculumRow[];
  levels: TeachingLevelRow[];
  links: TeachingSubjectServiceRow[];
  serviceLevels: TeachingServiceLevelRow[];
  rows: ProviderTeachingCapabilityRow[];
  serviceStatuses?: Record<string, string>;
  rejectionMessages?: Record<string, string>;
  onSave: (input: SaveTeachingGroup) => Promise<void>;
  onRemove: (ids: string[]) => Promise<void>;
  onBack: () => void;
  /** Prefill from «الطلبة بيدوروا على إيه» (service / subject / curriculum / level ids). */
  initial?: DemandPrefill;
  variant?: "screen" | "embedded";
  draftStorageKey?: string;
  onUnsavedDraftChange?: (unsaved: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  const name = (row: { name_ar?: string; name_en?: string }) =>
    ar ? (row.name_ar ?? row.name_en ?? "") : (row.name_en ?? row.name_ar ?? "");
  const [prefill] = useState(() =>
    teachingSetupPrefill(initial, { services, subjects, curricula, links, rows }),
  );
  const restoredDraft = useMemo(() => {
    if (!draftStorageKey || typeof localStorage === "undefined") return null;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }, [draftStorageKey]);
  const [serviceId, setServiceId] = useState(
    String(restoredDraft?.serviceId ?? prefill?.serviceId ?? services[0]?.id ?? ""),
  );
  const [subjectId, setSubjectId] = useState(
    String(restoredDraft?.subjectId ?? prefill?.subjectId ?? ""),
  );
  const [curriculumId, setCurriculumId] = useState(
    String(restoredDraft?.curriculumId ?? prefill?.curriculumId ?? ""),
  );
  const [selected, setSelected] = useState<string[]>(
    Array.isArray(restoredDraft?.selected)
      ? (restoredDraft.selected as string[])
      : (prefill?.levelIds ?? []),
  );
  const [duration, setDuration] = useState(
    Number(restoredDraft?.duration ?? prefill?.durationMin ?? 60),
  );
  const [price, setPrice] = useState<number | null>(
    restoredDraft?.price != null ? Number(restoredDraft.price) : (prefill?.price ?? null),
  );
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null);
  // #632: «بتدرس لمين؟» for a language — a required choice, never a silent default.
  const [audience, setAudience] = useState<LearnerAudience | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const service = services.find((row) => row.id === serviceId);
  const requiresCurriculum = serviceRequiresTeachingCurriculum(service?.slug);
  const naCurriculumId =
    curricula.find((row) => row.code === TEACHING_CURRICULUM_NA_CODE)?.id ?? "";
  const effectiveCurriculumId = requiresCurriculum ? curriculumId : naCurriculumId;
  const subject = subjects.find((row) => row.id === subjectId);
  const curriculum = curricula.find((row) => row.id === effectiveCurriculumId);
  const saved = rows.filter(
    (row) =>
      row.service_id === serviceId &&
      row.subject_id === subjectId &&
      row.curriculum_id === effectiveCurriculumId,
  );
  const diff = teachingLevelDiff(saved, selected);
  const chosen = [...new Set([...selected, ...diff.lockedApproved.map((row) => row.level_id)])];
  const durations = allowedDurationsForSubject(
    subject?.max_session_duration_min ?? 120,
    service?.allowed_session_durations ?? [60, 90, 120, 180],
  );
  const savedGroups = groupTeachingRows(rows).filter(
    (group) => group.first.service_id === serviceId,
  );
  const editingGroup = groupTeachingRows(rows).find((group) => group.key === editingGroupKey);
  const parentServiceStatus = serviceStatuses[serviceId];
  const lockedValues = editingGroup?.rows.some((row) => row.status === "approved")
    ? editingGroup.first
    : undefined;
  const effectiveDuration =
    lockedValues?.session_duration_min ??
    durations.find((value) => value === duration) ??
    durations[0];
  const effectivePrice = lockedValues?.session_price ?? price;
  const shownDurations = lockedValues
    ? [...new Set([...durations, lockedValues.session_duration_min])]
    : durations;
  const filteredLevels = teachingLevelsForServiceAndCurriculum(
    serviceId,
    curriculum?.code,
    levels,
    serviceLevels,
  );
  const selectableCurricula = curricula.filter((row) => !isTeachingCurriculumNa(row.code));
  const availableSubjects = subjects.filter((row) =>
    links.some((link) => link.subject_id === row.id && link.service_id === serviceId),
  );
  const isLanguage = isLanguageSubjectCode(subject?.code);
  const effectiveAudience = isLanguage
    ? (audience ?? confirmedTeachingAudience(rows, serviceId, subjectId))
    : null;
  const missing =
    teachingMissingChoice(
      subjectId,
      effectiveCurriculumId,
      chosen,
      isPriceInRange(effectivePrice, service?.minimum_price ?? null, service?.maximum_price ?? null),
      requiresCurriculum,
    ) ?? (isLanguage && !effectiveAudience ? "audience" : null);
  const save = async () => {
    if (
      !service ||
      missing ||
      !effectiveDuration ||
      effectivePrice == null ||
      !effectiveCurriculumId
    )
      return;
    setBusy(true);
    setError("");
    try {
      await onSave({
        serviceId,
        subjectId,
        curriculumId: effectiveCurriculumId,
        levelIds: chosen,
        sessionDurationMin: effectiveDuration,
        sessionPrice: effectivePrice,
        ...(isLanguage && effectiveAudience ? { learnerAudience: effectiveAudience } : {}),
      });
      setSubjectId("");
      setCurriculumId("");
      reset();
      if (draftStorageKey && typeof localStorage !== "undefined") {
        localStorage.removeItem(draftStorageKey);
      }
    } catch (e) {
      setError(t(teachingGroupSaveErrorKey(e, "providerApply.saveError")));
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    setEditingGroupKey(null);
    setAudience(null);
    setSelected([]);
    setPrice(null);
    setError("");
  };
  useEffect(() => {
    if (!draftStorageKey || typeof localStorage === "undefined") return;
    localStorage.setItem(
      draftStorageKey,
      JSON.stringify({ serviceId, subjectId, curriculumId, selected, duration, price }),
    );
  }, [draftStorageKey, serviceId, subjectId, curriculumId, selected, duration, price]);
  useEffect(() => {
    if (!onUnsavedDraftChange) return;
    if (!subjectId && !editingGroupKey) {
      onUnsavedDraftChange(false);
      return;
    }
    // Incomplete draft, or a complete new group still waiting on inline «حفظ» (#1073).
    onUnsavedDraftChange(!!missing || (!!subjectId && saved.length === 0));
  }, [onUnsavedDraftChange, subjectId, missing, editingGroupKey, saved.length]);
  const editor = (
      <fieldset className="contents" disabled={busy}>
        {variant !== "embedded" && !!missingTeachingServices(services, rows).length && (
          <p role="status" className="text-sm text-amber-800">
            {t("providerClarity.missingSubjects", {
              services: missingTeachingServices(services, rows)
                .map(name)
                .join(ar ? "، " : ", "),
            })}
          </p>
        )}
        {savedGroups.length > 0 && (
          <ul className="grid gap-3">
            {savedGroups.map((group) => (
              <li key={group.key} className="rounded-2xl bg-surface-2 p-3">
                <div className="flex items-start gap-3">
                  {group.first.subject?.code ? (
                    <LessonIllustration
                      subjectCode={group.first.subject.code}
                      label={group.first.subject ? name(group.first.subject) : ""}
                      className="h-10 w-10 shrink-0"
                    />
                  ) : null}
                  <p className="min-w-0 flex-1 text-sm font-bold">
                  {group.first.subject ? name(group.first.subject) : ""}
                  {group.first.curriculum && !isTeachingCurriculumNa(group.first.curriculum.code)
                    ? ` · ${name(group.first.curriculum)}`
                    : ""}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {group.rows.map((row) => (row.level ? name(row.level) : "")).join(" · ")} ·{" "}
                  {group.first.session_price} {t("pricePicker.sessionUnit")}
                </p>
                {group.first.subject?.code?.startsWith("lang_") ? (
                  <TeachingAudienceChips
                    serviceId={group.first.service_id}
                    subjectId={group.first.subject_id}
                    audience={group.first.learner_audience}
                    confirmed={
                      group.rows.some((row) => row.learner_audience_confirmed === true)
                        ? true
                        : group.rows.some((row) => row.learner_audience_confirmed === false)
                          ? false
                          : undefined
                    }
                  />
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {effectiveTeachingGroupStatuses(
                    group.rows.map((row) => row.status),
                    parentServiceStatus,
                  ).map((status) => (
                    <span
                      key={status}
                      className={`apply-tag ${status === "approved" ? "apply-success" : status === "pending" ? "apply-wait" : "apply-danger"}`}
                    >
                      {t(`providerSetup.status.${status}`)}
                    </span>
                  ))}
                </div>
                {[
                  ...new Set(
                    group.rows
                      .filter((row) => row.status === "rejected")
                      .map(
                        (row) => rejectionMessages[row.id] || t("providerClarity.rejectedReason"),
                      ),
                  ),
                ].map((reason) => (
                  <p key={reason} className="text-sm text-destructive">
                    {reason}
                  </p>
                ))}
                <div className="flex gap-4">
                  <button
                    type="button"
                    className="min-h-11 font-bold text-brand-text"
                    onClick={() => {
                      setEditingGroupKey(group.key);
                      setAudience(null);
                      setServiceId(group.first.service_id);
                      setSubjectId(group.first.subject_id);
                      setCurriculumId(group.first.curriculum_id);
                      setSelected(group.rows.map((row) => row.level_id));
                      setDuration(group.first.session_duration_min);
                      setPrice(group.first.session_price);
                    }}
                  >
                    {t("common.edit")}
                  </button>
                  {group.rows.some((row) => row.status !== "approved") &&
                    parentServiceStatus !== "rejected" && (
                      <button
                        type="button"
                        className="min-h-11 text-destructive"
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          try {
                            await onRemove(
                              teachingLevelDiff(group.rows, []).removable.map((row) => row.id),
                            );
                          } catch {
                            setError(t("providerApply.saveError"));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {t("providerClarity.removeSubject")}
                      </button>
                    )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="apply-label">
          {t(savedGroups.length === 0 ? "providerSetup.addSubject" : "providerSetup.addSubjectGroup")}
        </p>
        <div className="apply-list">
          {services.map((row) => {
            const missing = missingTeachingServices([row], rows).length > 0;
            return (
              <button
                key={row.id}
                type="button"
                className="apply-li min-h-11 w-full text-start"
                aria-pressed={serviceId === row.id}
                onClick={() => {
                  setServiceId(row.id);
                  setSubjectId("");
                  setCurriculumId("");
                  reset();
                }}
              >
                {isLessonServiceSlug(row.slug) ? (
                  <LessonIllustration
                    serviceSlug={row.slug}
                    label={name(row)}
                    className="h-10 w-10 shrink-0"
                  />
                ) : null}
                <b className="flex-1">{name(row)}</b>
                <span className={`apply-tag ${missing ? "apply-wait" : "apply-success"}`}>
                  {missing ? t("providerClarity.addSubject") : "✓"}
                </span>
              </button>
            );
          })}
        </div>
        {!services.length && <p role="status">{t("providerSetup.noTeachingServices")}</p>}
        <LessonSubjectChipRow
          serviceSlug={service?.slug}
          subjects={availableSubjects}
          value={subjectId}
          groupAriaLabel={t("teaching.subject")}
          label={name}
          onChange={(value) => {
            setSubjectId(value);
            reset();
          }}
        />
        {!isLessonServiceSlug(service?.slug) ? (
          <BottomSheetSelect
            label={t("teaching.subject")}
            value={subjectId}
            options={availableSubjects.map((row) => ({ value: row.id, label: name(row) }))}
            onChange={(value) => {
              setSubjectId(value);
              reset();
            }}
          />
        ) : null}
        {variant === "embedded" && missing === "subject" ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("teaching.missing.subject")}
          </p>
        ) : null}
        {variant === "embedded" && requiresCurriculum && missing === "curriculum" ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("teaching.missing.curriculum")}
          </p>
        ) : null}
        {requiresCurriculum ? (
          <BottomSheetSelect
            label={t("teaching.curriculum")}
            value={curriculumId}
            options={selectableCurricula.map((row) => ({ value: row.id, label: name(row) }))}
            onChange={(value) => {
              setCurriculumId(value);
              reset();
            }}
          />
        ) : null}
        {isLanguage ? (
          <TeachingAudiencePicker value={effectiveAudience} onChange={setAudience} />
        ) : null}
        {subjectId && (requiresCurriculum ? curriculumId : naCurriculumId) ? (
          <BottomSheetMultiSelect
            label={t("teaching.level")}
            value={chosen}
            summary={gradeSummary(
              levels.filter((row) => chosen.includes(row.id)),
              ar,
            )}
            options={filteredLevels.map((row) => ({
              value: row.id,
              label: name(row),
              locked: diff.lockedApproved.some((saved) => saved.level_id === row.id),
            }))}
            onChange={setSelected}
          />
        ) : variant === "embedded" && missing === "level" ? (
          <p className="text-sm text-muted-foreground">{t("teaching.missing.level")}</p>
        ) : variant === "screen" ? (
          <p className="text-sm text-muted-foreground">{t("providerSetup.chooseSubjectFirst")}</p>
        ) : null}
        {!!diff.lockedApproved.length && (
          <p className="text-xs text-muted-foreground">{t("providerSetup.approvedLocked")}</p>
        )}
        <p className="apply-label">{t("providerSetup.duration")}</p>
        <div className="flex flex-wrap gap-2">
          {shownDurations.length === 1 ? (
            <span className="apply-chip on">{teachingDuration(shownDurations[0], ar)}</span>
          ) : (
            shownDurations.map((value) => (
              <CheckChip
                key={value}
                selected={value === effectiveDuration}
                disabled={!!lockedValues}
                onClick={() => setDuration(value)}
              >
                {teachingDuration(value, ar)}
              </CheckChip>
            ))
          )}
        </div>
        {lockedValues && (
          <p className="text-xs text-muted-foreground">{t("providerSetup.approvedPriceLocked")}</p>
        )}
        <PriceStepper
          min={service?.minimum_price ?? null}
          max={service?.maximum_price ?? null}
          value={effectivePrice}
          disabled={!!lockedValues}
          onChange={setPrice}
          unitLabel={formatProviderPriceUnit(t, service)}
        />
        {variant === "embedded" ? (
          <>
            {missing &&
            missing !== "subject" &&
            missing !== "curriculum" &&
            missing !== "level" ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t(`teaching.missing.${missing}`)}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="apply-error">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              data-testid="apply-teaching-save"
              className="focus-ring mt-2 min-h-12 w-full rounded-2xl bg-brand px-4 text-base font-extrabold text-brand-foreground disabled:opacity-50"
              disabled={!!missing || !service || !effectiveDuration || busy}
              onClick={() => void save()}
            >
              {busy ? t("providerApply.saving") : t("providerSetup.saveSubject")}
            </button>
          </>
        ) : null}
      </fieldset>
  );
  if (variant === "embedded") {
    return <div className="apply-card grid gap-3">{editor}</div>;
  }
  return (
    <SetupScreen
      title={t("providerSetup.subjectsTitle")}
      hint={t("providerSetup.hints.subjects")}
      saveLabel={t("providerSetup.saveSubject")}
      onBack={onBack}
      onSave={() => void save()}
      disabled={!!missing || !service || !effectiveDuration}
      missing={missing ? t(`teaching.missing.${missing}`) : undefined}
      busy={busy}
      error={error}
    >
      {editor}
    </SetupScreen>
  );
}
