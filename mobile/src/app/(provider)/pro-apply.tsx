import { hasAnswer } from "@shared/query/readPolicy";
import { useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { providerHeaderShowsBack } from "@/lib/provider/providerHeaderBack";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { defaultWorkingHours, saveDefaultHoursWithRetry } from "@shared/provider/setupHelpers";
import { isEgyptGovernorateCode } from "@shared/geo/egyptGovernorates";
import {
  useElderCareAllowCompanions,
  useElderCareCompanionPriceRange,
} from "@/lib/settingsQueries";
import { companionGateStatus } from "@shared/provider/companionGate";
import { saveProviderElderCareTerms } from "@shared/provider/elderCareTerms";
import {
  applyBabysittingPayload,
  applyPersonalPayload,
  careTermsToSave,
  needsServicePrice,
  normalizeApplyWorkMode,
  type ApplyDraft,
  servicesToRemove,
} from "@/lib/provider/applyDraft";
import {
  nursingCapturedFromDocuments,
  selectedIncludesElderCare,
} from "@shared/provider/applyElderCare";
import {
  clearSavedApplyDraft,
  loadSavedApplyDraft,
  mergeSavedApplyDraft,
  storeApplyDraft,
  type SavedApplyDraft,
} from "@/lib/provider/applyAutosave";
import { uploadAvatar } from "@/lib/provider/documentUpload";
import {
  applyResumeStep,
  fetchProviderSubmittable,
  requirementCodes,
} from "@shared/provider/applyServerMissing";
import { useProviderSubmittable } from "@/lib/provider/proHomeQueries";
import { ProviderApplyFlow } from "@/ui/provider/ProviderApplyFlow";
import {
  useActiveZones,
  useMySavedSelections,
  useOnboardingSnapshot,
  usePhase1Services,
  useSaveOnboardingSection,
  useSecureUploadDocument,
  useStartOnboarding,
  useSubmitOnboarding,
  useChildAgeGroups,
} from "@/lib/provider/onboardingQueries";
import { useProviderDocuments, useSetProviderPrice } from "@/lib/provider/profileQueries";
import { useMyProvider, useReplaceAvailability } from "@/lib/provider/queries";
import { supabase } from "@/lib/supabase";
import { Page, QueryState } from "@/ui/Page";
import { combineQueries } from "@/ui/combineQueries";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { ProviderAccountMenu } from "@/ui/provider/ProviderAccountMenu";

export default function ProApplyScreen() {
  const { t } = useTranslation();
  const { step: stepParam } = useLocalSearchParams<{ step?: string }>();
  const requestedStep = Number(stepParam)
    ? (Math.min(3, Math.max(1, Number(stepParam))) as 1 | 2 | 3)
    : null;
  const qc = useQueryClient();
  const providerQ = useMyProvider();
  const provider = providerQ.data as Record<string, unknown> | null | undefined;
  const snapshot = useOnboardingSnapshot();
  const services = usePhase1Services();
  const zones = useActiveZones();
  const selections = useMySavedSelections(provider?.id as string | undefined);
  const docs = useProviderDocuments(provider?.id as string | undefined);
  const save = useSaveOnboardingSection();
  const submit = useSubmitOnboarding();
  const price = useSetProviderPrice();
  const allowCompanionsQ = useElderCareAllowCompanions();
  const companionRangeQ = useElderCareCompanionPriceRange();
  const companionRange = allowCompanionsQ.data ? (companionRangeQ.data ?? null) : null;
  const companionRangeStatus = companionGateStatus(allowCompanionsQ, companionRangeQ);
  const replaceAvailability = useReplaceAvailability();
  const upload = useSecureUploadDocument();
  const start = useStartOnboarding();
  const started = useRef(false);
  const teachingDraftUnsaved = useRef(false);
  const [savedDraft, setSavedDraft] = useState<SavedApplyDraft | null | undefined>(undefined);
  const providerId = provider?.id as string | undefined;

  // The copy kept on this phone brings back the same step and the same values after a restart.
  useEffect(() => {
    if (!providerId) return;
    let live = true;
    void loadSavedApplyDraft(providerId).then((value) => {
      if (live) setSavedDraft(value);
    });
    return () => {
      live = false;
    };
  }, [providerId]);

  useEffect(() => {
    if (providerQ.isSuccess && !provider && !started.current) {
      started.current = true;
      start.mutate();
    }
  }, [providerQ.isSuccess, provider, start]);

  const ageGroups = useChildAgeGroups();
  // What the server still misses (provider_onboarding_requirements): the opening step.
  const submittable = useProviderSubmittable(providerId, !!providerId);
  const bootstrapQueries = [
    providerQ,
    snapshot,
    services,
    zones,
    selections,
    docs,
    ageGroups,
    submittable,
  ];
  const queries = bootstrapQueries;
  const status = provider?.onboarding_status as string | undefined;
  const dataReady =
    !!provider &&
    savedDraft !== undefined &&
    companionRangeStatus === "ready" &&
    bootstrapQueries.every(hasAnswer);
  const redirectHome = !!provider && !!status && status !== "DRAFT" && status !== "NEEDS_CHANGES";

  useEffect(() => {
    if (redirectHome) router.replace("/pro-setup-home");
  }, [redirectHome]);

  const bootstrapping = providerQ.isSuccess && !provider && !start.isError;
  const bootstrapState = combineQueries(bootstrapQueries);
  const awaitingLocal = !!provider && savedDraft === undefined;
  const gateQuery = {
    isError: bootstrapState.isError || start.isError || companionRangeStatus === "error",
    isPending:
      bootstrapState.isLoading ||
      bootstrapping ||
      start.isPending ||
      awaitingLocal ||
      companionRangeStatus === "loading",
    isLoading:
      bootstrapState.isLoading ||
      bootstrapping ||
      start.isPending ||
      awaitingLocal ||
      companionRangeStatus === "loading",
    refetch: () => {
      if (start.isError) {
        // Keep the latch set: the retry is started here, so the effect must not start a second one.
        started.current = true;
        start.reset();
        start.mutate();
      }
      void allowCompanionsQ.refetch();
      void companionRangeQ.refetch();
      return bootstrapState.refetch();
    },
  };

  if (redirectHome) return null;

  const persist = async (saveStep: number, draft: ApplyDraft, options?: { autosave?: boolean }) => {
    const providerId = provider!.id as string;
    const quiet = !!options?.autosave;
    const serviceRows = services.data!;
    if (saveStep === 1) {
      await save.mutateAsync({
        section: "personal",
        payload: applyPersonalPayload(draft),
      });
      if (isEgyptGovernorateCode(draft.governorate)) {
        const gov = await supabase.rpc(
          "set_my_governorate" as never,
          {
            p_governorate: draft.governorate,
          } as never,
        );
        if (gov.error) throw gov.error;
      }
      if (!quiet) await qc.invalidateQueries({ queryKey: ["my-provider"] });
    } else if (saveStep === 2) {
      const mode = await supabase.rpc("provider_update_offering_mode", {
        p_offering_mode: draft.mode,
      });
      if (mode.error) throw mode.error;
      // Online only needs no service zone; at-home work keeps the chosen zones.
      await save.mutateAsync({
        section: "coverage",
        payload: { zone_ids: draft.mode === "online" ? [] : draft.zones },
      });
      // The care type comes first: the server checks the services (the home nursing visit is for
      // nurses only) and the price against it.
      const careTerms = careTermsToSave(
        draft,
        serviceRows as import("@/lib/provider/applyDraft").ApplyService[],
        selections.data!.services,
      );
      if (careTerms) {
        const skills = (
          snapshot.data as { provider?: { elder_care_skills?: string[] | null } } | undefined
        )?.provider?.elder_care_skills;
        await saveProviderElderCareTerms(supabase, { care_type: careTerms, skills: skills ?? [] });
      }
      await save.mutateAsync({ section: "services", payload: { service_ids: draft.services } });
      // Read the server rows again: a quiet autosave may have changed them since the last fetch.
      const fresh = await selections.refetch();
      const savedServices = fresh.data?.services ?? selections.data!.services;
      for (const serviceId of servicesToRemove(savedServices, serviceRows, draft.services)) {
        const { error } = await supabase.rpc("provider_remove_onboarding_service", {
          p_service_id: serviceId,
        });
        if (error) throw error;
      }
      const withElderCare = selectedIncludesElderCare(
        serviceRows as import("@/lib/provider/applyDraft").ApplyService[],
        draft.services,
      );
      // Same server rules as the web wizard (provider_onboarding_requirements): elder care
      // needs a gender, babysitting needs max children and at least one age group.
      if (withElderCare && draft.gender) {
        await save.mutateAsync({
          section: "personal",
          payload: { legal_name: draft.name, gender: draft.gender },
        });
      }
      const withBabysitting = (
        serviceRows as import("@/lib/provider/applyDraft").ApplyService[]
      ).some((s) => draft.services.includes(s.id) && s.category?.slug === "babysitting");
      // Save what is on screen, also no age group: the server then reports it missing.
      if (withBabysitting) {
        await save.mutateAsync({
          section: "experience",
          payload: applyBabysittingPayload(
            draft,
            (
              snapshot.data as {
                age_group_capabilities?: {
                  code: string;
                  years_experience?: number | null;
                  note?: string | null;
                }[];
              }
            )?.age_group_capabilities,
          ),
        });
      }
      for (const service of serviceRows as import("@/lib/provider/applyDraft").ApplyService[]) {
        if (draft.services.includes(service.id) && needsServicePrice(service)) {
          await price.mutateAsync({
            providerId,
            serviceId: service.id,
            price: draft.prices[service.id] ?? null,
          });
        }
      }
      if (!quiet) await qc.invalidateQueries({ queryKey: ["provider-saved-selections"] });
    } else {
      await save.mutateAsync({ section: "review", payload: { confirmed: draft.agreed } });
      await submit.mutateAsync();
      // The application is sent; the hours get one retry. If both fail, the
      // status screen shows «حدد مواعيد عملك» (it sees no working hours).
      await saveDefaultHoursWithRetry(async () => {
        const existing = await supabase
          .from("availability_rules")
          .select("id")
          .eq("provider_id", providerId)
          .limit(1);
        if (existing.error) throw existing.error;
        if (!existing.data?.length) {
          await replaceAvailability.mutateAsync({
            providerId,
            rules: defaultWorkingHours(),
          });
        }
      });
      await qc.invalidateQueries({ queryKey: ["provider-availability", providerId] });
      await clearSavedApplyDraft(providerId);
      router.replace("/pro-setup-home");
    }
  };

  let flow = null;
  if (dataReady) {
    const snapshotData = snapshot.data as {
      profile?: { full_name?: string; avatar_url?: string | null };
      details?: { accuracy_confirmed_at?: string; date_of_birth?: string; gender?: string | null };
      provider?: { elder_care_skills?: string[] | null; max_children_per_booking?: number | null };
      age_group_capabilities?: { code: string }[];
    };
    const profile = provider!.profile as { full_name?: string } | undefined;
    const savedServices = selections.data!.services;
    const serviceRows = services.data!;
    const initialServer: ApplyDraft = {
      name: snapshotData.profile?.full_name ?? profile?.full_name ?? "",
      mode: normalizeApplyWorkMode(provider!.offering_mode),
      governorate: typeof provider!.governorate === "string" ? provider!.governorate : "",
      zones: selections
        .data!.zones.map((z: { zone_id: string }) => z.zone_id)
        .filter((id: string) => zones.data!.some((z: { id: string }) => z.id === id)),
      services: savedServices
        .map((s: { service_id: string }) => s.service_id)
        .filter((id: string) => serviceRows.some((s: { id: string }) => s.id === id)),
      prices: Object.fromEntries(
        savedServices.map((s: { service_id: string; price_override: number | null }) => [
          s.service_id,
          s.price_override,
        ]),
      ),
      front: docs.data!.some(
        (d: { type: string; status: string }) =>
          d.type === "id_card_front" && d.status !== "rejected",
      ),
      back: docs.data!.some(
        (d: { type: string; status: string }) =>
          d.type === "id_card_back" && d.status !== "rejected",
      ),
      agreed: !!snapshotData.details?.accuracy_confirmed_at,
      careType:
        provider!.care_type === "nurse" || provider!.care_type === "companion"
          ? provider!.care_type
          : null,
      birthDate: snapshotData.details?.date_of_birth ?? "",
      hasPhoto: !!snapshotData.profile?.avatar_url,
      maxChildren: snapshotData.provider?.max_children_per_booking ?? null,
      ageGroups: (snapshotData.age_group_capabilities ?? []).map((row) => row.code),
      gender: snapshotData.details?.gender ?? "",
      ...nursingCapturedFromDocuments(docs.data ?? []),
    };
    const merged = mergeSavedApplyDraft(initialServer, savedDraft ?? null, {
      services: serviceRows.map((s: { id: string }) => s.id),
      zones: zones.data!.map((z: { id: string }) => z.id),
    });
    // A returning applicant continues where they stopped, unless a link asks for a step.
    const missingAtOpen = requirementCodes(submittable.data);
    const step = requestedStep ?? savedDraft?.step ?? applyResumeStep(missingAtOpen);
    const pageTitle = t("providerApply.checklist");
    flow = (
      <ProviderApplyFlow
        key={requestedStep ?? 0}
        initialStep={step}
        initial={merged}
        services={serviceRows as import("@/lib/provider/applyDraft").ApplyService[]}
        zones={zones.data!}
        lockedServices={savedServices
          .filter((s: { status: string }) => s.status === "approved")
          .map((s: { service_id: string }) => s.service_id)}
        onSave={persist}
        initialMissing={missingAtOpen}
        loadMissing={async () =>
          requirementCodes(await fetchProviderSubmittable(supabase, provider!.id as string))
        }
        providerId={provider!.id as string}
        teachingDraftUnsaved={teachingDraftUnsaved}
        onTeachingChanged={() => void submittable.refetch()}
        companionRange={companionRange}
        ageGroupOptions={ageGroups.data ?? []}
        companionRangeStatus={companionRangeStatus}
        onRetryCompanionRange={() => void companionRangeQ.refetch()}
        onDraftChange={(draftStep, draft) =>
          void storeApplyDraft(provider!.id as string, draftStep, draft)
        }
        onCapture={async (type, file) => {
          await upload.mutateAsync({ type, file });
        }}
        onPhoto={async (file) => {
          await uploadAvatar(provider!.profile_id as string, file);
          await upload.mutateAsync({ type: "profile_photo", file });
          await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
        }}
        frame={({ body, footer, scrollRef }) => (
          <Page
            title={pageTitle}
            queries={queries}
            footer={footer}
            scrollViewRef={scrollRef}
            header={
              <ProviderHeader
                title={pageTitle}
                action={<ProviderAccountMenu />}
                hideBack={!providerHeaderShowsBack(router.canGoBack())}
              />
            }
          >
            {body}
          </Page>
        )}
      />
    );
  }

  if (flow) return flow;

  return (
    <Page
      title={t("providerApply.checklist")}
      queries={queries}
      header={
        <ProviderHeader
          title={t("providerApply.checklist")}
          action={<ProviderAccountMenu />}
          hideBack={!providerHeaderShowsBack(router.canGoBack())}
        />
      }
    >
      <QueryState query={gateQuery}>{null}</QueryState>
    </Page>
  );
}
