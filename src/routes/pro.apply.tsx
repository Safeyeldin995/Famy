import { readFailed } from "@/lib/query/readPolicy";
import { toast } from "sonner";
import { applyStepSearch } from "@/lib/provider/applyStepSearch";
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ProviderApplyFlow } from "@/components/provider/ProviderApplyFlow";
import {
  applyBabysittingPayload,
  applyPersonalPayload,
  careTermsToSave,
  servicesToRemove,
  type ApplyDraft,
  type ApplyService,
} from "@/lib/provider/applyDraft";
import { isEgyptGovernorateCode } from "@/lib/geo/egyptGovernorates";
import { saveProviderElderCareTerms } from "@/lib/provider/elderCareTerms";
import { selectedIncludesElderCare } from "@/lib/provider/applyElderCare";
import {
  applyResumeStep,
  fetchProviderSubmittable,
  requirementCodes,
} from "@/lib/provider/applyServerMissing";
import { useProviderSubmittable } from "@/lib/provider/useProviderSubmittable";
import {
  useElderCareAllowCompanions,
  useElderCareCompanionPriceRange,
} from "@/lib/db/settings-queries";
import { companionGateStatus } from "@/lib/provider/companionGate";
import { QueryError } from "@/components/famio/QueryError";
import {
  useMyProvider,
  useMyRequirementFulfillments,
  useProviderDocuments,
  useRequirementsForServices,
  useSetProviderPrice,
} from "@/lib/db/provider-queries";
import {
  useActiveZones,
  usePhase1Services,
  useOnboardingSnapshot,
  useMySavedSelections,
  useSaveOnboardingSection,
  useSubmitOnboarding,
  useSecureUploadDocument,
  useChildAgeGroups,
} from "@/lib/provider/onboarding-queries";
import { needsServicePrice } from "@/lib/provider/priceOptions";
import { defaultWorkingHours, saveDefaultHoursWithRetry } from "@/lib/provider/setupHelpers";
import { useReplaceAvailability } from "@/lib/db/provider-queries";
import { supabase } from "@/integrations/supabase/client";
import { providerApplyBootstrapLoading } from "@/lib/provider/providerApplyBootstrap";
import { normalizeApplyWorkMode } from "@/lib/provider/applyWorkMode";
import { nursingCapturedFromDocuments } from "@/lib/provider/applyElderCare";
import { ApplyTeachingSetup } from "@/components/provider/ApplyTeachingSetup";
import { inferApplyWorkType } from "@/lib/provider/applyWorkType";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";

export const Route = createFileRoute("/pro/apply")({
  validateSearch: applyStepSearch,
  component: ProviderApplyRoute,
});
function ProviderApplyRoute() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { step } = Route.useSearch();
  const qc = useQueryClient();
  const provider = useMyProvider();
  const snapshot = useOnboardingSnapshot();
  const services = usePhase1Services();
  const zones = useActiveZones();
  const selections = useMySavedSelections(provider.data?.id);
  const docs = useProviderDocuments(provider.data?.id);
  // care_type is not in the generated column list, so it is read on its own.
  const careType = useQuery({
    queryKey: ["provider-care-type", provider.data?.id],
    enabled: !!provider.data?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("providers")
        .select("care_type" as never)
        .eq("id", provider.data!.id)
        .maybeSingle();
      return ((data as { care_type?: string | null } | null)?.care_type ?? null) as string | null;
    },
  });
  const selectedServiceIds =
    selections.data?.services
      .map((s) => s.service_id)
      .filter((id) => services.data?.some((s) => s.id === id)) ?? [];
  const applyRequirements = useRequirementsForServices(selectedServiceIds);
  const requirementFulfillments = useMyRequirementFulfillments(provider.data?.id);
  const save = useSaveOnboardingSection();
  const submit = useSubmitOnboarding();
  const price = useSetProviderPrice();
  const allowCompanionsQ = useElderCareAllowCompanions();
  const companionRangeQ = useElderCareCompanionPriceRange();
  const companionRange = allowCompanionsQ.data ? (companionRangeQ.data ?? null) : null;
  // The opening step and autosave depend on the flag and range, so wait for both.
  const companionGate = companionGateStatus(allowCompanionsQ, companionRangeQ);
  const companionError = companionGate === "error";
  const companionLoading = companionGate === "loading";
  const upload = useSecureUploadDocument();
  const replaceAvailability = useReplaceAvailability();
  const started = useRef(false);
  // The opening step is decided once; refetches after an autosave must never move the applicant.
  const opening = useRef<{ requested: number | undefined; step: 1 | 2 | 3 } | null>(null);
  const start = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("provider_start_onboarding");
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["my-provider"] });
      await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
    },
  });
  useEffect(() => {
    if (provider.isSuccess && !provider.data && !started.current) {
      started.current = true;
      start.mutate();
    }
  }, [provider.isSuccess, provider.data, start.mutate]);
  const ageGroups = useChildAgeGroups();
  // What the server still misses (provider_onboarding_requirements): the opening step.
  const submittable = useProviderSubmittable(provider.data?.id ?? "", !!provider.data?.id);
  const bootstrapQueries = [
    provider,
    snapshot,
    services,
    zones,
    selections,
    docs,
    ageGroups,
    submittable,
  ];
  const queries = [...bootstrapQueries, applyRequirements];
  if (start.isError || companionError || queries.some(readFailed))
    return (
      <QueryError
        onRetry={() => {
          if (start.isError) start.mutate();
          else {
            queries.forEach((q) => void q.refetch());
            void allowCompanionsQ.refetch();
            void companionRangeQ.refetch();
          }
        }}
      />
    );
  if (!provider.data || companionLoading || providerApplyBootstrapLoading(bootstrapQueries))
    return (
      <div className="apply-ui apply-screen p-5" role="status">
        {t("providerApply.loading")}
      </div>
    );
  if (
    provider.data.onboarding_status !== "DRAFT" &&
    provider.data.onboarding_status !== "NEEDS_CHANGES"
  )
    return <Navigate to="/pro" replace />;
  const snapshotData = snapshot.data as {
    profile?: { full_name?: string; avatar_url?: string | null };
    details?: { accuracy_confirmed_at?: string; date_of_birth?: string; gender?: string | null };
    provider?: { elder_care_skills?: string[] | null; max_children_per_booking?: number | null };
    age_group_capabilities?: {
      code: string;
      years_experience?: number | null;
      note?: string | null;
    }[];
  };
  const savedServices = selections.data!.services;
  const serviceRows = services.data!;
  const initial: ApplyDraft = {
    name: snapshotData.profile?.full_name ?? provider.data.profile?.full_name ?? "",
    mode: normalizeApplyWorkMode(provider.data.offering_mode),
    governorate: provider.data.governorate ?? "",
    zones: selections
      .data!.zones.map((z) => z.zone_id)
      .filter((id) => zones.data!.some((z) => z.id === id)),
    services: savedServices
      .map((s) => s.service_id)
      .filter((id) => serviceRows.some((s) => s.id === id)),
    prices: Object.fromEntries(savedServices.map((s) => [s.service_id, s.price_override])),
    front: docs.data!.some((d) => d.type === "id_card_front" && d.status !== "rejected"),
    back: docs.data!.some((d) => d.type === "id_card_back" && d.status !== "rejected"),
    agreed: !!snapshotData.details?.accuracy_confirmed_at,
    careType: careType.data === "nurse" || careType.data === "companion" ? careType.data : null,
    birthDate: snapshotData.details?.date_of_birth ?? "",
    hasPhoto: !!snapshotData.profile?.avatar_url,
    maxChildren: snapshotData.provider?.max_children_per_booking ?? null,
    ageGroups: (snapshotData.age_group_capabilities ?? []).map((row) => row.code),
    gender: snapshotData.details?.gender ?? "",
    ...nursingCapturedFromDocuments(docs.data ?? []),
  };
  const persist = async (saveStep: number, draft: ApplyDraft, options?: { autosave?: boolean }) => {
    const providerId = provider.data!.id;
    const quiet = !!options?.autosave;
    if (saveStep === 1) {
      await save.mutateAsync({
        section: "personal",
        payload: applyPersonalPayload(draft),
      });
      if (isEgyptGovernorateCode(draft.governorate)) {
        const gov = await supabase.rpc(
          "set_my_governorate" as never,
          { p_governorate: draft.governorate } as never,
        );
        if (gov.error) throw gov.error;
      }
      if (!quiet) await qc.invalidateQueries({ queryKey: ["my-provider"] });
    } else if (saveStep === 2) {
      const mode = await supabase.rpc(
        "provider_update_offering_mode" as never,
        { p_offering_mode: draft.mode } as never,
      );
      if (mode.error) throw mode.error;
      // Online only needs no service zone; at-home work keeps the chosen zones.
      await save.mutateAsync({
        section: "coverage",
        payload: { zone_ids: draft.mode === "online" ? [] : draft.zones },
      });
      // The care type comes first: the server checks the services (the home nursing visit is for
      // nurses only) and the price against it.
      const careTerms = careTermsToSave(draft, serviceRows as ApplyService[], savedServices);
      if (careTerms) {
        const skills = (snapshot.data as { provider?: { elder_care_skills?: string[] | null } })
          ?.provider?.elder_care_skills;
        await saveProviderElderCareTerms(supabase, { care_type: careTerms, skills: skills ?? [] });
      }
      await save.mutateAsync({ section: "services", payload: { service_ids: draft.services } });
      // Read the server rows again: a quiet autosave or a work type change may have changed them.
      const fresh = await selections.refetch();
      const current = fresh.data?.services ?? savedServices;
      for (const serviceId of servicesToRemove(current, serviceRows, draft.services)) {
        const { error } = await supabase.rpc("provider_remove_onboarding_service", {
          p_service_id: serviceId,
        });
        if (error) throw error;
      }
      // Elder care: the gender is required before submit and approval (nurse verification).
      if (selectedIncludesElderCare(serviceRows, draft.services) && draft.gender) {
        await save.mutateAsync({
          section: "personal",
          payload: { legal_name: draft.name, gender: draft.gender },
        });
      }
      // Babysitting details: the server needs them before submit and approval.
      const withBabysitting = serviceRows.some(
        (s) =>
          draft.services.includes(s.id) && (s as ApplyService).category?.slug === "babysitting",
      );
      // Save what is on screen, also no age group: the server then reports it missing.
      if (withBabysitting) {
        await save.mutateAsync({
          section: "experience",
          payload: applyBabysittingPayload(draft, snapshotData.age_group_capabilities),
        });
      }
      for (const service of serviceRows) {
        if (draft.services.includes(service.id) && needsServicePrice(service))
          await price.mutateAsync({
            providerId,
            serviceId: service.id,
            price: draft.prices[service.id] ?? null,
          });
      }
      if (!quiet) await qc.invalidateQueries({ queryKey: ["provider-saved-selections"] });
    } else {
      await save.mutateAsync({ section: "review", payload: { confirmed: draft.agreed } });
      const result = await submit.mutateAsync();
      if (!result.already_submitted && !provider.data!.submitted_at) {
        toast.success(t("providerComplete.title"), {
          description: t("providerComplete.message"),
          duration: 10000,
        });
      }
      // The application is sent; the hours get one retry. If both fail, the
      // status screen shows «حدد مواعيد عملك» (it sees no working hours).
      await saveDefaultHoursWithRetry(async () => {
        const existing = await supabase
          .from("availability_rules")
          .select("id")
          .eq("provider_id", provider.data!.id)
          .limit(1);
        if (existing.error) throw existing.error;
        if (!existing.data.length)
          await replaceAvailability.mutateAsync({
            providerId: provider.data!.id,
            rules: defaultWorkingHours(),
          });
      });
      await qc.invalidateQueries({ queryKey: ["provider-availability", provider.data!.id] });
      await navigate({ to: "/pro", replace: true });
    }
  };
  // A returning applicant continues where they stopped, unless a link asks for a step.
  const computedStep = step ?? applyResumeStep(requirementCodes(submittable.data));
  if (!opening.current || opening.current.requested !== step)
    opening.current = { requested: step, step: computedStep };
  const startStep = opening.current.step;
  const workType = inferApplyWorkType(serviceRows as ApplyService[], initial.services);
  const teachingServiceRows = (serviceRows as ApplyService[]).filter(
    (s) => initial.services.includes(s.id) && isTutoringCategorySlug(s.category?.slug),
  );
  const teachingDraftUnsaved = useRef(false);
  return (
    <ProviderApplyFlow
      key={step ?? 0}
      initialStep={startStep}
      initial={initial}
      services={serviceRows as ApplyService[]}
      zones={zones.data!}
      lockedServices={savedServices.filter((s) => s.status === "approved").map((s) => s.service_id)}
      onSave={persist}
      initialMissing={requirementCodes(submittable.data)}
      loadMissing={async () =>
        requirementCodes(await fetchProviderSubmittable(supabase, provider.data!.id))
      }
      teachingDraftUnsaved={teachingDraftUnsaved}
      teachingSetup={
        workType === "teacher" && teachingServiceRows.length ? (
          <ApplyTeachingSetup
            providerId={provider.data!.id}
            services={teachingServiceRows}
            onChanged={() => void submittable.refetch()}
            onUnsavedDraftChange={(unsaved) => {
              teachingDraftUnsaved.current = unsaved;
            }}
          />
        ) : null
      }
      companionRange={companionRange}
      ageGroupOptions={ageGroups.data ?? []}
      onCapture={async (type, file) => {
        await upload.mutateAsync({ type, file });
      }}
      onPhoto={async (file) => {
        const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase();
        if (!["jpg", "jpeg", "png"].includes(ext) || file.size > 10 * 1024 * 1024)
          throw new Error("photo");
        const path = `${provider.data!.profile_id}/avatar-${crypto.randomUUID()}.${ext === "jpeg" ? "jpg" : ext}`;
        const up = await supabase.storage
          .from("avatars")
          .upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) throw up.error;
        const profile = await supabase
          .from("profiles")
          .update({ avatar_url: path })
          .eq("id", provider.data!.profile_id);
        if (profile.error) throw profile.error;
        await upload.mutateAsync({ type: "profile_photo", file });
        await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
      }}
    />
  );
}
