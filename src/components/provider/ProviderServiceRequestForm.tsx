import { ServicePricePicker, isPriceInRange } from "@/components/provider/ServicePricePicker";
import {
  buildAgeGroupsFromChips,
  buildRequirementFulfillmentPayload,
  validateTeachingGroups,
  type TeachingGroupDraft,
} from "@/lib/provider/serviceRequestPayload";
import { AGE_GROUP_CHIP_IDS } from "@/lib/provider/ageGroupCapabilities";
import {
  useDeclareRequirement,
  useMyRequirementFulfillments,
  useProviderRequestService,
  useRequirementsForService,
  useUploadRequirementEvidence,
} from "@/lib/db/provider-queries";
import {
  useTeachingCurricula,
  useTeachingLevels,
  useTeachingServiceLevels,
  useTeachingSubjectServices,
  useTeachingSubjects,
} from "@/lib/db/teaching-queries";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import type { DemandPrefill } from "@/lib/provider/tutorDemandInsights";
import { teachingLevelsForServiceAndCurriculum } from "@/lib/tutoring/teachingLevelFilters";
import {
  isTeachingCurriculumNa,
  serviceRequiresTeachingCurriculum,
  TEACHING_CURRICULUM_NA_CODE,
  isLessonServiceSlug,
} from "@/lib/tutoring/lessonServices";
import { LessonIllustration } from "@/components/lessons/LessonIllustration";
import { LessonSubjectChipRow } from "@/components/lessons/LessonSubjectChipRow";
import { TeachingAudiencePicker } from "@/components/provider/TeachingAudienceChips";
import { isLanguageSubjectCode } from "@/lib/tutoring/teachingAudience";
import type { LearnerAudience } from "@/lib/tutoring/lessonServices";
import { servicePriceUnit } from "@/lib/pricing/servicePackages";
import { PrimaryButton } from "@/components/famio/ui";
import { ELDER_PROVIDER_SKILLS, elderSkillsForCareType } from "@/lib/booking/elderCareDetails";
import {
  careTypeFromSnapshot,
  careTypeOffersService,
  elderCareTermsInputValid,
  saveProviderElderCareTerms,
  selectableElderCareCareTypes,
} from "@/lib/provider/elderCareTerms";
import { QueryError } from "@/components/famio/QueryError";
import {
  useElderCareAllowCompanions,
  useElderCareCompanionPriceRange,
} from "@/lib/db/settings-queries";
import { rpcErrorKey, rpcErrorParams } from "@/lib/rpcErrorMessage";
import { supabase } from "@/integrations/supabase/client";
import { useOnboardingSnapshot } from "@/lib/provider/onboarding-queries";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Upload } from "lucide-react";

type ServiceRow = {
  id: string;
  slug?: string | null;
  name_en?: string | null;
  name_ar?: string | null;
  category?: { slug?: string | null } | null;
  provider_pricing_allowed?: boolean | null;
  minimum_price?: number | null;
  maximum_price?: number | null;
  allowed_session_durations?: number[] | null;
};

export function ProviderServiceRequestForm({
  providerId,
  service,
  onSubmitted,
  initial,
}: {
  providerId: string;
  service: ServiceRow;
  onSubmitted: () => void;
  /** Prefill from «الطلبة بيدوروا على إيه». */
  initial?: DemandPrefill;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "ar" ? "ar" : "en";
  const submit = useProviderRequestService();
  const reqQ = useRequirementsForService(service.id);
  const mineQ = useMyRequirementFulfillments(providerId);
  const declare = useDeclareRequirement();
  const upload = useUploadRequirementEvidence();

  const subjectsQ = useTeachingSubjects();
  const curriculaQ = useTeachingCurricula();
  const levelsQ = useTeachingLevels();
  const linksQ = useTeachingSubjectServices();
  const serviceLevelsQ = useTeachingServiceLevels();

  const linkedToService = (linksQ.data ?? []).some((link) => link.service_id === service.id);
  // Teaching services are recognised by their linked subjects, so Quran and music
  // keep their subject / grade step whatever category they sit in.
  const isTutoring = isTutoringCategorySlug(service.category?.slug) || linkedToService;
  const requiresCurriculum = serviceRequiresTeachingCurriculum(service.slug);
  const naCurriculumId =
    (curriculaQ.data ?? []).find((row) => row.code === TEACHING_CURRICULUM_NA_CODE)?.id ?? "";
  const isBabysitting = service.category?.slug === "babysitting";
  const isElderCare = service.category?.slug === "elderly-care";
  const snapshotQ = useOnboardingSnapshot();

  const [price, setPrice] = useState<number | null>(null);
  const [maxChildren, setMaxChildren] = useState<number | "">("");
  const [ageChips, setAgeChips] = useState<string[]>([]);
  const [teachingGroups, setTeachingGroups] = useState<TeachingGroupDraft[]>([]);
  const snapshotProvider = snapshotQ.data?.provider as
    { care_type?: string | null; elder_care_skills?: string[] | null } | undefined;
  const [careType, setCareType] = useState<"nurse" | "companion" | "">(() =>
    careTypeFromSnapshot(snapshotProvider?.care_type),
  );
  const [elderSkills, setElderSkills] = useState<string[]>(
    () => snapshotProvider?.elder_care_skills ?? [],
  );
  useEffect(() => {
    if (!snapshotProvider) return;
    setCareType(careTypeFromSnapshot(snapshotProvider.care_type));
    setElderSkills(snapshotProvider.elder_care_skills ?? []);
  }, [snapshotProvider?.care_type, snapshotProvider?.elder_care_skills]);
  const allowCompanionsQ = useElderCareAllowCompanions();
  const allowCompanions = allowCompanionsQ.data ?? false;
  const companionRangeQ = useElderCareCompanionPriceRange();
  // Hourly elder care companions use the server companion range, never the service's nurse range.
  const companionHourly =
    allowCompanions && careType === "companion" && service.slug !== "elderly-overnight-assistance";
  const companionRange = companionHourly ? (companionRangeQ.data ?? null) : null;
  // A companion never falls back to the nurse or service range: wait for the server range.
  const companionRangePending = companionHourly && !companionRange;
  const priceMin = companionHourly ? (companionRange?.min ?? null) : (service.minimum_price ?? null);
  const priceMax = companionHourly ? (companionRange?.max ?? null) : (service.maximum_price ?? null);
  // The home nursing visit is for nurses only: a companion can neither pick it nor request it.
  const nurseOnlyRefused = !careTypeOffersService(
    careTypeFromSnapshot(snapshotProvider?.care_type),
    service.slug,
  );
  const elderCareTypeOptions = selectableElderCareCareTypes(allowCompanions).filter((type) =>
    careTypeOffersService(type, service.slug),
  );
  useEffect(() => {
    if (!allowCompanions && careType === "companion") setCareType("");
  }, [allowCompanions, careType]);

  const [draftSubject, setDraftSubject] = useState(
    initial?.service === service.id ? (initial.subject ?? "") : "",
  );
  const [draftCurriculum, setDraftCurriculum] = useState(
    initial?.service === service.id ? (initial.curriculum ?? "") : "",
  );
  const [draftLevels, setDraftLevels] = useState<string[]>(
    initial?.service === service.id && initial.level ? [initial.level] : [],
  );
  const [draftDuration, setDraftDuration] = useState(service.allowed_session_durations?.[0] ?? 60);
  const [draftPrice, setDraftPrice] = useState<number | null>(null);
  // #632: «بتدرس لمين؟» for a language — a required choice, never a silent default.
  const [draftAudience, setDraftAudience] = useState<LearnerAudience | null>(null);

  const approvalRequirements = useMemo(
    () => (reqQ.data ?? []).filter((r) => r.required_for_provider_approval),
    [reqQ.data],
  );

  const linkedSubjectIds = useMemo(
    () =>
      new Set(
        (linksQ.data ?? [])
          .filter((link) => link.service_id === service.id)
          .map((link) => link.subject_id),
      ),
    [linksQ.data, service.id],
  );
  const subjects = (subjectsQ.data ?? []).filter((row) => linkedSubjectIds.has(row.id));
  const draftIsLanguage = isLanguageSubjectCode(
    subjects.find((row) => row.id === draftSubject)?.code,
  );
  const effectiveDraftCurriculumId = requiresCurriculum ? draftCurriculum : naCurriculumId;
  const curriculum = (curriculaQ.data ?? []).find((row) => row.id === effectiveDraftCurriculumId);
  const filteredLevels = useMemo(
    () =>
      teachingLevelsForServiceAndCurriculum(
        service.id,
        curriculum?.code,
        levelsQ.data ?? [],
        serviceLevelsQ.data ?? [],
      ),
    [service.id, curriculum?.code, levelsQ.data, serviceLevelsQ.data],
  );
  const selectableCurricula = (curriculaQ.data ?? []).filter(
    (row) => !isTeachingCurriculumNa(row.code),
  );

  const serviceName =
    lang === "ar" ? (service.name_ar ?? service.name_en) : (service.name_en ?? service.name_ar);

  const addTeachingGroup = () => {
    if (
      !draftSubject ||
      !effectiveDraftCurriculumId ||
      draftLevels.length === 0 ||
      draftPrice == null
    ) {
      toast.error(t("pro.serviceRequest.teachingIncomplete"));
      return;
    }
    if (draftIsLanguage && !draftAudience) {
      toast.error(t("teaching.missing.audience"));
      return;
    }
    if (!isPriceInRange(draftPrice, service.minimum_price ?? null, service.maximum_price ?? null)) {
      toast.error(t("pricePicker.outOfRange"));
      return;
    }
    setTeachingGroups((rows) => [
      ...rows,
      {
        subject_id: draftSubject,
        curriculum_id: effectiveDraftCurriculumId,
        level_ids: draftLevels,
        session_duration_min: draftDuration,
        session_price: draftPrice,
        ...(draftIsLanguage && draftAudience ? { learner_audience: draftAudience } : {}),
      },
    ]);
    setDraftSubject("");
    setDraftAudience(null);
    setDraftCurriculum("");
    setDraftLevels([]);
    setDraftPrice(null);
  };

  const handleSubmit = async () => {
    if (nurseOnlyRefused) return;
    const payload: Record<string, unknown> = {};
    if (isTutoring) {
      const teachingError = validateTeachingGroups(teachingGroups);
      if (teachingError) {
        toast.error(t(`pro.serviceRequest.${teachingError}`));
        return;
      }
      payload.teaching_groups = teachingGroups;
    } else if (service.provider_pricing_allowed) {
      if (companionRangePending || !isPriceInRange(price, priceMin, priceMax)) {
        toast.error(t("pricePicker.outOfRange"));
        return;
      }
      payload.price_override = price;
    }
    if (isBabysitting) {
      if (maxChildren === "" || maxChildren < 1 || maxChildren > 6) {
        toast.error(t("pro.serviceRequest.maxChildrenRequired"));
        return;
      }
      payload.max_children_per_booking = maxChildren;
      if (ageChips.length > 0) {
        payload.age_group_capabilities = buildAgeGroupsFromChips(ageChips, {}, {});
      }
    }
    const fulfillmentPayload = buildRequirementFulfillmentPayload(
      approvalRequirements.map((r) => r.id),
      mineQ.data ?? [],
    );
    for (const req of approvalRequirements) {
      const row = fulfillmentPayload.find((f) => f.requirement_id === req.id);
      if (req.evidence_required && !row?.evidence_storage_path) {
        toast.error(t("pro.serviceRequest.missingEvidence", { name: req.name_en }));
        return;
      }
    }
    if (fulfillmentPayload.length) payload.requirement_fulfillments = fulfillmentPayload;

    if (isElderCare) {
      if (!elderCareTermsInputValid(careType, { allowCompanions })) {
        toast.error(t("pro.serviceRequest.missingElderCareType"));
        return;
      }
      try {
        await saveProviderElderCareTerms(supabase, {
          care_type: careType,
          skills: elderSkillsForCareType(elderSkills, careType),
        });
        await snapshotQ.refetch();
      } catch (e: unknown) {
        toast.error(t(rpcErrorKey(e), rpcErrorParams(e)));
        return;
      }
    }

    submit.mutate(
      { serviceId: service.id, payload, idempotencyKey: crypto.randomUUID() },
      {
        onSuccess: () => {
          toast.success(t("pro.serviceRequest.submitted"));
          onSubmitted();
        },
        onError: (e: unknown) => {
          const key = rpcErrorKey(e);
          const message =
            e && typeof e === "object" && "message" in e ? String(e.message) : undefined;
          toast.error(
            key === "common.somethingWentWrong"
              ? (message ?? t(key))
              : t(key, rpcErrorParams(e)),
          );
        },
      },
    );
  };

  if (nurseOnlyRefused)
    return (
      <p className="text-sm font-semibold" role="status" data-testid="nurse-only-service">
        {t("common.rpcErrors.elderCareNurseOnlyService")}
      </p>
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t("pro.serviceRequest.intro", { service: serviceName })}
      </p>

      {isTutoring && (
        <section className="space-y-3 rounded-2xl border border-border p-4">
          <div className="flex items-center gap-3">
            {isLessonServiceSlug(service.slug) ? (
              <LessonIllustration
                serviceSlug={service.slug}
                label={serviceName ?? ""}
                className="h-12 w-12 shrink-0"
              />
            ) : null}
            <h3 className="text-sm font-bold">{t("pro.serviceRequest.teachingTitle")}</h3>
          </div>
          <div className="grid gap-2">
            <LessonSubjectChipRow
              serviceSlug={service.slug}
              subjects={subjects}
              value={draftSubject}
              groupAriaLabel={t("teaching.subject")}
              label={(row) => (lang === "ar" ? row.name_ar : row.name_en) ?? ""}
              onChange={(value) => {
                setDraftSubject(value);
                setDraftAudience(null);
              }}
            />
            {!isLessonServiceSlug(service.slug) ? (
              <select
                className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
                value={draftSubject}
                onChange={(e) => {
                  setDraftSubject(e.target.value);
                  setDraftAudience(null);
                }}
              >
                <option value="">{t("teaching.pickSubject")}</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === "ar" ? s.name_ar : s.name_en}
                  </option>
                ))}
              </select>
            ) : null}
            {requiresCurriculum ? (
              <select
                className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
                value={draftCurriculum}
                onChange={(e) => setDraftCurriculum(e.target.value)}
              >
                <option value="">{t("teaching.pickCurriculum")}</option>
                {selectableCurricula.map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === "ar" ? c.name_ar : c.name_en}
                  </option>
                ))}
              </select>
            ) : null}
            {draftIsLanguage ? (
              <TeachingAudiencePicker value={draftAudience} onChange={setDraftAudience} />
            ) : null}
            <div className="flex flex-wrap gap-2">
              {((requiresCurriculum ? draftCurriculum : naCurriculumId) && draftSubject
                ? filteredLevels
                : []
              ).map((level) => {
                const on = draftLevels.includes(level.id);
                return (
                  <button
                    key={level.id}
                    type="button"
                    className={`min-h-11 rounded-xl border px-3 text-xs font-bold ${on ? "border-brand bg-brand/10 text-brand-text" : "border-border"}`}
                    onClick={() =>
                      setDraftLevels((ids) =>
                        on ? ids.filter((id) => id !== level.id) : [...ids, level.id],
                      )
                    }
                  >
                    {lang === "ar" ? level.name_ar : level.name_en}
                  </button>
                );
              })}
            </div>
            <select
              className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
              value={draftDuration}
              onChange={(e) => setDraftDuration(Number(e.target.value))}
            >
              {(service.allowed_session_durations ?? [60]).map((d) => (
                <option key={d} value={d}>
                  {t("teaching.durationMinutes", { minutes: d })}
                </option>
              ))}
            </select>
            <ServicePricePicker
              min={service.minimum_price ?? null}
              max={service.maximum_price ?? null}
              value={draftPrice}
              onChange={setDraftPrice}
              unitLabel={t(
                servicePriceUnit(service as Parameters<typeof servicePriceUnit>[0]).key,
                servicePriceUnit(service as Parameters<typeof servicePriceUnit>[0]).values,
              )}
            />
            <button
              type="button"
              className="min-h-11 rounded-xl border border-brand px-3 text-sm font-bold text-brand-text"
              onClick={addTeachingGroup}
            >
              {t("pro.serviceRequest.addTeachingGroup")}
            </button>
          </div>
          {teachingGroups.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {teachingGroups.map((g, idx) => (
                <li key={idx}>
                  {t("pro.serviceRequest.teachingGroupLine", {
                    count: g.level_ids.length,
                    price: g.session_price,
                    duration: g.session_duration_min,
                  })}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {!isTutoring && service.provider_pricing_allowed && (
        <section className="rounded-2xl border border-border p-4">
          <h3 className="mb-2 text-sm font-bold">{t("pro.serviceRequest.priceTitle")}</h3>
          {companionRangePending ? (
            companionRangeQ.isError ? (
              <QueryError compact onRetry={() => void companionRangeQ.refetch()} />
            ) : (
              <div className="h-12 animate-pulse rounded-xl bg-surface-2" data-testid="companion-range-loading" />
            )
          ) : (
          <ServicePricePicker
            min={priceMin}
            max={priceMax}
            value={price}
            onChange={setPrice}
            unitLabel={t(
              servicePriceUnit(service as Parameters<typeof servicePriceUnit>[0]).key,
              servicePriceUnit(service as Parameters<typeof servicePriceUnit>[0]).values,
            )}
          />
          )}
        </section>
      )}

      {isElderCare && (
        <section className="space-y-3 rounded-2xl border border-border p-4">
          <h3 className="text-sm font-bold">{t("pro.serviceRequest.elderCareTitle")}</h3>
          <p className="text-xs text-muted-foreground">{t("pro.serviceRequest.elderCareHint")}</p>
          <p className="apply-label">{t("providerSetup.elderCareType")}</p>
          <div className="flex flex-wrap gap-2">
            {elderCareTypeOptions.map((type) => (
              <button
                key={type}
                type="button"
                className={`min-h-11 rounded-xl border px-3 text-xs font-bold ${careType === type ? "border-brand bg-brand/10 text-brand-text" : "border-border"}`}
                onClick={() => {
                  setCareType(type);
                  setPrice(null);
                }}
              >
                {t(`providerSetup.elderCareTypes.${type}`)}
              </button>
            ))}
          </div>
          {careType ? (
            <p className="text-xs text-muted-foreground" data-testid="elder-care-type-hint">
              {t(
                careType === "nurse"
                  ? "providerApply.wizard.careNurseHint"
                  : "providerApply.wizard.careCompanionHint",
              )}
            </p>
          ) : null}
          <p className="apply-label">{t("providerSetup.elderCareSkills")}</p>
          <div className="flex flex-wrap gap-2">
            {elderSkillsForCareType(ELDER_PROVIDER_SKILLS, careType).map((skill) => {
              const on = elderSkills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  className={`min-h-11 rounded-xl border px-3 text-xs font-bold ${on ? "border-brand bg-brand/10 text-brand-text" : "border-border"}`}
                  onClick={() =>
                    setElderSkills((skills) =>
                      on ? skills.filter((s) => s !== skill) : [...skills, skill],
                    )
                  }
                >
                  {t(`elderCareBooking.skills.${skill}`)}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {isBabysitting && (
        <section className="space-y-3 rounded-2xl border border-border p-4">
          <h3 className="text-sm font-bold">{t("pro.serviceRequest.babysittingTitle")}</h3>
          <label className="block text-xs font-semibold">
            {t("pro.serviceRequest.maxChildren")}
            <input
              type="number"
              min={1}
              max={6}
              className="mt-1 min-h-11 w-full rounded-xl border border-border px-3"
              value={maxChildren}
              onChange={(e) => setMaxChildren(e.target.value === "" ? "" : Number(e.target.value))}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {AGE_GROUP_CHIP_IDS.map((chip: (typeof AGE_GROUP_CHIP_IDS)[number]) => {
              const on = ageChips.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  className={`min-h-11 rounded-xl border px-3 text-xs font-bold ${on ? "border-brand bg-brand/10" : "border-border"}`}
                  onClick={() =>
                    setAgeChips((ids) => (on ? ids.filter((id) => id !== chip) : [...ids, chip]))
                  }
                >
                  {t(`pro.onboardingWizard.ageGroupChips.${chip}`)}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {approvalRequirements.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-border p-4">
          <h3 className="text-sm font-bold">{t("providerProfilePolish.requirements")}</h3>
          <ul className="space-y-2">
            {approvalRequirements.map((r) => {
              const mine = (mineQ.data ?? []).find((f) => f.requirement_id === r.id);
              return (
                <li key={r.id} className="rounded-xl border border-border/60 p-2 text-xs">
                  <p className="font-semibold">{lang === "ar" ? r.name_ar : r.name_en}</p>
                  {r.evidence_required && (
                    <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-border px-2 py-1.5 font-semibold">
                      <Upload className="h-3 w-3" />
                      {mine?.evidence_storage_path
                        ? t("pro.profile.reevidence")
                        : t("pro.profile.uploadEvidence")}
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f)
                            upload.mutate(
                              { providerId, requirementId: r.id, file: f },
                              {
                                onError: (err: unknown) =>
                                  toast.error(
                                    err && typeof err === "object" && "message" in err
                                      ? String(err.message)
                                      : t("common.somethingWentWrong"),
                                  ),
                              },
                            );
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  <input
                    className="mt-2 min-h-11 w-full rounded-lg border border-border px-2"
                    placeholder={t("pro.profile.reqNotesPlaceholder")}
                    defaultValue={mine?.notes ?? ""}
                    onBlur={(e) =>
                      declare.mutate({
                        providerId,
                        requirementId: r.id,
                        notes: e.target.value,
                      })
                    }
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <PrimaryButton className="w-full" disabled={submit.isPending} onClick={handleSubmit}>
        {submit.isPending ? t("pro.common.saving") : t("pro.serviceRequest.submit")}
      </PrimaryButton>
    </div>
  );
}
