import { hasAnswer } from "@shared/query/readPolicy";
import { router, useLocalSearchParams } from "expo-router";
import { colors, space } from "@/ui/theme";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { mergeExperiencePayload, type SetupSnapshot } from "@shared/provider/setupHelpers";
import type { OnboardingReference } from "@shared/provider/onboardingReferences";
import {
  useChildAgeGroups,
  useMyReferences,
  useMySavedSelections,
  useOnboardingSnapshot,
  usePhase1Services,
  useSaveOnboardingSection,
  useSecureUploadDocument,
} from "@/lib/provider/onboardingQueries";
import { uploadAvatar, type PickedFile } from "@/lib/provider/documentUpload";
import {
  useMyProvider,
  useProviderAvailability,
  useReplaceAvailability,
} from "@/lib/provider/queries";
import { SetupItemForm, ReviewLockBanner } from "@/ui/provider/SetupItemForm";
import { isSetupItemLocked } from "@/lib/provider/reviewLock";
import { View } from "react-native";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { TeachingGroupsSetup } from "@/ui/provider/TeachingGroupsSetup";
import { CredentialsEditor } from "@/ui/provider/CredentialsEditor";
import { readDemandPrefill } from "@shared/provider/tutorDemandInsights";
import { Page, QueryState } from "@/ui/Page";
import { combineQueries } from "@/ui/combineQueries";
import { isTutoringCategorySlug } from "@shared/tutoring/teachingCapabilities";
import { supabase } from "@/lib/supabase";

const SETUP_ITEMS = [
  "photo",
  "about",
  "babysitting",
  "elder-care",
  "subjects",
  "reference",
  "personal",
  "hours",
  "education",
  "experience",
  "certificates",
] as const;

const CREDENTIAL_ITEMS = ["education", "experience", "certificates"] as const;
type CredentialItem = (typeof CREDENTIAL_ITEMS)[number];
const isCredentialItem = (item: string): item is CredentialItem =>
  (CREDENTIAL_ITEMS as readonly string[]).includes(item);

type SelectedSetupService = {
  id: string;
  slug?: string | null;
  pricing_model?: string | null;
  duration_min?: number | null;
  fixed_start_time?: string | null;
  category?: { slug?: string };
};

export default function ProSetupItemScreen() {
  const params = useLocalSearchParams<{
    item: string;
    service?: string;
    subject?: string;
    curriculum?: string;
    level?: string;
  }>();
  const item = params.item;
  const prefill = readDemandPrefill(params);
  const { t } = useTranslation();
  const qc = useQueryClient();
  const providerQ = useMyProvider();
  const provider = providerQ.data as Record<string, unknown> | null | undefined;
  const locked = isSetupItemLocked(provider?.onboarding_status as string | undefined, item ?? "");
  const providerId = provider?.id as string | undefined;
  const profileId = provider?.profile_id as string | undefined;
  const snapshot = useOnboardingSnapshot();
  const refs = useMyReferences(providerId);
  const selections = useMySavedSelections(providerId);
  const services = usePhase1Services();
  const ages = useChildAgeGroups();
  const availability = useProviderAvailability(providerId);
  const save = useSaveOnboardingSection();
  const replace = useReplaceAvailability();
  const upload = useSecureUploadDocument();

  if (!item || !SETUP_ITEMS.includes(item as (typeof SETUP_ITEMS)[number])) {
    router.replace("/pro-setup-home");
    return null;
  }

  const queries = [providerQ, snapshot, refs, selections, services, ages, availability];
  const ready = !!provider && queries.every(hasAnswer);

  const persist = async (edits: Record<string, unknown>) => {
    if (!providerId || !profileId || locked) return;
    if (edits.profilePhoto) {
      const file = edits.profilePhoto as PickedFile;
      await uploadAvatar(profileId, file);
      await upload.mutateAsync({ type: "profile_photo", file });
      await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
      await qc.invalidateQueries({ queryKey: ["my-provider"] });
      router.back();
      return;
    }
    if (edits.experience) {
      const current = await snapshot.refetch();
      if (current.error || !current.data) throw current.error ?? new Error("snapshot");
      const serviceList = (services.data ?? []) as SelectedSetupService[];
      const selected = serviceList.filter((s) =>
        (selections.data?.services ?? []).some(
          (row: { service_id: string }) => row.service_id === s.id,
        ),
      );
      const needsBabysitting = selected.some((s) => s.category?.slug === "babysitting");
      const needsElderCare = selected.some((s) => s.category?.slug === "elderly-care");
      await save.mutateAsync({
        section: "experience",
        payload: mergeExperiencePayload(
          { ...(current.data as SetupSnapshot), needsBabysitting, needsElderCare },
          edits.experience as Parameters<typeof mergeExperiencePayload>[1],
        ),
      });
    }
    if (edits.references) {
      await save.mutateAsync({
        section: "references",
        payload: { references: edits.references },
      });
    }
    if (edits.personal) {
      await save.mutateAsync({
        section: "personal",
        payload: edits.personal as Record<string, unknown>,
      });
    }
    if (edits.rules) {
      await replace.mutateAsync({
        providerId,
        rules: edits.rules as { weekday: number; start_time: string; end_time: string }[],
      });
    }
    if (edits.babysittingTerms) {
      const { error } = await supabase.rpc(
        "provider_set_babysitting_terms" as never,
        {
          p_extra_child_price: (edits.babysittingTerms as { extra_child_price: number })
            .extra_child_price,
          p_special_needs_experience: (
            edits.babysittingTerms as { special_needs_experience: boolean }
          ).special_needs_experience,
        } as never,
      );
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
    }
    if (edits.elderCareTerms) {
      const terms = edits.elderCareTerms as { care_type: "nurse" | "companion"; skills: string[] };
      const { error } = await supabase.rpc(
        "provider_set_elder_care_terms" as never,
        {
          p_care_type: terms.care_type,
          p_skills: terms.skills,
        } as never,
      );
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
    }
    router.back();
  };

  let body = null;
  if (ready) {
    const serviceList = (services.data ?? []) as SelectedSetupService[];
    const selected = serviceList.filter((s) =>
      (selections.data?.services ?? []).some(
        (row: { service_id: string }) => row.service_id === s.id,
      ),
    );
    const needsBabysitting = selected.some((s) => s.category?.slug === "babysitting");
    const needsElderCare = selected.some((s) => s.category?.slug === "elderly-care");
    const normalizedRefs = ((refs.data ?? []) as OnboardingReference[]).map((row) => ({
      full_name: row.full_name,
      relationship: row.relationship,
      phone: row.phone,
      notes: row.notes ?? "",
    }));
    body = isCredentialItem(item) ? (
      <LockedSection locked={locked}>
        <CredentialsEditor kind={item} providerId={providerId!} />
      </LockedSection>
    ) : item === "subjects" ? (
      <LockedSection locked={locked}>
        <TeachingGroupsSetup
          providerId={providerId!}
          initial={prefill}
          services={
            selected.filter((s) => isTutoringCategorySlug(s.category?.slug)) as {
              id: string;
              name_ar: string;
              name_en: string;
              minimum_price?: number | null;
              maximum_price?: number | null;
              allowed_session_durations?: number[] | null;
            }[]
          }
        />
      </LockedSection>
    ) : (
      <SetupItemForm
        readOnly={locked}
        item={item}
        snapshot={{
          ...(snapshot.data as SetupSnapshot),
          needsBabysitting,
          needsElderCare,
        }}
        references={normalizedRefs}
        rules={
          (availability.data ?? []) as {
            weekday: number;
            start_time: string;
            end_time: string;
          }[]
        }
        services={selected.map((s) => ({
          slug: s.slug,
          pricing_model: s.pricing_model,
          duration_min: s.duration_min,
          fixed_start_time: s.fixed_start_time,
        }))}
        needsBabysitting={needsBabysitting}
        needsElderCare={needsElderCare}
        ageGroups={(ages.data ?? []) as { code: string; name_ar: string; name_en: string }[]}
        providerId={providerId!}
        profileId={profileId!}
        onSave={persist}
      />
    );
  }

  return (
    <Page
      title={t(
        item === "subjects" ? "providerSetup.subjectsTitle" : `providerSetup.titles.${item}`,
      )}
      header={
        <ProviderHeader
          title={t(
            item === "subjects" ? "providerSetup.subjectsTitle" : `providerSetup.titles.${item}`,
          )}
        />
      }
      queries={queries}
      backgroundColor={colors.surface2}
      contentStyle={{ paddingTop: space.sm }}
    >
      <QueryState query={combineQueries(queries)}>{ready ? body : null}</QueryState>
    </Page>
  );
}

/** Read-only wrapper for sections that bring their own editors. */
function LockedSection({ locked, children }: { locked: boolean; children: React.ReactNode }) {
  if (!locked) return <>{children}</>;
  return (
    <View style={{ gap: space.lg }}>
      <ReviewLockBanner />
      <View pointerEvents="none" style={{ opacity: 0.6 }}>
        {children}
      </View>
    </View>
  );
}
