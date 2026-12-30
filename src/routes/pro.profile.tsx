import { hasAnswer, readFailed } from "@/lib/query/readPolicy";
import { formatEGP } from "@/lib/utils";
import { useElderCareAllowCompanions, useElderCareCompanionPriceRange } from "@/lib/db/settings-queries";
import { useOnboardingSnapshot } from "@/lib/provider/onboarding-queries";
import { ProfileWorkZones } from "@/components/provider/ProfileWorkZones";
import { AutoGrowingBio } from "@/components/provider/AutoGrowingBio";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { workingHoursSummary } from "@/lib/provider/workingHoursSummary";
import { isFixedPackage, packageLabel } from "@/lib/pricing/servicePackages";
import { formatProviderPriceUnit } from "@/lib/pricing/providerPriceUnit";
import { profileStateModel, type ProfileRowKey } from "@/lib/provider/proHomeModel";
import { ProviderServicePricePanel } from "@/components/provider/ProviderServicePricePanel";
import { ProviderServicePreparationNotesField } from "@/components/provider/ProviderServicePreparationNotesField";
import { normalizePreparationNotes } from "@/lib/provider/preparationNotes";
import { isPriceInRange } from "@/components/provider/ServicePricePicker";
import { providerPriceNeedsAdminReview } from "@/lib/provider/providerPriceChangeRequest";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { rpcErrorKey } from "@/lib/rpcErrorMessage";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { CheckChip } from "@/components/famio/CheckChip";
import { ServiceCard } from "@/components/famio/ServiceCard";
import { TeachingGroupsSummary } from "@/components/provider/TeachingGroupsSummary";
import { PendingServiceRequestSummary } from "@/components/provider/PendingServiceRequestSummary";
import { useMyTeachingCapabilities } from "@/lib/db/teaching-queries";
import { saveProfileChanges, type ProfileFields } from "@/lib/provider/saveProfileChanges";
import "@/components/famio/providerApply.css";
import { Card, PrimaryButton } from "@/components/famio/ui";
import { QueryError } from "@/components/famio/QueryError";
import { supabase } from "@/integrations/supabase/client";
import { isLiveCategoryRow } from "@/lib/catalog/closedBetaCategories";
import { careTypeFromSnapshot, careTypeOffersService } from "@/lib/provider/elderCareTerms";

import {
  useMyProvider,
  useAllServices,
  useMyProviderServices,
  useToggleProviderService,
  useCancelProviderServiceRequest,
  useSetProviderPrice,
  useSetProviderPreparationNotes,
  useRequestProviderPriceChange,
  useCancelProviderPriceChange,
  useRequirementsForService,
  useMyRequirementFulfillments,
  useDeclareRequirement,
  useUploadRequirementEvidence,
  useMyMarketplaceEligibility,
  useMyProviderZones,
  useProviderAvailability,
} from "@/lib/db/provider-queries";
import {
  FileText,
  User,
  Plane,
  LifeBuoy,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  LogOut,
  Camera,
  Loader2,
  Upload,
  Bell,
  ChevronDown,
  LockKeyhole,
  Clock,
  BriefcaseBusiness,
} from "lucide-react";
import { LanguageToggle, useLang } from "@/components/famio/LanguageToggle";
import { proPath } from "@/lib/provider/proPath";

import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { TutorTeachingDataBanner } from "@/components/provider/TutorTeachingDataBanner";
import {
  dedupeEligibilityReasons,
  mapMarketplaceEligibilityFailureReason,
  marketplaceEligibilityStatus,
  type MappedEligibilityReason,
} from "@/lib/provider/marketplaceEligibilityReasons";
import { collapseEligibilityForDisplay } from "@/lib/provider/providerMarketplaceVisibility";
import { providerProfileSaveErrorKey } from "@/lib/provider/providerProfileSaveErrors";
import { ProviderServiceLifecycleActions } from "@/components/provider/ProviderServiceLifecycleActions";
import {
  providerServiceStatusI18nKey,
  type ProviderServiceRowStatus,
} from "@/lib/provider/providerServiceGroups";

export const Route = createFileRoute("/pro/profile")({
  component: ProProfile,
  validateSearch: (search: Record<string, unknown>): { page?: "about" | "services" | "service"; id?: string } => ({
    page: search.page === "about" || search.page === "services" || search.page === "service" ? search.page : undefined,
    id: typeof search.id === "string" ? search.id : undefined,
  }),
});

// Real city/area options now come from the shared useServiceAreasSettings()
// source (also used by setup.tsx and pro.onboarding.tsx).

function ProProfile() {
  const search = Route.useSearch();
  const allowCompanionsQ = useElderCareAllowCompanions();
  const companionRangeQ = useElderCareCompanionPriceRange();
  const careSnapshotQ = useOnboardingSnapshot();
  const { t } = useTranslation();
  const lang = useLang();
  const p = useMyProvider();
  const provider = p.data as any;
  const teachingQ = useMyTeachingCapabilities(provider?.id);
  const hoursQ = useProviderAvailability(provider?.id);
  const eligibilityQ = useMyMarketplaceEligibility(provider?.id);
  const providerZonesQ = useMyProviderZones(provider?.id);
  const services = useAllServices();
  const mine = useMyProviderServices(provider?.id);
  const toggle = useToggleProviderService();
  const cancelRequest = useCancelProviderServiceRequest();
  const setPrice = useSetProviderPrice();
  const requestPriceChange = useRequestProviderPriceChange();
  const cancelPriceChange = useCancelProviderPriceChange();
  const savePreparationNotes = useSetProviderPreparationNotes();
  const [priceDrafts, setPriceDrafts] = useState<Record<string, number>>({});
  const [priceErrors, setPriceErrors] = useState<Record<string, string>>({});
  const [preparationDrafts, setPreparationDrafts] = useState<Record<string, string>>({});
  const [preparationErrors, setPreparationErrors] = useState<Record<string, string>>({});
  const [expandedReqService, setExpandedReqService] = useState<string | null>(null);
  const [rejectedSectionOpen, setRejectedSectionOpen] = useState(false);
  const focusRequirements = (serviceId: string) => {
    setExpandedReqService(serviceId);
    window.history.replaceState(null, "", `#requirements-${serviceId}`);
    document
      .getElementById(`service-${serviceId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const focusPrice = (serviceId: string) => {
    const id = `price-${serviceId}`;
    window.history.replaceState(null, "", `#${id}`);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const [eligibilityExpanded, setEligibilityExpanded] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const update = useMutation({
    mutationFn: (edits: ProfileFields) =>
      saveProfileChanges(provider, edits, {
        snapshot: async () => {
          const { data, error } = await supabase.rpc("provider_onboarding_snapshot");
          if (error) throw error;
          return data as { provider?: ProfileFields; details?: { previous_work?: string | null } };
        },
        section: async (section, payload) => {
          const { error } = await supabase.rpc("provider_save_onboarding_section", {
            p_section: section,
            p_payload: payload as any,
          });
          if (error) throw error;
        },
        update: async (patch) => {
          const { error } = await supabase.from("providers").update(patch).eq("id", provider.id);
          if (error) throw error;
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["my-provider"] });
      await qc.invalidateQueries({ queryKey: ["provider-onboarding-snapshot"] });
    },
  });

  const pendingTeachingServices = useMemo(
    () =>
      new Set(
        (teachingQ.data ?? [])
          .filter((row) => {
            const service = services.data?.find((s) => s.id === row.service_id);
            return (
              row.status === "pending" &&
              service &&
              isPriceInRange(row.session_price, service.minimum_price, service.maximum_price)
            );
          })
          .map((row) => row.service_id),
      ),
    [teachingQ.data, services.data],
  );

  const dedupedReasons = useMemo(
    () =>
      dedupeEligibilityReasons(
        collapseEligibilityForDisplay(eligibilityQ.data ?? [], provider?.offering_mode) as Array<{
          service_id: string;
          failure_reasons?: string[] | null;
        }>,
        providerZonesQ.data?.length ?? 0,
        pendingTeachingServices,
      ),
    [eligibilityQ.data, provider?.offering_mode, providerZonesQ.data, pendingTeachingServices],
  );

  const [bioEn, setBioEn] = useState("");
  const [bioAr, setBioAr] = useState("");
  const [years, setYears] = useState<number>(0);
  const [city, setCity] = useState("");
  const [uploading, setUploading] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const profileHydrated = useRef(false);

  useEffect(() => {
    if (!provider || profileHydrated.current) return;
    setBioEn(provider.bio_en ?? "");
    setBioAr(provider.bio_ar ?? "");
    setYears(provider.years_experience ?? 0);
    setCity(provider.city ?? "");
    profileHydrated.current = true;
  }, [provider]);

  const onPickAvatar = async (file: File) => {
    try {
      setUploading(true);
      const objectUrl = URL.createObjectURL(file);
      setPhotoPreview((prev) => {
        if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        return objectUrl;
      });
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("auth required");
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const path = `${user.id}/avatar-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("avatars")
        .upload(path, file, { contentType: file.type, upsert: true });
      if (upErr) throw upErr;
      const { error: dbErr } = await supabase
        .from("profiles")
        .update({ avatar_url: path })
        .eq("id", user.id);
      if (dbErr) throw dbErr;
      await qc.invalidateQueries({ queryKey: ["my-provider"] });
      await qc.invalidateQueries({ queryKey: ["avatar-url"] });
    } catch (e: any) {
      toast.error(t("pro.profile.uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  // Hooks stay above the loading/error returns (rules of hooks).
  const resubmitService = useMutation({
    mutationFn: async (serviceId: string) => {
      const { error } = await supabase.rpc("provider_resubmit_rejected_service", {
        p_service_id: serviceId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services", provider?.id] });
      void qc.invalidateQueries({ queryKey: ["provider-marketplace-eligibility", provider?.id] });
    },
  });
  const removeRejectedService = useMutation({
    mutationFn: async (serviceId: string) => {
      const { error } = await supabase.rpc("provider_remove_onboarding_service", {
        p_service_id: serviceId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services", provider?.id] });
      void qc.invalidateQueries({ queryKey: ["provider-marketplace-eligibility", provider?.id] });
    },
  });

  if (p.isLoading) {
    return (
      <ProviderShell>
        <div className="p-8 text-center text-sm">{t("pro.common.loading")}</div>
      </ProviderShell>
    );
  }

  if (readFailed(p)) {
    return (
      <ProviderShell>
        <QueryError onRetry={() => p.refetch()} />
      </ProviderShell>
    );
  }

  if (!provider)
    return (
      <ProviderShell>
        <div className="p-8 text-center text-sm">{t("pro.common.loading")}</div>
      </ProviderShell>
    );

  const handleSave = () =>
    update.mutate(
      { [lang === "ar" ? "bio_ar" : "bio_en"]: lang === "ar" ? bioAr : bioEn },
      {
        onError: (error: unknown) => {
          const message =
            error && typeof error === "object" && "message" in error
              ? String(error.message)
              : undefined;
          toast.error(t(providerProfileSaveErrorKey(message)));
        },
      },
    );

  const eligibilityRows = collapseEligibilityForDisplay(
    eligibilityQ.data ?? [],
    provider.offering_mode,
  );
  const eligibilityStatus = marketplaceEligibilityStatus(
    eligibilityRows,
    providerZonesQ.data?.length ?? 0,
    pendingTeachingServices,
  );

  const mineRows = (mine.data ?? []).filter((s: { status?: string }) => s.status !== "removed");
  const myIds = new Set(mineRows.map((s: any) => s.service_id));
  const myStatus = new Map(mineRows.map((s: any) => [s.service_id, s.status]));
  const myRejectionReason = new Map(
    mineRows.map((s: any) => [s.service_id, s.rejection_reason as string | null]),
  );
  const myPriceOverride = new Map(mineRows.map((s: any) => [s.service_id, s.price_override]));
  const myPendingPrice = new Map(
    mineRows.map((s: any) => [s.service_id, s.pending_price_override as number | null]),
  );
  const myPriceChangeReason = new Map(
    mineRows.map((s: any) => [s.service_id, s.price_change_reason as string | null]),
  );
  const myPreparationNotes = new Map(
    mineRows.map((s: any) => [s.service_id, s.preparation_notes as string | null]),
  );
  const isApprovedProvider = provider.onboarding_status === "APPROVED";
  const careType = (careSnapshotQ.data as { provider?: { care_type?: string | null } } | undefined)?.provider?.care_type;
  const isElderHourly = (svc: { category?: { slug?: string } }) =>
    svc.category?.slug === "elderly-care" && !isFixedPackage(svc as never);
  const isCompanionHourly = (svc: { category?: { slug?: string } }) => isElderHourly(svc) && careType === "companion";
  const priceRangePending = (svc: { category?: { slug?: string } }) =>
    isElderHourly(svc) && (!hasAnswer(careSnapshotQ) || (isCompanionHourly(svc) && !companionRangeQ.data));
  const priceBounds = (svc: any) =>
    isCompanionHourly(svc)
      ? { min: companionRangeQ.data?.min ?? null, max: companionRangeQ.data?.max ?? null }
      : { min: svc.minimum_price ?? null, max: svc.maximum_price ?? null };
  const allCatalogServices = services.data ?? [];
  const unknownServicePage = search.page === "service" && !(services.data ?? []).some((x: { id: string }) => x.id === search.id && myIds.has(x.id));
  const showServiceList = search.page === "services" || !isApprovedProvider || unknownServicePage;
  // The home nursing visit is never offered to a companion.
  const offersToMe = (s: { id: string; slug?: string | null }) =>
    careTypeOffersService(careTypeFromSnapshot(careType), s.slug);
  // A switched-off category (school tutoring at launch) is never offered as a new service;
  // services the provider already has stay listed.
  const profileServicesAll = isApprovedProvider
    ? allCatalogServices.filter((s: { id: string }) => myIds.has(s.id))
    : allCatalogServices.filter((s: { id: string }) => (isLiveCategoryRow(s) && offersToMe(s)) || myIds.has(s.id));
  const rejectedServices = isApprovedProvider
    ? profileServicesAll.filter((s: { id: string }) => myStatus.get(s.id) === "rejected")
    : [];
  const profileServices = isApprovedProvider
    ? profileServicesAll.filter((s: { id: string }) => myStatus.get(s.id) !== "rejected")
    : profileServicesAll;
  const groupRank = (serviceId: string) => {
    const status = myStatus.get(serviceId);
    if (status === "approved") return 0;
    if (status === "pending") return 1;
    if (status === "paused") return 2;
    return 3;
  };
  const profileServicesSorted = [...profileServices].sort(
    (a, b) => groupRank(a.id) - groupRank(b.id),
  );
  const addableServices = isApprovedProvider
    ? allCatalogServices.filter((s: { id: string }) => !myIds.has(s.id) && isLiveCategoryRow(s) && offersToMe(s))
    : [];

  const handleServiceToggle = (serviceId: string, currentlyOn: boolean) => {
    if (isApprovedProvider) return;
    toggle.mutate(
      { providerId: provider.id, serviceId, on: !currentlyOn },
      {
        onError: () => toast.error(t("common.somethingWentWrong")),
      },
    );
  };

  const submitPrice = (serviceId: string, min: number | null, max: number | null) => {
    const value = priceDrafts[serviceId];
    if (!isPriceInRange(value, min, max)) return;
    setPriceErrors((e) => ({ ...e, [serviceId]: "" }));
    setPrice.mutate(
      { providerId: provider.id, serviceId, price: value },
      {
        onSuccess: () => toast.success(t("pro.profile.priceSaved")),
        onError: (e: any) =>
          setPriceErrors((errs) => ({
            ...errs,
            [serviceId]: t(rpcErrorKey(e)),
          })),
      },
    );
  };
  const submitPriceChangeRequest = (serviceId: string, min: number | null, max: number | null) => {
    const value = priceDrafts[serviceId];
    if (!isPriceInRange(value, min, max)) return;
    setPriceErrors((e) => ({ ...e, [serviceId]: "" }));
    requestPriceChange.mutate(
      { providerId: provider.id, serviceId, price: value },
      {
        onSuccess: () => {
          toast.success(t("pro.profile.priceChangeSubmitted"));
          setPriceDrafts((drafts) => {
            const next = { ...drafts };
            delete next[serviceId];
            return next;
          });
        },
        onError: (e: any) =>
          setPriceErrors((errs) => ({
            ...errs,
            [serviceId]: t(rpcErrorKey(e)),
          })),
      },
    );
  };
  const submitPreparationNotes = (serviceId: string) => {
    const raw = preparationDrafts[serviceId] ?? myPreparationNotes.get(serviceId) ?? "";
    const notes = normalizePreparationNotes(raw);
    setPreparationErrors((e) => ({ ...e, [serviceId]: "" }));
    savePreparationNotes.mutate(
      { providerId: provider.id, serviceId, notes },
      {
        onSuccess: () => {
          toast.success(t("pro.profile.preparationNotesSaved"));
          setPreparationDrafts((drafts) => {
            const next = { ...drafts };
            delete next[serviceId];
            return next;
          });
        },
        onError: (e: any) =>
          setPreparationErrors((errs) => ({
            ...errs,
            [serviceId]: t(rpcErrorKey(e)),
          })),
      },
    );
  };
  const logout = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    nav({ to: "/" as "/", replace: true });
  };

  return (
    <ProviderShell>
      <main className="apply-ui apply-screen !pb-28" dir={lang === "ar" ? "rtl" : "ltr"}>
        <header className="apply-header apply-profile-title">
          <h1 className="apply-title">{t("pro.profile.title")}</h1>
          <LanguageToggle />
        </header>
        <div className="apply-content pro-cols">
          <Card className="apply-list apply-profile-header pro-span p-4">
            <div className="apply-profile-avatar-wrap">
              <ProfileAvatar
                src={provider?.profile?.avatar_url}
                avatarStyle={provider?.profile?.avatar_style}
                preview={photoPreview}
                name={provider.profile?.full_name || t("pro.profile.famioUser")}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                aria-label={t("pro.profile.changePhoto")}
                className="absolute bottom-0 start-0 grid h-11 w-11 place-items-center disabled:opacity-60"
              >
                <span className="apply-profile-camera pointer-events-none" aria-hidden="true">
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onPickAvatar(f);
                  e.target.value = "";
                }}
              />
            </div>
            <div className="apply-profile-info">
              <div className="apply-profile-name break-words leading-snug">
                {provider.profile?.full_name || t("pro.profile.famioUser")}
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="mt-1 block text-pro-12 font-bold text-brand-text disabled:opacity-60"
              >
                {uploading ? t("pro.profile.uploading") : t("pro.profile.changePhoto")}
              </button>
            </div>
          </Card>

          {!search.page ? (
            <ProfileSummary
              t={t}
              lang={lang}
              proPath={proPath}
              provider={provider}
              eligibilityVisible={eligibilityStatus.visible}
              eligibilityReady={hasAnswer(eligibilityQ)}
              serviceNames={profileServicesAll.filter((x: { id: string }) => myIds.has(x.id)).map((x: any) => (lang === "ar" ? (x.name_ar ?? x.name_en) : (x.name_en ?? x.name_ar)))}
              years={years}
              city={city}
              hasAbout={!!(bioAr || bioEn)}
              onPhoto={() => fileRef.current?.click()}
              onLogout={logout}
              zones={<ProfileWorkZones providerId={provider.id} applicationEditable={provider.onboarding_status === "NEEDS_CHANGES"} readOnly={["SUBMITTED", "UNDER_REVIEW", "REJECTED", "SUSPENDED"].includes(provider.onboarding_status)} />}
            />
          ) : null}

          {/* About */}
          {search.page === "about" ? <><BackRow t={t} proPath={proPath} /><div>
            <h2 className="mb-2 px-1 text-pro-13 font-bold text-muted-foreground">
              {t("pro.profile.about")}
            </h2>
            <Card className="apply-list space-y-3 p-4">
              <label>
                <span className="apply-label">{t("providerApply.about")}</span>
                <AutoGrowingBio
                  value={lang === "ar" ? bioAr : bioEn}
                  onChange={lang === "ar" ? setBioAr : setBioEn}
                />
              </label>
              <p className="apply-label">{t("providerSetup.phrases")}</p>
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2, 3, 4].map((index) => (
                  <CheckChip
                    key={index}
                    selected={false}
                    onClick={() =>
                      (lang === "ar" ? setBioAr : setBioEn)((value) =>
                        [value.trim(), t(`providerSetup.bioPhrases.p${index}`)]
                          .filter(Boolean)
                          .join(" "),
                      )
                    }
                  >
                    {t(`providerSetup.bioPhrases.p${index}`)}
                  </CheckChip>
                ))}
              </div>
              <dl className="apply-list">
                <div className="apply-li">
                  <dt className="flex-1">{t("pro.profile.yearsExperience")}</dt>
                  <dd>{years}</dd>
                  <LockKeyhole size={16} aria-hidden="true" />
                </div>
                <div className="apply-li">
                  <dt className="flex-1 font-bold">{t("providerLocations.livesIn")}</dt>
                  <dd>
                    {city
                      ? t(
                          `providerSetup.governorates.${city.trim().toLowerCase().replace(/\s+/g, "_")}`,
                          { defaultValue: city },
                        )
                      : t("pro.profile.cityUnset")}
                  </dd>
                  <LockKeyhole size={16} aria-hidden="true" />
                </div>
                <ProfileWorkZones
                  providerId={provider.id}
                  applicationEditable={["DRAFT", "NEEDS_CHANGES"].includes(
                    provider.onboarding_status,
                  )}
                />
              </dl>
              <PrimaryButton className="apply-cta" onClick={handleSave} disabled={update.isPending}>
                {update.isPending ? t("pro.common.saving") : t("pro.profile.saveChanges")}
              </PrimaryButton>
              {update.isSuccess && (
                <div className="text-center text-xs font-semibold text-success">
                  {t("pro.common.saved")}
                </div>
              )}
            </Card>
          </div>

          </> : null}

          {/* Services */}
          {search.page === "services" || search.page === "service" ? <div>
            <h2 className="mb-2 px-1 text-pro-13 font-bold text-muted-foreground">
              {t("providerProfileV3.services")}
            </h2>
            {readFailed(services) || readFailed(mine) ? (
              <QueryError
                compact
                onRetry={() => {
                  void services.refetch();
                  void mine.refetch();
                }}
              />
            ) : (
              <div id="requirements" className="grid gap-3 scroll-mt-4">
                {showServiceList ? (
                  <ServiceRows
                    status={provider.onboarding_status}
                    t={t}
                    lang={lang}
                    proPath={proPath}
                    approved={isApprovedProvider}
                    rows={profileServicesSorted.filter((x: any) => myIds.has(x.id)).map((x: any) => ({
                      id: x.id,
                      name: lang === "ar" ? (x.name_ar ?? x.name_en) : (x.name_en ?? x.name_ar),
                      price: myPriceOverride.get(x.id) as number | null | undefined,
                      unit: formatProviderPriceUnit(t, x),
                      status: (myStatus.get(x.id) ?? "pending") as string,
                    }))}
                  />
                ) : null}
                {(search.page === "service" && isApprovedProvider && !showServiceList ? profileServicesSorted.filter((x: any) => x.id === search.id) : []).map((s: any) => {
                  const on = myIds.has(s.id);
                  const sname = lang === "ar" ? (s.name_ar ?? s.name_en) : (s.name_en ?? s.name_ar);
                  const cname =
                    (lang === "ar"
                      ? (s.category?.name_ar ?? s.category?.name_en)
                      : (s.category?.name_en ?? s.category?.name_ar)) ?? t("category.paused");
                  const currentOverride = myPriceOverride.get(s.id);
                  const priceError = priceErrors[s.id];
                  return (
                    <div key={s.id} id={`service-${s.id}`}>
                      <ServiceCard
                        selected={on}
                        title={sname}
                        subtitle={
                          isFixedPackage(s)
                            ? t(packageLabel(s).key, packageLabel(s).values)
                            : (cname ?? "")
                        }
                        icon={<BriefcaseBusiness size={20} />}
                        onClick={
                          isApprovedProvider ? () => {} : () => handleServiceToggle(s.id, on)
                        }
                        disabled={isApprovedProvider}
                      >
                        <div className="px-4 pb-4">
                          {on && (
                            <span
                              className={`apply-tag ${
                                myStatus.get(s.id) === "approved"
                                  ? "apply-success"
                                  : myStatus.get(s.id) === "pending" ||
                                      myStatus.get(s.id) === "paused"
                                    ? "apply-wait"
                                    : "apply-danger"
                              }`}
                            >
                              {isApprovedProvider && !on && myStatus.get(s.id) == null
                                ? t("pro.serviceRequest.notAdded")
                                : t(
                                    providerServiceStatusI18nKey(
                                      (myStatus.get(s.id) ?? "pending") as ProviderServiceRowStatus,
                                    ),
                                  )}
                            </span>
                          )}
                          {on && isApprovedProvider && myStatus.get(s.id) === "pending" && (
                            <>
                              <p className="mt-2 text-xs text-muted-foreground">
                                {t("pro.serviceRequest.pendingReadOnly")}
                              </p>
                              <PendingServiceRequestSummary
                                providerId={provider.id}
                                serviceId={s.id}
                                categorySlug={s.category?.slug}
                                priceOverride={myPriceOverride.get(s.id) ?? null}
                                maxChildren={provider.max_children_per_booking ?? null}
                              />
                              <button
                                type="button"
                                className="mt-2 min-h-11 rounded-lg border border-coral px-3 text-xs font-bold text-brand-text disabled:opacity-50"
                                disabled={cancelRequest.isPending}
                                onClick={() =>
                                  cancelRequest.mutate(s.id, {
                                    onSuccess: () =>
                                      toast.success(t("pro.serviceRequest.cancelled")),
                                    onError: () => toast.error(t("common.somethingWentWrong")),
                                  })
                                }
                              >
                                {t("pro.serviceRequest.cancelRequest")}
                              </button>
                            </>
                          )}
                          {on &&
                            myStatus.get(s.id) === "rejected" &&
                            myRejectionReason.get(s.id) && (
                              <p className="mt-2 text-xs font-semibold text-destructive">
                                {myRejectionReason.get(s.id)}
                              </p>
                            )}
                          {on &&
                            isApprovedProvider &&
                            (myStatus.get(s.id) === "approved" ||
                              myStatus.get(s.id) === "paused") && (
                              <ProviderServiceLifecycleActions
                                providerId={provider.id}
                                serviceId={s.id}
                                status={myStatus.get(s.id) as ProviderServiceRowStatus}
                              />
                            )}
                          {on && myStatus.get(s.id) === "rejected" && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {isApprovedProvider ? (
                                <Link
                                  to={proPath("/pro/request-service/$serviceId")}
                                  params={{ serviceId: s.id }}
                                  className="min-h-11 rounded-lg border border-brand px-3 text-xs font-bold text-brand-text inline-flex items-center"
                                >
                                  {t("pro.serviceRequest.editAndResubmit")}
                                </Link>
                              ) : (
                                <button
                                  type="button"
                                  className="min-h-11 rounded-lg border border-brand px-3 text-xs font-bold text-brand-text disabled:opacity-50"
                                  disabled={resubmitService.isPending}
                                  onClick={() =>
                                    resubmitService.mutate(s.id, {
                                      onSuccess: () =>
                                        toast.success(t("pro.profile.serviceResubmitted")),
                                      onError: () => toast.error(t("common.somethingWentWrong")),
                                    })
                                  }
                                >
                                  {t("pro.profile.resubmitService")}
                                </button>
                              )}
                              <button
                                type="button"
                                className="min-h-11 rounded-lg border border-coral px-3 text-xs font-bold text-brand-text disabled:opacity-50"
                                disabled={removeRejectedService.isPending}
                                onClick={() =>
                                  removeRejectedService.mutate(s.id, {
                                    onSuccess: () => toast.success(t("pro.profile.serviceRemoved")),
                                    onError: () => toast.error(t("common.somethingWentWrong")),
                                  })
                                }
                              >
                                {t("pro.profile.removeService")}
                              </button>
                            </div>
                          )}
                          {on && isTutoringCategorySlug(s.category?.slug) ? (
                            <div className="mt-3 rounded-xl bg-[#F7F5F8] p-3 text-sm">
                              <p>{t("proHome.subjectPricesNote")}</p>
                              <Link to={proPath("/pro/setup/$item") as any} params={{ item: "subjects" } as any} className="focus-ring mt-1 flex min-h-12 items-center font-bold text-brand-text underline">{t("proHome.subjectPricesLink")}</Link>
                            </div>
                          ) : null}
                          {on && !s.provider_pricing_allowed && !isTutoringCategorySlug(s.category?.slug) ? (
                            <p className="mt-3 rounded-xl bg-[#F7F5F8] p-3 text-sm">{t("proHome.famyPriceNote")}</p>
                          ) : null}
                          {on &&
                            s.provider_pricing_allowed &&
                            !isTutoringCategorySlug(s.category?.slug) && (
                              <ProviderServicePricePanel
                                serviceId={s.id}
                                onboardingStatus={provider.onboarding_status}
                                serviceStatus={myStatus.get(s.id) ?? "pending"}
                                min={priceBounds(s).min}
                                max={priceBounds(s).max}
                                rangePending={priceRangePending(s)}
                                rangeError={(isCompanionHourly(s) && readFailed(companionRangeQ)) || (isElderHourly(s) && readFailed(careSnapshotQ))}
                                onRetryRange={() => { void companionRangeQ.refetch(); void careSnapshotQ.refetch(); }}
                                livePrice={currentOverride ?? null}
                                pendingPrice={myPendingPrice.get(s.id) ?? null}
                                rejectionReason={myPriceChangeReason.get(s.id) ?? null}
                                draft={priceDrafts[s.id]}
                                unitLabel={formatProviderPriceUnit(t, s)}
                                onDraftChange={(price) =>
                                  setPriceDrafts((drafts) => ({ ...drafts, [s.id]: price }))
                                }
                                onSaveDirect={() =>
                                  submitPrice(
                                    s.id,
                                    priceBounds(s).min,
                                    priceBounds(s).max,
                                  )
                                }
                                onRequestChange={() =>
                                  submitPriceChangeRequest(
                                    s.id,
                                    priceBounds(s).min,
                                    priceBounds(s).max,
                                  )
                                }
                                onCancelRequest={() =>
                                  cancelPriceChange.mutate(
                                    { providerId: provider.id, serviceId: s.id },
                                    {
                                      onSuccess: () =>
                                        toast.success(t("pro.profile.priceChangeCancelled")),
                                      onError: () => toast.error(t("common.somethingWentWrong")),
                                    },
                                  )
                                }
                                savePending={
                                  providerPriceNeedsAdminReview(
                                    provider.onboarding_status,
                                    myStatus.get(s.id),
                                  )
                                    ? requestPriceChange.isPending
                                    : setPrice.isPending
                                }
                                cancelPending={cancelPriceChange.isPending}
                                errorMessage={priceError || undefined}
                              />
                            )}
                          {on ? (
                            <ProviderServicePreparationNotesField
                              id={`preparation-${s.id}`}
                              categorySlug={(s as { category?: { slug?: string } }).category?.slug}
                              savedNotes={myPreparationNotes.get(s.id)}
                              draft={preparationDrafts[s.id] ?? myPreparationNotes.get(s.id) ?? ""}
                              onDraftChange={(value) =>
                                setPreparationDrafts((drafts) => ({ ...drafts, [s.id]: value }))
                              }
                              onSave={() => submitPreparationNotes(s.id)}
                              savePending={savePreparationNotes.isPending}
                              errorMessage={preparationErrors[s.id]}
                            />
                          ) : null}
                          {on && (
                            <button
                              onClick={() =>
                                setExpandedReqService(expandedReqService === s.id ? null : s.id)
                              }
                              aria-expanded={expandedReqService === s.id}
                              aria-controls={`requirements-${s.id}`}
                              className="mt-2 flex min-h-11 w-full items-center justify-between gap-3 border-t border-[var(--site-line)] py-3 text-start text-pro-13 font-bold text-brand-text"
                            >
                              {t("providerProfilePolish.requirements")}
                              <ChevronDown
                                size={18}
                                aria-hidden="true"
                                className={expandedReqService === s.id ? "rotate-180" : ""}
                              />
                            </button>
                          )}
                          {on && expandedReqService === s.id && (
                            <div id={`requirements-${s.id}`}>
                              <RequirementsChecklist providerId={provider.id} serviceId={s.id} />
                            </div>
                          )}
                          {on &&
                            isTutoringCategorySlug(s.category?.slug) &&
                            myStatus.get(s.id) === "approved" && (
                              <Link
                                to={proPath("/pro/setup/subjects")}
                                className="mt-2 inline-block text-xs font-bold text-brand-text underline-offset-2 hover:underline"
                              >
                                {t("pro.profile.addSubjectsForService")}
                              </Link>
                            )}
                        </div>
                      </ServiceCard>
                    </div>
                  );
                })}
                {rejectedServices.length > 0 && (search.page === "services" || unknownServicePage) ? (
                  <Card className="apply-list p-2">
                    {rejectedServices.map((x: any) => (
                      <div key={x.id} className="apply-li min-h-14 flex-wrap">
                        <div className="min-w-0 flex-1">
                          <div className="text-base font-bold">{lang === "ar" ? (x.name_ar ?? x.name_en) : (x.name_en ?? x.name_ar)}</div>
                          <div className="text-[13px] text-destructive">{myRejectionReason.get(x.id) || t("pro.serviceLifecycle.statusRejected")}</div>
                        </div>
                        <Link to={proPath("/pro/request-service/$serviceId")} params={{ serviceId: x.id }} className="focus-ring inline-flex min-h-12 items-center rounded-full border border-brand px-4 text-sm font-bold text-brand-text">
                          {t("pro.serviceRequest.editAndResubmit")}
                        </Link>
                      </div>
                    ))}
                  </Card>
                ) : null}
              </div>
            )}
            {isApprovedProvider && (search.page === "services" || unknownServicePage) && !readFailed(services) && !readFailed(mine) ? (
              <div className="mt-4">
                {addableServices.length === 0 ? (
                  <p className="mt-2 px-1 text-xs text-muted-foreground">
                    {t("pro.profile.allServicesOnProfile")}
                  </p>
                ) : (
                  <AddServiceEntry label={t("proHome.addService")} t={t}>
                  <Card className="apply-list mt-2 p-2">
                    {addableServices.map((x: any) => (
                      <Link key={x.id} to={proPath("/pro/request-service/$serviceId")} params={{ serviceId: x.id }} className="apply-li focus-ring flex min-h-14 items-center gap-3">
                        <span className="min-w-0 flex-1 text-base font-bold">{lang === "ar" ? (x.name_ar ?? x.name_en) : (x.name_en ?? x.name_ar)}</span>
                                                <ChevronLeft className="h-5 w-5 text-muted-foreground rtl:block ltr:hidden" aria-hidden="true" />
                        <ChevronRight className="h-5 w-5 text-muted-foreground rtl:hidden ltr:block" aria-hidden="true" />
                      </Link>
                    ))}
                  </Card>
                  </AddServiceEntry>
                )}
              </div>
            ) : null}
          </div>

          : null}

          {search.page === "service" && isApprovedProvider && isTutoringCategorySlug(profileServicesAll.find((x: any) => x.id === search.id)?.category?.slug) ? <>
          <TutorTeachingDataBanner />
          {readFailed(teachingQ) ? (
            <QueryError compact onRetry={() => teachingQ.refetch()} />
          ) : (
            <TeachingGroupsSummary
              rows={teachingQ.data ?? []}
              serviceStatuses={Object.fromEntries(
                (mine.data ?? []).map((row: { service_id: string; status: string }) => [
                  row.service_id,
                  row.status,
                ]),
              )}
            />
          )}
          </> : null}
        </div>
      </main>
    </ProviderShell>
  );
}

const REQ_STATUS_TONE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700",
  passed: "bg-mint/20 text-success",
  failed: "bg-coral/10 text-brand-text",
  waived: "bg-muted text-muted-foreground",
};

function RequirementsChecklist({
  providerId,
  serviceId,
}: {
  providerId: string;
  serviceId: string;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const reqQ = useRequirementsForService(serviceId);
  const mineQ = useMyRequirementFulfillments(providerId);
  const declare = useDeclareRequirement();
  const upload = useUploadRequirementEvidence();
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  const requirements = reqQ.data ?? [];
  const mineByReq = new Map((mineQ.data ?? []).map((f: any) => [f.requirement_id, f]));

  if (reqQ.isLoading)
    return <p className="mt-2 text-pro-12 text-muted-foreground">{t("common.loading")}</p>;

  if (readFailed(reqQ))
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-pro-12 text-muted-foreground">
        <span>{t("pro.profile.requirementsLoadFailed")}</span>
        <button
          type="button"
          onClick={() => reqQ.refetch()}
          className="min-h-11 rounded-lg border border-brand px-3 font-bold text-brand-text"
        >
          {t("common.retry")}
        </button>
      </div>
    );

  if (requirements.length === 0)
    return (
      <p className="mt-2 text-pro-12 text-muted-foreground">
        {t("pro.profile.noRequirements", "No requirements for this service.")}
      </p>
    );

  return (
    <ul className="mt-2 space-y-2">
      {requirements.map((r: any) => {
        const mine = mineByReq.get(r.id);
        const status = mine?.status ?? "pending";
        return (
          <li key={r.id} className="rounded-xl border border-[var(--site-line)] p-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 text-xs">
                <span className="font-semibold">
                  {lang === "ar" && r.name_ar ? r.name_ar : r.name_en}
                </span>
                {r.required_for_provider_approval && (
                  <span className="ms-1 text-pro-12 text-brand-text">*</span>
                )}
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-pro-12 font-bold ${REQ_STATUS_TONE[status]}`}
              >
                {t(`requirements.${status}`)}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                value={notesDraft[r.id] ?? mine?.notes ?? ""}
                onChange={(e) => setNotesDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                placeholder={t("pro.profile.reqNotesPlaceholder", "Notes (optional)")}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--site-line)] bg-surface px-2 text-pro-12"
              />
              <button
                onClick={() =>
                  declare.mutate(
                    {
                      providerId,
                      requirementId: r.id,
                      notes: notesDraft[r.id] ?? mine?.notes,
                    },
                    {
                      onSuccess: () => toast.success(t("pro.profile.requirementSaved")),
                      onError: () => toast.error(t("common.somethingWentWrong")),
                    },
                  )
                }
                disabled={declare.isPending}
                className="min-h-11 rounded-lg bg-brand px-2 py-1.5 text-pro-12 font-bold text-brand-foreground disabled:opacity-50"
              >
                {t("common.save")}
              </button>
              {r.evidence_required && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-[var(--site-line)] px-2 py-1.5 text-pro-12 font-semibold">
                  <Upload className="h-3 w-3" />{" "}
                  {mine?.evidence_storage_path
                    ? t("pro.profile.reevidence", "Re-upload")
                    : t("pro.profile.uploadEvidence", "Upload evidence")}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f)
                        upload.mutate(
                          { providerId, requirementId: r.id, file: f },
                          { onError: (e2: any) => toast.error(t("pro.profile.uploadFailed")) },
                        );
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function EligibilityReasonItem({
  mapped,
  t,
  onServiceFocus,
  onRequirementsFocus,
  serviceNames,
}: {
  mapped: MappedEligibilityReason;
  t: (key: string, options?: Record<string, unknown>) => string;
  onServiceFocus: (serviceId: string) => void;
  onRequirementsFocus: (serviceId: string) => void;
  serviceNames?: string[];
}) {
  const row = serviceNames !== undefined;
  const waiting = mapped.owner === "famy";
  const className = row
    ? `apply-li apply-profile-action ${waiting ? "apply-waiting" : "apply-next focus-ring"}`
    : "font-semibold text-brand-text underline-offset-2 hover:underline";
  const label = row ? (
    <>
      <span className="apply-tile" aria-hidden="true">
        {waiting ? <Clock size={18} /> : <FileText size={18} />}
      </span>
      <span className="apply-task-text">
        <b>{t(mapped.i18nKey)}</b>
        <small>
          {serviceNames.map((name, index) => (
            <span key={name}>
              {index > 0 && " · "}
              <span>{name}</span>
            </span>
          ))}
        </small>
      </span>
      <span className={`apply-tag ${waiting ? "apply-wait" : "apply-go"}`}>
        {t(`providerApply.pending.${waiting ? "waiting" : "start"}`)}
      </span>
    </>
  ) : (
    t(mapped.i18nKey)
  );
  if (row && waiting) return <div className={className}>{label}</div>;
  if (mapped.action.kind === "link") {
    return (
      <Link
        to={proPath(mapped.action.path) as any}
        hash={mapped.action.hash}
        onClick={() => {
          if (mapped.action.kind === "link" && mapped.action.hash)
            document
              .getElementById(mapped.action.hash)
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        className={className}
      >
        {label}
      </Link>
    );
  }
  if (mapped.action.kind === "requirements") {
    const serviceId = mapped.action.serviceId;
    return (
      <a
        href={`${proPath("/pro/profile")}#requirements-${serviceId}`}
        className={className}
        onClick={(event) => {
          event.preventDefault();
          onRequirementsFocus(serviceId);
        }}
      >
        {label}
      </a>
    );
  }
  if (
    mapped.action.kind === "service" &&
    mapped.i18nKey === "pro.profile.eligibilityReasons.serviceRejected"
  ) {
    return (
      <Link
        to={proPath("/pro/request-service/$serviceId") as any}
        params={{ serviceId: mapped.action.serviceId } as any}
        className={className}
      >
        {label}
      </Link>
    );
  }
  if (mapped.action.kind === "service") {
    const serviceId = mapped.action.serviceId;
    const hash =
      mapped.i18nKey === "pro.profile.eligibilityReasons.teachingPrice"
        ? "teaching-subjects"
        : `price-${serviceId}`;
    return (
      <a
        href={`${proPath("/pro/profile")}#${hash}`}
        className={className}
        onClick={(event) => {
          event.preventDefault();
          onServiceFocus(serviceId);
        }}
      >
        {label}
      </a>
    );
  }
  return <span className={row ? className : "font-semibold"}>{label}</span>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1 text-pro-13 font-bold text-muted-foreground">{label}</div>
      {children}
    </label>
  );
}

function ProRow({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <Link to={to as any} className="apply-li focus-ring">
      <div className="apply-tile">{icon}</div>
      <div className="apply-task-text">
        <b>{label}</b>
      </div>
    </Link>
  );
}

type Tfn = (key: string, opts?: Record<string, unknown>) => string;

function BackRow({ t, proPath }: { t: Tfn; proPath: (p: string) => string }) {
  return (
    <Link to={proPath("/pro/profile") as any} search={{} as any} className="focus-ring inline-flex min-h-12 items-center gap-2 px-1 text-base font-bold">
      <ArrowLeft className="h-5 w-5 rtl-flip" aria-hidden="true" />
      {t("proHome.back")}
    </Link>
  );
}

function SumRow({ to, search, icon, label, value, onClick }: { to?: string; search?: Record<string, string>; icon?: React.ReactNode; label: string; value?: string; onClick?: () => void }) {
  const body = (
    <>
      {icon ? <span className="apply-tile">{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold">{label}</span>
        {value ? <span className="block break-words text-[13px] text-muted-foreground">{value}</span> : null}
      </span>
      <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground rtl:block ltr:hidden" aria-hidden="true" />
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground rtl:hidden ltr:block" aria-hidden="true" />
    </>
  );
  const cls = "apply-li focus-ring flex min-h-14 w-full items-center gap-3 text-start";
  return onClick ? (
    <button type="button" onClick={onClick} className={cls}>{body}</button>
  ) : (
    <Link to={to as any} search={search as any} className={cls}>{body}</Link>
  );
}

function ReadRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="apply-li min-h-14">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-muted-foreground">{label}</div>
        <div className="text-base font-bold">{value}</div>
      </div>
    </div>
  );
}

function ProfileSummary({ t, lang, proPath, provider, eligibilityVisible, eligibilityReady, serviceNames, years, city, hasAbout, onPhoto, zones, onLogout }: {
  t: Tfn; lang: string; proPath: (p: string) => string; provider: any; eligibilityVisible: boolean; eligibilityReady: boolean;
  serviceNames: string[]; years: number; city: string; hasAbout: boolean; onPhoto: () => void; zones: React.ReactNode; onLogout: () => void;
}) {
  const status = provider.onboarding_status as string;
  const model = profileStateModel(status, provider.review_reason_code);
  const approved = model.state === "approved";
  const review = model.state === "review";
  const can = (key: ProfileRowKey) => model.editable.includes(key);
  const cityLabel = city
    ? t(`providerSetup.governorates.${city.trim().toLowerCase().replace(/\s+/g, "_")}`, { defaultValue: city })
    : null;
  const hasEditable = model.editable.length > 0 || !!model.flaggedHref;
  return (
    <>
      <p role="status" className="px-1 text-base font-bold">
        {model.pillKey
          ? t(model.pillKey)
          : approved && eligibilityReady
            ? t(eligibilityVisible ? "proHome.visibleTitle" : "proHome.notVisibleTitle")
            : t("pro.profile.verificationPending")}
        {approved && eligibilityReady && !eligibilityVisible ? (
          <Link to={proPath("/pro") as any} className="focus-ring ms-2 text-brand-text underline">{t("proHome.seeWhy")}</Link>
        ) : null}
      </p>
      {model.state === "changes" && provider.review_reason_public ? <p className="px-1 text-base">{String(provider.review_reason_public)}</p> : null}
      {hasEditable ? (
        <Card className="apply-list p-2">
          <h2 className="px-3 pt-2 text-[13px] font-bold text-muted-foreground">{t("proHome.canEditNow")}</h2>
          {model.flaggedHref ? <SumRow to={proPath(model.flaggedHref.split("?")[0])} search={model.flaggedHref.includes("?") ? Object.fromEntries(new URLSearchParams(model.flaggedHref.split("?")[1])) : undefined} icon={<FileText className="h-5 w-5" />} label={t("proHome.complete")} /> : null}
          {can("photo") ? <SumRow onClick={onPhoto} icon={<Camera className="h-5 w-5" />} label={t("pro.profile.changePhoto")} /> : null}
          {can("about") ? <SumRow to={proPath("/pro/profile")} search={{ page: "about" }} icon={<User className="h-5 w-5" />} label={t("providerApply.about")} value={hasAbout ? undefined : t("proHome.notAdded")} /> : null}
          {can("hours") ? <SumRow to={proPath(approved ? "/pro/availability" : "/pro/setup/hours")} icon={<Clock className="h-5 w-5" />} label={t("proHome.hoursRow")} /> : null}
          {approved ? <SumRow to={proPath("/pro/availability")} icon={<Plane className="h-5 w-5" />} label={t("proHome.vacationRow")} /> : null}
          {can("services") ? <SumRow to={proPath("/pro/profile")} search={{ page: "services" }} icon={<BriefcaseBusiness className="h-5 w-5" />} label={t("proHome.servicesRow")} value={serviceNames.join(lang === "ar" ? "، " : ", ")} /> : null}
        </Card>
      ) : null}
      <Card className="apply-list p-2">
        <h2 className="px-3 pt-2 text-[13px] font-bold text-muted-foreground">{t("proHome.appData")}</h2>
        {!can("services") ? <ReadRow label={t("proHome.servicesRow")} value={serviceNames.join(lang === "ar" ? "، " : ", ") || t("proHome.notAdded")} /> : null}
        {years > 0 ? <ReadRow label={t("pro.profile.yearsExperience")} value={String(years)} /> : null}
        {cityLabel ? <ReadRow label={t("providerLocations.livesIn")} value={cityLabel} /> : null}
        <dl className="apply-list">{zones}</dl>
        {review ? <p className="px-3 pb-2 text-[13px] text-muted-foreground">{t("proHome.editAfterReview")}</p> : null}
        {model.readOnly ? <p className="px-3 pb-2 text-[13px] text-muted-foreground">{t("proHome.profileReadOnly")}</p> : null}
        {approved ? <p className="px-3 pb-2 text-[13px] text-muted-foreground">{t("proHome.changeViaSupport")}</p> : null}
        {approved || model.readOnly ? <SumRow to={proPath("/pro/support")} icon={<LifeBuoy className="h-5 w-5" />} label={t("proHome.contactSupport")} /> : null}
      </Card>
      <Card className="apply-list p-2">
        <SumRow to={proPath("/pro/documents")} icon={<FileText className="h-5 w-5" />} label={t("pro.profile.documentsRow")} />
        <SumRow to={proPath("/pro/notification-preferences")} icon={<Bell className="h-5 w-5" />} label={t("notifPrefs.title")} />
        <a href="/" className="apply-li focus-ring flex min-h-14 w-full items-center gap-3 font-bold">{t("pro.shell.backToSite")}</a>
        <button type="button" onClick={onLogout} className="apply-li focus-ring flex min-h-14 w-full items-center gap-3 font-bold text-destructive">
          <LogOut className="h-4 w-4" /> {t("pro.profile.signOut")}
        </button>
        <Link to={proPath("/pro/account/delete") as any} className="apply-li focus-ring flex min-h-14 w-full items-center text-destructive">{t("accountDeletion.menuLabel")}</Link>
      </Card>
    </>
  );
}

function AddServiceEntry({ label, children }: { label: string; t: Tfn; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="focus-ring mt-3 flex min-h-12 w-full items-center justify-center rounded-full border border-brand px-4 text-base font-extrabold text-brand-text">
        {label}
      </button>
      {open ? children : null}
    </>
  );
}

function ServiceRows({ t, proPath, approved, status, rows }: {
  status?: string;
  t: Tfn; lang: string; proPath: (p: string) => string; approved: boolean;
  rows: Array<{ id: string; name: string; price?: number | null; unit: string; status: string }>;
}) {
  return (
    <Card className="apply-list p-2">
      {status === "SUBMITTED" || status === "UNDER_REVIEW" ? <p className="px-3 pt-2 text-[13px] text-muted-foreground">{t("proHome.servicesNote")}</p> : null}
      {!approved && status !== "SUBMITTED" && status !== "UNDER_REVIEW" ? (
        <Link to={proPath("/pro/apply") as any} className="apply-li focus-ring flex min-h-14 items-center font-bold">{t("proHome.editInApplication")}</Link>
      ) : null}
      {rows.map((r) => {
        const line = r.price != null ? `${formatEGP(r.price)} ${r.unit}` : undefined;
        const status = t(providerServiceStatusI18nKey(r.status as ProviderServiceRowStatus));
        return approved ? (
          <Link key={r.id} to={proPath("/pro/profile") as any} search={{ page: "service", id: r.id } as any} className="apply-li focus-ring flex min-h-14 items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold">{r.name}</span>
              {line ? <span className="block text-[13px] text-muted-foreground">{line}</span> : null}
            </span>
            <span className="text-[13px] font-bold">{status}</span>
            <ChevronLeft className="h-5 w-5 text-muted-foreground rtl:block ltr:hidden" aria-hidden="true" />
            <ChevronRight className="h-5 w-5 text-muted-foreground rtl:hidden ltr:block" aria-hidden="true" />
          </Link>
        ) : (
          <div key={r.id} className="apply-li min-h-14">
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold">{r.name}</div>
              {line ? <div className="text-[13px] text-muted-foreground">{line}</div> : null}
            </div>
          </div>
        );
      })}
    </Card>
  );
}
