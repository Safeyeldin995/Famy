import { readFailed } from "@shared/query/readPolicy";
import { useLocalSearchParams, router } from "expo-router";
import { randomUUID } from "expo-crypto";
import { useTranslation } from "react-i18next";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import {
  useAllServices,
  useMyProviderServicesDetailed,
  useProviderRequestService,
  uploadRequirementEvidence,
} from "@/lib/provider/profileQueries";
import { useMyProvider } from "@/lib/provider/queries";
import { isPriceInRange } from "@shared/provider/priceOptions";
import {
  buildAgeGroupsFromChips,
  buildRequirementFulfillmentPayload,
  validateTeachingGroups,
  type TeachingGroupDraft,
} from "@shared/provider/serviceRequestPayload";
import { AGE_GROUP_CHIP_IDS } from "@shared/provider/ageGroupCapabilities";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { readDemandPrefill } from "@shared/provider/tutorDemandInsights";
import { useTeachingSubjectServices } from "@/lib/provider/teachingQueries";
import { useRequirementsForService } from "@/lib/bookingQueries";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { localized } from "@/lib/presentation";
import { Page, QueryState, ActionError, Field } from "@/ui/Page";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { formatProviderPriceUnit } from "@shared/pricing/providerPriceUnit";
import { ProviderPriceStepper } from "@/ui/provider/ProviderPriceStepper";
import { ServiceRequestTeachingDraft } from "@/ui/provider/ServiceRequestTeachingDraft";
import { DocumentUploadCard } from "@/ui/provider/DocumentUploadCard";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { ELDER_PROVIDER_SKILLS, elderSkillsForCareType } from "@shared/booking/elderCareDetails";
import {
  careTypeFromSnapshot,
  careTypeOffersService,
  elderCareTermsInputValid,
  saveProviderElderCareTerms,
  selectableElderCareCareTypes,
} from "@shared/provider/elderCareTerms";
import {
  useElderCareAllowCompanions,
  useElderCareCompanionPriceRange,
} from "@/lib/settingsQueries";
import { rpcErrorKey, rpcErrorParams } from "@shared/rpcErrorMessage";
import { useOnboardingSnapshot } from "@/lib/provider/onboardingQueries";

export default function ProRequestServiceScreen() {
  const params = useLocalSearchParams<{
    serviceId: string;
    service?: string;
    subject?: string;
    curriculum?: string;
    level?: string;
  }>();
  const serviceId = params.serviceId;
  const prefill = readDemandPrefill(params);
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const providerQ = useMyProvider();
  const providerId = providerQ.data?.id as string | undefined;
  const servicesQ = useAllServices();
  const mineQ = useMyProviderServicesDetailed(providerId);
  const submit = useProviderRequestService();
  const [price, setPrice] = useState<number | null>(null);
  const [maxChildren, setMaxChildren] = useState(1);
  const [ageChips, setAgeChips] = useState<string[]>([]);
  const [teachingGroups, setTeachingGroups] = useState<TeachingGroupDraft[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState(() => randomUUID());
  const [error, setError] = useState(false);
  const [termsBusy, setTermsBusy] = useState(false);
  const [errorText, setErrorText] = useState("");
  const snapshotQ = useOnboardingSnapshot();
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
  // Any change to the form clears the old message.
  useEffect(() => {
    setErrorText("");
    setError(false);
  }, [price, careType, elderSkills, maxChildren, ageChips, teachingGroups]);
  const allowCompanionsQ = useElderCareAllowCompanions();
  const allowCompanions = allowCompanionsQ.data ?? false;
  const companionRangeQ = useElderCareCompanionPriceRange();
  useEffect(() => {
    if (!allowCompanions && careType === "companion") setCareType("");
  }, [allowCompanions, careType]);

  const service = useMemo(
    () => (servicesQ.data ?? []).find((row) => String(row.id) === serviceId),
    [servicesQ.data, serviceId],
  );
  // The home nursing visit is for nurses only: a companion can neither pick it nor request it.
  const nurseOnlyRefused = !careTypeOffersService(
    careTypeFromSnapshot(snapshotProvider?.care_type),
    service?.slug as string | undefined,
  );
  const elderCareTypeOptions = selectableElderCareCareTypes(allowCompanions).filter((type) =>
    careTypeOffersService(type, service?.slug as string | undefined),
  );
  // Hourly companions use the server companion range, never the service (nurse) range.
  const companionHourly =
    allowCompanions && careType === "companion" && service?.slug !== "elderly-overnight-assistance";
  const companionRange = companionHourly ? (companionRangeQ.data ?? null) : null;
  const companionRangePending = companionHourly && !companionRange;
  const priceMin = companionHourly
    ? (companionRange?.min ?? null)
    : ((service?.minimum_price as number | null | undefined) ?? null);
  const priceMax = companionHourly
    ? (companionRange?.max ?? null)
    : ((service?.maximum_price as number | null | undefined) ?? null);
  const categorySlug = (service?.category as { slug?: string } | undefined)?.slug;
  // Teaching services are recognised by their linked subjects too, so Quran and
  // music keep the subject / grade step whatever category they sit in.
  const linksQ = useTeachingSubjectServices();
  const tutoring =
    isTutoringCategorySlug(categorySlug) ||
    ((linksQ.data ?? []) as { service_id: string }[]).some(
      (link) => link.service_id === String(service?.id ?? ""),
    );
  const babysitting = categorySlug === "babysitting";
  const elderCare = categorySlug === "elderly-care";
  const reqQ = useRequirementsForService(service?.id as string | undefined);
  const fulfillQ = useQuery({
    enabled: !!providerId,
    queryKey: ["my-requirement-fulfillments", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_requirement_fulfillments")
        .select("*")
        .eq("provider_id", providerId!);
      if (error) throw error;
      return data ?? [];
    },
  });

  const approvalRequirements = useMemo(
    () => (reqQ.data ?? []).filter((r) => r.required_for_provider_approval),
    [reqQ.data],
  );

  const submitRequest = async () => {
    if (!service || !providerId || nurseOnlyRefused) return;
    setErrorText("");
    if (elderCare) {
      if (!elderCareTermsInputValid(careType, { allowCompanions })) {
        setError(true);
        return;
      }
      setTermsBusy(true);
      try {
        await saveProviderElderCareTerms(supabase, {
          care_type: careType,
          skills: elderSkillsForCareType(elderSkills, careType),
        });
        await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
      } catch (e) {
        const key = rpcErrorKey(e);
        if (key !== "common.somethingWentWrong") setErrorText(t(key, rpcErrorParams(e)));
        else setError(true);
        setTermsBusy(false);
        return;
      }
      setTermsBusy(false);
    }
    const payload: Record<string, unknown> = {};
    if (tutoring) {
      const teachingError = validateTeachingGroups(teachingGroups);
      if (teachingError) {
        setError(true);
        return;
      }
      payload.teaching_groups = teachingGroups;
    } else if (service.provider_pricing_allowed) {
      const min = priceMin;
      const max = priceMax;
      const value = price ?? min ?? 0;
      if (companionRangePending || !isPriceInRange(value, min, max)) {
        setError(true);
        return;
      }
      payload.price_override = value;
    }
    if (babysitting) {
      if (maxChildren < 1 || maxChildren > 6) {
        setError(true);
        return;
      }
      payload.max_children_per_booking = maxChildren;
      if (ageChips.length > 0) {
        payload.age_group_capabilities = buildAgeGroupsFromChips(ageChips, {}, {});
      }
    }
    const fulfillmentPayload = buildRequirementFulfillmentPayload(
      approvalRequirements.map((r) => r.id),
      fulfillQ.data ?? [],
    );
    for (const req of approvalRequirements) {
      const row = fulfillmentPayload.find((f) => f.requirement_id === req.id);
      if (req.evidence_required && !row?.evidence_storage_path) {
        setError(true);
        return;
      }
    }
    if (fulfillmentPayload.length) payload.requirement_fulfillments = fulfillmentPayload;

    setError(false);
    setErrorText("");
    submit.mutate(
      {
        serviceId: String(service.id),
        payload,
        idempotencyKey,
      },
      {
        onSuccess: () => {
          setIdempotencyKey(randomUUID());
          router.back();
        },
        onError: (e) => {
          const key = rpcErrorKey(e);
          if (key !== "common.somethingWentWrong") setErrorText(t(key, rpcErrorParams(e)));
        },
      },
    );
  };

  return (
    <Page
      title={t("pro.serviceRequest.pageTitle")}
      header={<ProviderHeader title={t("pro.serviceRequest.pageTitle")} />}
      queries={[providerQ, servicesQ]}
      backgroundColor={colors.surface2}
      contentStyle={{ gap: space.lg }}
    >
      <QueryState query={providerQ}>
        {providerQ.data?.onboarding_status !== "APPROVED" ? (
          <Text>{t("pro.serviceRequest.notApproved")}</Text>
        ) : readFailed(servicesQ) || servicesQ.isPending ? (
          <QueryState query={servicesQ} skeleton="detail" />
        ) : !service ? (
          <Text>{t("pro.serviceRequest.serviceUnavailable")}</Text>
        ) : nurseOnlyRefused ? (
          <Text testID="nurse-only-service">{t("common.rpcErrors.elderCareNurseOnlyService")}</Text>
        ) : (
          <>
            <Text weight="bold">{localized(service, i18n.language)}</Text>
            <Text tone="muted">
              {t("pro.serviceRequest.intro", { service: localized(service, i18n.language) })}
            </Text>
            {tutoring && providerId ? (
              <ServiceRequestTeachingDraft
                initial={prefill}
                service={service as Parameters<typeof ServiceRequestTeachingDraft>[0]["service"]}
                groups={teachingGroups}
                onChangeGroups={setTeachingGroups}
              />
            ) : null}
            {!tutoring && service.provider_pricing_allowed ? (
              companionRangePending ? (
                companionRangeQ.isError ? (
                  <View style={{ gap: space.sm }} testID="companion-range-error">
                    <Text tone="danger">{t("common.somethingWentWrong")}</Text>
                    <Button
                      variant="secondary"
                      label={t("common.retry")}
                      onPress={() => void companionRangeQ.refetch()}
                    />
                  </View>
                ) : (
                  <Text tone="muted" testID="companion-range-loading">
                    {t("common.loading")}
                  </Text>
                )
              ) : (
                <ProviderPriceStepper
                  min={priceMin}
                  max={priceMax}
                  value={price ?? priceMin ?? 0}
                  onChange={setPrice}
                  unitLabel={formatProviderPriceUnit(t, service)}
                />
              )
            ) : null}
            {elderCare ? (
              <View style={{ gap: space.md }}>
                <Text weight="bold">{t("pro.serviceRequest.elderCareTitle")}</Text>
                <Text tone="muted">{t("pro.serviceRequest.elderCareHint")}</Text>
                <Text weight="bold">{t("providerSetup.elderCareType")}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                  {elderCareTypeOptions.map((type) => (
                    <Button
                      key={type}
                      variant={careType === type ? "primary" : "secondary"}
                      label={t(`providerSetup.elderCareTypes.${type}`)}
                      onPress={() => {
                        // The price range depends on the type, so the picked price starts again.
                        setCareType(type);
                        setPrice(null);
                      }}
                    />
                  ))}
                </View>
                {careType ? (
                  <Text size="sm" tone="muted" testID="elder-care-type-hint">
                    {t(
                      careType === "nurse"
                        ? "providerApply.wizard.careNurseHint"
                        : "providerApply.wizard.careCompanionHint",
                    )}
                  </Text>
                ) : null}
                <Text weight="bold">{t("providerSetup.elderCareSkills")}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                  {elderSkillsForCareType(ELDER_PROVIDER_SKILLS, careType).map((skill) => {
                    const on = elderSkills.includes(skill);
                    return (
                      <Button
                        key={skill}
                        variant={on ? "primary" : "secondary"}
                        label={t(`elderCareBooking.skills.${skill}`)}
                        onPress={() =>
                          setElderSkills((skills) =>
                            on ? skills.filter((s) => s !== skill) : [...skills, skill],
                          )
                        }
                      />
                    );
                  })}
                </View>
              </View>
            ) : null}
            {babysitting ? (
              <View style={{ gap: space.md }}>
                <Field
                  label={t("pro.serviceRequest.maxChildren")}
                  value={String(maxChildren)}
                  keyboardType="number-pad"
                  onChangeText={(value) => setMaxChildren(Number(value) || 1)}
                />
                <Text weight="bold">{t("pro.serviceRequest.babysittingTitle")}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                  {AGE_GROUP_CHIP_IDS.map((chip) => {
                    const on = ageChips.includes(chip);
                    return (
                      <Button
                        key={chip}
                        variant={on ? "primary" : "secondary"}
                        label={t(`pro.onboardingWizard.ageGroupChips.${chip}`)}
                        onPress={() =>
                          setAgeChips((ids) =>
                            on ? ids.filter((id) => id !== chip) : [...ids, chip],
                          )
                        }
                      />
                    );
                  })}
                </View>
              </View>
            ) : null}
            {approvalRequirements.length > 0 && providerId ? (
              <View style={{ gap: space.md }}>
                <Text weight="bold">{t("providerProfilePolish.requirements")}</Text>
                {approvalRequirements.map((req) => {
                  const mine = (fulfillQ.data ?? []).find((f) => f.requirement_id === req.id);
                  return (
                    <DocumentUploadCard
                      key={req.id}
                      title={i18n.language.startsWith("ar") ? req.name_ar : req.name_en}
                      statusLabel={
                        mine?.evidence_storage_path
                          ? t("pro.serviceRequest.evidenceUploaded")
                          : t("pro.profile.uploadEvidence")
                      }
                      captured={!!mine?.evidence_storage_path}
                      onPick={async (file) => {
                        await uploadRequirementEvidence(providerId, req.id, file);
                        await qc.invalidateQueries({
                          queryKey: ["my-requirement-fulfillments", providerId],
                        });
                      }}
                    />
                  );
                })}
              </View>
            ) : null}
            <Button
              label={t("pro.serviceRequest.submit")}
              loading={submit.isPending || termsBusy}
              onPress={() => void submitRequest()}
            />
          </>
        )}
      </QueryState>
      {errorText ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {errorText}
        </Text>
      ) : (
        <ActionError error={error || submit.isError} />
      )}
      <QueryState query={mineQ} />
    </Page>
  );
}
