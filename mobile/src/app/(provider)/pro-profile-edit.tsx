import { useEffect, useRef, useState } from "react";
import { colors, space } from "@/ui/theme";
import { View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { LessonIllustration } from "@/ui/lessons/LessonIllustration";
import { isLessonServiceSlug } from "@shared/tutoring/lessonServices";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { saveProfileChanges, type ProfileFields } from "@shared/provider/saveProfileChanges";
import { isPriceInRange } from "@shared/provider/priceOptions";
import { uploadAvatar } from "@/lib/provider/documentUpload";
import {
  useAllServices,
  useMyProviderServicesDetailed,
  useSetProviderPrice,
  useSetProviderPreparationNotes,
  useRequestProviderPriceChange,
  useCancelProviderPriceChange,
  useToggleProviderService,
  useCancelProviderServiceRequest,
} from "@/lib/provider/profileQueries";
import {
  providerPriceChangeDirty,
  providerPriceNeedsAdminReview,
  providerServicePriceEditingBlocked,
} from "@shared/provider/providerPriceChangeRequest";
import { useMyProvider, useUpdateProvider } from "@/lib/provider/queries";
import { localized, money } from "@/lib/presentation";
import { supabase } from "@/lib/supabase";
import { formatProviderPriceUnit } from "@shared/pricing/providerPriceUnit";
import { ProviderPriceStepper } from "@/ui/provider/ProviderPriceStepper";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { proCard } from "@/ui/provider/cards";
import { Page, QueryState, Field } from "@/ui/Page";
import { useToast } from "@/ui/Toast";
import { Button } from "@/ui/Button";
import { ProfileGenderField } from "@/ui/auth/ProfileGenderField";
import { Text } from "@/ui/Text";
import { PendingServiceRequestSummary } from "@/ui/provider/PendingServiceRequestSummary";
import { ProviderServicePreparationNotesField } from "@/ui/provider/ProviderServicePreparationNotesField";
import { normalizePreparationNotes } from "@shared/provider/preparationNotes";
import { isLiveCategoryRow } from "@shared/catalog/closedBetaCategories";
import { careTypeFromSnapshot, careTypeOffersService } from "@shared/provider/elderCareTerms";
import { ProviderServiceLifecycleActions } from "@/ui/provider/ProviderServiceLifecycleActions";
import {
  providerServiceStatusI18nKey,
  type ProviderServiceRowStatus,
} from "@shared/provider/providerServiceGroups";

export default function ProProfileEditScreen() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const providerId = provider?.id as string | undefined;
  const profileId = provider?.profile_id as string | undefined;
  const servicesQ = useAllServices();
  const mineQ = useMyProviderServicesDetailed(providerId);
  const toggle = useToggleProviderService();
  const cancelRequest = useCancelProviderServiceRequest();
  const serviceActionBusy = cancelRequest.isPending || toggle.isPending;
  const isApprovedProvider = provider?.onboarding_status === "APPROVED";
  const setPrice = useSetProviderPrice();
  const savePreparationNotes = useSetProviderPreparationNotes();
  const requestPriceChange = useRequestProviderPriceChange();
  const cancelPriceChange = useCancelProviderPriceChange();
  const toast = useToast();
  const setPriceSuccess = (message: string) => toast.show(message);
  const setActionError = (failed: boolean) => {
    if (failed) toast.show(t("pro.common.saveFailed"), "error");
  };
  const [preparationDrafts, setPreparationDrafts] = useState<Record<string, string>>({});
  const updateProv = useUpdateProvider();
  const [bioAr, setBioAr] = useState("");
  const [bioEn, setBioEn] = useState("");
  const [priceDrafts, setPriceDrafts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [rejectedOpen, setRejectedOpen] = useState(false);

  // Seed the drafts once per provider; a refetch (new avatar) must not wipe typing.
  const seededProviderId = useRef<string | null>(null);
  useEffect(() => {
    if (!provider) return;
    const id = String(provider.id ?? "");
    if (seededProviderId.current === id) return;
    seededProviderId.current = id;
    setBioAr(String(provider.bio_ar ?? ""));
    setBioEn(String(provider.bio_en ?? ""));
  }, [provider]);

  const saveBio = async () => {
    if (!provider) return;
    setBusy(true);
    setActionError(false);
    try {
      const edits: ProfileFields = { bio_ar: bioAr, bio_en: bioEn };
      await saveProfileChanges(
        {
          bio_ar: provider.bio_ar as string | null,
          bio_en: provider.bio_en as string | null,
          years_experience: Number(provider.years_experience ?? 0),
          city: provider.city as string | null,
          languages: (provider.languages as string[]) ?? [],
          onboarding_status: String(provider.onboarding_status),
        },
        edits,
        {
          snapshot: async () => {
            const { data, error } = await supabase.rpc("provider_onboarding_snapshot");
            if (error) throw error;
            return data as {
              provider?: ProfileFields;
              details?: { previous_work?: string | null };
            };
          },
          section: async (section, payload) => {
            const { error } = await supabase.rpc("provider_save_onboarding_section", {
              p_section: section,
              p_payload: payload,
            });
            if (error) throw error;
          },
          update: async (patch) => {
            await updateProv.mutateAsync(patch);
          },
        },
      );
      toast.show(t("pro.common.saved"));
    } catch {
      setActionError(true);
    } finally {
      setBusy(false);
    }
  };

  const pickAvatar = async () => {
    if (!profileId) return;
    setBusy(true);
    setActionError(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const a = result.assets[0];
      await uploadAvatar(profileId, {
        uri: a.uri,
        mimeType: a.mimeType ?? "image/jpeg",
        fileName: a.fileName,
        fileSize: a.fileSize,
      });
      await p.refetch();
    } catch {
      setActionError(true);
    } finally {
      setBusy(false);
    }
  };

  const mine = (mineQ.data ?? []).filter((row: { status?: string }) => row.status !== "removed");
  const selectedIds = new Set(mine.map((row: { service_id: string }) => row.service_id));
  const catalog = servicesQ.data ?? [];
  const catalogById = new Map(catalog.map((s: { id: string }) => [String(s.id), s]));
  const rejectedRows = mine.filter((row: { status?: string }) => row.status === "rejected");
  const activeRows = mine.filter((row: { status?: string }) => row.status !== "rejected");
  const rankStatus = (status?: string) => {
    if (status === "approved") return 0;
    if (status === "pending") return 1;
    if (status === "paused") return 2;
    return 3;
  };
  const approvedServiceRows = [...activeRows].sort(
    (a: { status?: string }, b: { status?: string }) => rankStatus(a.status) - rankStatus(b.status),
  );
  // A switched-off category (school tutoring at launch) is never offered as a new service.
  const addableServices = isApprovedProvider
    ? catalog.filter(
        (s: { id: string; slug?: string | null }) =>
          !selectedIds.has(String(s.id)) &&
          isLiveCategoryRow(s) &&
          // The home nursing visit is never offered to a companion.
          careTypeOffersService(careTypeFromSnapshot(provider?.care_type as string | null), s.slug),
      )
    : [];

  return (
    <Page
      title={t("pro.profile.title")}
      header={<ProviderHeader title={t("pro.profile.title")} />}
      queries={[p, servicesQ, mineQ]}
      backgroundColor={colors.surface2}
      contentStyle={{ paddingTop: space.sm }}
    >
      <QueryState query={p}>
        <Button
          variant="secondary"
          label={t("pro.profile.changePhoto")}
          loading={busy}
          onPress={() => void pickAvatar()}
        />
        <ProfileGenderField
          saved={(provider?.profile as { avatar_style?: unknown } | null)?.avatar_style}
        />
        <Field label={t("pro.profile.bioAr")} value={bioAr} multiline onChangeText={setBioAr} />
        <Field label={t("pro.profile.bioEn")} value={bioEn} multiline onChangeText={setBioEn} />
        <Button
          label={t("pro.profile.saveChanges")}
          loading={busy}
          onPress={() => void saveBio()}
        />
        <Text weight="heavy">{t("mobile.servicesPrices")}</Text>
      </QueryState>
      <QueryState query={servicesQ}>
        {(isApprovedProvider
          ? approvedServiceRows
              .map((row: { service_id: string }) => catalogById.get(row.service_id))
              .filter(Boolean)
          : // Still applying: a switched-off section is never offered (issue 687); a row the
            // provider already has stays listed so it can be removed.
            catalog.filter(
              (s: { id: string }) => isLiveCategoryRow(s) || selectedIds.has(String(s.id)),
            )
        ).map((service: Record<string, unknown>) => {
          const id = String(service.id);
          const on = selectedIds.has(id);
          const row = mine.find((m: { service_id: string }) => m.service_id === id) as
            Record<string, unknown> | undefined;
          const rowStatus = row?.status as ProviderServiceRowStatus | undefined;
          const tutoring = isTutoringCategorySlug((service.category as { slug?: string })?.slug);
          const min = service.minimum_price as number | null;
          const max = service.maximum_price as number | null;
          const livePrice = (row?.price_override as number | null) ?? null;
          const pendingPrice = (row?.pending_price_override as number | null) ?? null;
          const priceChangeReason = (row?.price_change_reason as string | null) ?? null;
          const priceLocked = providerServicePriceEditingBlocked(rowStatus);
          const needsReview = providerPriceNeedsAdminReview(
            provider?.onboarding_status as string,
            row?.status as string | undefined,
          );
          const current = priceDrafts[id] ?? pendingPrice ?? livePrice ?? min ?? 0;
          return (
            <View key={id} style={proCard.card}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                {isLessonServiceSlug(service.slug as string) ? (
                  <LessonIllustration serviceSlug={service.slug as string} width={44} height={44} />
                ) : null}
                <Text weight="bold" style={{ flex: 1 }}>
                  {localized(service, i18n.language)}
                </Text>
              </View>
              {rowStatus ? (
                <Text tone="muted" size="sm">
                  {t(providerServiceStatusI18nKey(rowStatus))}
                </Text>
              ) : isApprovedProvider ? (
                <Text tone="muted" size="sm">
                  {t("pro.serviceRequest.notAdded")}
                </Text>
              ) : null}
              {isApprovedProvider && !on ? (
                <Button
                  variant="secondary"
                  label={t("pro.serviceRequest.requestCta")}
                  onPress={() =>
                    router.push({
                      pathname: "/pro-request-service",
                      params: { serviceId: id },
                    })
                  }
                />
              ) : isApprovedProvider && rowStatus === "pending" ? (
                <>
                  <Text tone="muted" size="sm">
                    {t("pro.serviceRequest.statusPending")}
                  </Text>
                  {providerId ? (
                    <PendingServiceRequestSummary
                      providerId={providerId}
                      serviceId={id}
                      categorySlug={(service.category as { slug?: string })?.slug}
                      priceOverride={(row?.price_override as number | null) ?? null}
                      maxChildren={(provider?.max_children_per_booking as number | null) ?? null}
                    />
                  ) : null}
                  <Button
                    variant="secondary"
                    label={t("pro.serviceRequest.cancelRequest")}
                    loading={cancelRequest.isPending}
                    disabled={serviceActionBusy}
                    onPress={() =>
                      cancelRequest.mutate(id, {
                        onError: () => setActionError(true),
                      })
                    }
                  />
                </>
              ) : (
                <Button
                  variant={on ? "primary" : "secondary"}
                  label={t(on ? "mobilePro.serviceOn" : "mobilePro.serviceOff")}
                  loading={toggle.isPending}
                  disabled={
                    serviceActionBusy || (rowStatus === "approved" && on) || isApprovedProvider
                  }
                  onPress={() => {
                    if (!providerId || isApprovedProvider || serviceActionBusy) return;
                    toggle.mutate(
                      { providerId, serviceId: id, on: !on },
                      { onError: () => setActionError(true) },
                    );
                  }}
                />
              )}
              {isApprovedProvider &&
              providerId &&
              (rowStatus === "approved" || rowStatus === "paused") ? (
                <ProviderServiceLifecycleActions
                  providerId={providerId}
                  serviceId={id}
                  status={rowStatus}
                  onSuccess={(message) => setPriceSuccess(message)}
                  onError={() => setActionError(true)}
                />
              ) : null}
              {on && !tutoring && service.provider_pricing_allowed ? (
                <>
                  {priceLocked ? (
                    <Text tone="muted" size="sm">
                      {t("pro.serviceLifecycle.priceResumeFirst")}
                    </Text>
                  ) : null}
                  {priceChangeReason && !pendingPrice ? (
                    <Text tone="danger" size="sm">
                      {t("pro.profile.priceChangeRejected", { reason: priceChangeReason })}
                    </Text>
                  ) : null}
                  {pendingPrice != null ? (
                    <Text tone="brand" size="sm">
                      {t("pro.profile.priceChangePending", {
                        requested: pendingPrice,
                        current: livePrice ?? "—",
                      })}
                    </Text>
                  ) : null}
                  <ProviderPriceStepper
                    min={min}
                    max={max}
                    value={current}
                    disabled={pendingPrice != null || priceLocked}
                    onChange={(price) => setPriceDrafts((d) => ({ ...d, [id]: price }))}
                    unitLabel={formatProviderPriceUnit(t, service)}
                  />
                  {!priceLocked && needsReview ? (
                    pendingPrice != null ? (
                      <Button
                        variant="secondary"
                        label={t("pro.profile.cancelPriceChange")}
                        loading={cancelPriceChange.isPending}
                        onPress={() => {
                          if (!providerId) return;
                          cancelPriceChange.mutate(
                            { providerId, serviceId: id },
                            {
                              onSuccess: () =>
                                setPriceSuccess(t("pro.profile.priceChangeCancelled")),
                              onError: () => setActionError(true),
                            },
                          );
                        }}
                      />
                    ) : providerPriceChangeDirty(priceDrafts[id], livePrice, pendingPrice) ? (
                      <Button
                        variant="secondary"
                        label={t("pro.profile.requestPriceChange")}
                        loading={requestPriceChange.isPending}
                        onPress={() => {
                          if (!providerId) return;
                          if (!isPriceInRange(current, min, max)) {
                            setActionError(true);
                            return;
                          }
                          requestPriceChange.mutate(
                            { providerId, serviceId: id, price: current },
                            {
                              onSuccess: () => {
                                setPriceSuccess(t("pro.profile.priceChangeSubmitted"));
                                setPriceDrafts((d) => {
                                  const next = { ...d };
                                  delete next[id];
                                  return next;
                                });
                              },
                              onError: () => setActionError(true),
                            },
                          );
                        }}
                      />
                    ) : null
                  ) : !priceLocked ? (
                    <Button
                      variant="secondary"
                      label={t("common.save")}
                      loading={setPrice.isPending}
                      onPress={() => {
                        if (!providerId) return;
                        if (!isPriceInRange(current, min, max)) {
                          setActionError(true);
                          return;
                        }
                        setPrice.mutate(
                          { providerId, serviceId: id, price: current },
                          {
                            onSuccess: () => setPriceSuccess(t("pro.profile.priceSaved")),
                            onError: () => setActionError(true),
                          },
                        );
                      }}
                    />
                  ) : null}
                  {!priceLocked && !isPriceInRange(current, min, max) ? (
                    <Text tone="danger" size="sm">
                      {t("pricePicker.outOfRange")}
                    </Text>
                  ) : null}
                </>
              ) : null}
              {on ? (
                <ProviderServicePreparationNotesField
                  categorySlug={(service.category as { slug?: string })?.slug}
                  savedNotes={(row?.preparation_notes as string | null) ?? null}
                  draft={preparationDrafts[id] ?? String(row?.preparation_notes ?? "")}
                  onDraftChange={(value) =>
                    setPreparationDrafts((drafts) => ({ ...drafts, [id]: value }))
                  }
                  onSave={() => {
                    if (!providerId) return;
                    const notes = normalizePreparationNotes(
                      preparationDrafts[id] ?? String(row?.preparation_notes ?? ""),
                    );
                    savePreparationNotes.mutate(
                      { providerId, serviceId: id, notes },
                      {
                        onSuccess: () => {
                          setPriceSuccess(t("pro.profile.preparationNotesSaved"));
                          setPreparationDrafts((drafts) => {
                            const next = { ...drafts };
                            delete next[id];
                            return next;
                          });
                        },
                        onError: () => setActionError(true),
                      },
                    );
                  }}
                  savePending={savePreparationNotes.isPending}
                />
              ) : null}
            </View>
          );
        })}
        {isApprovedProvider && addableServices.length > 0 ? (
          <View style={{ marginTop: space.md, gap: space.sm }}>
            <Text weight="heavy">{t("pro.profile.addNewService")}</Text>
            <Text tone="muted" size="sm">
              {t("pro.profile.addNewServiceHint")}
            </Text>
            {addableServices.map((service: Record<string, unknown>) => {
              const id = String(service.id);
              return (
                <View key={`add-${id}`} style={proCard.card}>
                  <Text weight="bold">{localized(service, i18n.language)}</Text>
                  <Text tone="muted" size="sm">
                    {t("pro.serviceRequest.notAdded")}
                  </Text>
                  <Button
                    variant="secondary"
                    label={t("pro.serviceRequest.requestCta")}
                    onPress={() =>
                      router.push({
                        pathname: "/pro-request-service",
                        params: { serviceId: id },
                      })
                    }
                  />
                </View>
              );
            })}
          </View>
        ) : null}
        {isApprovedProvider && rejectedRows.length > 0 ? (
          <View style={proCard.card}>
            <Button
              variant="secondary"
              label={t("pro.serviceLifecycle.rejectedSection")}
              onPress={() => setRejectedOpen((v) => !v)}
            />
            {rejectedOpen
              ? rejectedRows.map(
                  (row: { service_id: string; rejection_reason?: string | null }) => {
                    const service = catalogById.get(row.service_id) as
                      Record<string, unknown> | undefined;
                    if (!service) return null;
                    return (
                      <View key={row.service_id} style={{ marginTop: space.md, gap: space.sm }}>
                        <Text weight="bold">{localized(service, i18n.language)}</Text>
                        <Text tone="muted" size="sm">
                          {t("pro.serviceLifecycle.statusRejected")}
                        </Text>
                        {row.rejection_reason ? (
                          <Text tone="danger" size="sm">
                            {String(row.rejection_reason)}
                          </Text>
                        ) : null}
                        <Button
                          variant="secondary"
                          label={t("pro.serviceRequest.editAndResubmit")}
                          onPress={() =>
                            router.push({
                              pathname: "/pro-request-service",
                              params: { serviceId: row.service_id },
                            })
                          }
                        />
                      </View>
                    );
                  },
                )
              : null}
          </View>
        ) : null}
      </QueryState>
      <Button
        variant="secondary"
        label={t("providerSetup.titles.hours")}
        onPress={() => router.push({ pathname: "/pro-setup/[item]", params: { item: "hours" } })}
      />
    </Page>
  );
}
