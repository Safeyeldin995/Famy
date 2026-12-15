import { useEffect, useState } from "react";
import { ProviderServiceLifecycleActions } from "@/ui/provider/ProviderServiceLifecycleActions";
import { TextInput, View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { isPriceInRange } from "@shared/provider/priceOptions";
import {
  providerPriceNeedsAdminReview,
  providerServicePriceEditingBlocked,
} from "@shared/provider/providerPriceChangeRequest";
import { normalizePreparationNotes } from "@shared/provider/preparationNotes";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { useMyProvider } from "@/lib/provider/queries";
import {
  useMyProviderServicesDetailed,
  useRequestProviderPriceChange,
  useSetProviderPreparationNotes,
  useSetProviderPrice,
} from "@/lib/provider/profileQueries";
import { useOnboardingSnapshot } from "@/lib/provider/onboardingQueries";
import { useElderCareCompanionPriceRange } from "@/lib/settingsQueries";
import { parsePrice, priceBoundsFor, toWesternDigits } from "@/lib/provider/proServiceView";
import { localized } from "@/lib/presentation";
import { Page, QueryState } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { bodyTextInputProps } from "@/ui/a11y";
import { useToast } from "@/ui/Toast";
import { ChevronRow } from "@/ui/provider/ProHome";
import { ProviderServicePreparationNotesField } from "@/ui/provider/ProviderServicePreparationNotesField";
import { v5Card } from "@/ui/provider/v5";
import { colors, fontSize, radius, space } from "@/ui/theme";

export default function ProServiceScreen() {
  const { t, i18n } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const toast = useToast();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const providerId = provider?.id as string | undefined;
  const approved = provider?.onboarding_status === "APPROVED";
  const mineQ = useMyProviderServicesDetailed(providerId);
  const care = useOnboardingSnapshot();
  const rangeQ = useElderCareCompanionPriceRange();
  const setPrice = useSetProviderPrice();
  const requestChange = useRequestProviderPriceChange();
  const saveNotes = useSetProviderPreparationNotes();
  const row = ((mineQ.data ?? []) as unknown as Record<string, any>[]).find((r) => r.service_id === id);
  const service = row?.service as Record<string, any> | undefined;
  const slug = service?.category?.slug as string | undefined;
  const tutoring = isTutoringCategorySlug(slug);
  const live = (row?.price_override as number | null) ?? null;
  const pendingPrice = (row?.pending_price_override as number | null) ?? null;
  const [text, setText] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  useEffect(() => setText(null), [id]);
  const careType = (care.data as { provider?: { care_type?: string | null } } | undefined)?.provider?.care_type;
  const bounds = priceBoundsFor({
    categorySlug: slug,
    pricingModel: service?.pricing_model,
    careType,
    careLoaded: care.isSuccess,
    companionRange: rangeQ.data,
    min: service?.minimum_price ?? null,
    max: service?.maximum_price ?? null,
  });
  if (provider && !approved) return <Redirect href="/pro-services" />;
  const shown = text ?? String(pendingPrice ?? live ?? "");
  const value = parsePrice(shown);
  const inRange = isPriceInRange(value, bounds.min, bounds.max);
  const blocked = providerServicePriceEditingBlocked(row?.status);
  const needsReview = providerPriceNeedsAdminReview(String(provider?.onboarding_status), row?.status);
  const rangeFailed = care.isError || rangeQ.isError;
  const canSave = !!providerId && !bounds.pending && !blocked && pendingPrice == null && inRange;
  const label = tutoring ? t("proHome.sessionPriceLabel") : t("proHome.priceLabel");
  const save = () => {
    if (!providerId || !id || value == null || !canSave) return;
    const done = (msg: string) => {
      toast.show(msg);
      setText(null);
    };
    const fail = () => toast.show(t("pro.common.saveFailed"), "error");
    if (needsReview)
      requestChange.mutate({ providerId, serviceId: id, price: value }, { onSuccess: () => done(t("pro.profile.priceChangeSubmitted")), onError: fail });
    else
      setPrice.mutate({ providerId, serviceId: id, price: value }, { onSuccess: () => done(t("pro.profile.priceSaved")), onError: fail });
  };
  return (
    <Page title={service ? localized(service, i18n.language) : t("proHome.servicesRow")} queries={[p, mineQ]} backgroundColor={colors.surface2} contentStyle={{ gap: space.lg }}>
      <QueryState query={mineQ}>
        {!row ? (
          <View style={v5Card}>
            <Text>{t("proHome.serviceNotFound")}</Text>
            <Button variant="secondary" label={t("common.back")} onPress={() => router.replace("/pro-services")} />
          </View>
        ) : (
          <>
            {tutoring ? (
              <View style={v5Card}>
                <Text>{t("proHome.subjectPricesNote")}</Text>
                <Button variant="secondary" testID="pro-service-subject-prices" label={t("proHome.subjectPricesLink")} onPress={() => router.push("/pro-setup/subjects" as never)} />
              </View>
            ) : !service?.provider_pricing_allowed ? (
              <View style={v5Card}>
                <Text>{t("proHome.famyPriceNote")}</Text>
              </View>
            ) : (
            <View style={v5Card}>
              <Text weight="heavy">{label}</Text>
              {bounds.pending && !rangeFailed ? <Text tone="muted" size="sm">{t("proHome.rangeLoading")}</Text> : null}
              {rangeFailed ? <Text tone="danger" size="sm">{t("proHome.loadError")}</Text> : null}
              {rangeFailed ? (
                <Button variant="secondary" label={t("common.retry")} onPress={() => { void care.refetch(); void rangeQ.refetch(); }} />
              ) : null}
              <TextInput
                {...bodyTextInputProps()}
                testID="pro-service-price"
                accessibilityLabel={label}
                value={toWesternDigits(shown)}
                onChangeText={(v) => setText(v)}
                keyboardType="number-pad"
                editable={!bounds.pending && !blocked && pendingPrice == null}
                style={{ minHeight: 52, borderRadius: radius.card, backgroundColor: colors.surface2, paddingHorizontal: space.lg, fontSize: fontSize.h2, textAlign: i18n.language.startsWith("ar") ? "right" : "left" }}
              />
              {bounds.min != null && bounds.max != null ? (
                <Text tone="muted" size="sm">{t("proHome.priceHint", { min: bounds.min, max: bounds.max })}</Text>
              ) : null}
              {!bounds.pending && shown !== "" && !inRange && bounds.min != null && bounds.max != null ? (
                <Text tone="danger" size="sm">{t("proHome.priceOutOfRange", { min: bounds.min, max: bounds.max })}</Text>
              ) : null}
              {blocked ? <Text tone="muted" size="sm">{t("pro.serviceLifecycle.priceResumeFirst")}</Text> : null}
              {pendingPrice != null ? (
                <Text tone="brand" size="sm">{t("pro.profile.priceChangePending", { requested: pendingPrice, current: live ?? "-" })}</Text>
              ) : null}
              <Button testID="pro-service-save" label={t("common.save")} disabled={!canSave} loading={setPrice.isPending || requestChange.isPending} onPress={save} />
            </View>
            )}
            {row.status === "rejected" ? (
              <View style={v5Card}>
                <Text tone="danger" weight="bold">{t("proHome.rejected.title")}</Text>
                <Button
                  testID="pro-service-resubmit"
                  label={t("proHome.rejected.btn")}
                  onPress={() => router.push({ pathname: "/pro-request-service", params: { serviceId: id } })}
                />
              </View>
            ) : null}
            {providerId && (row?.status === "approved" || row?.status === "paused") ? (
              <View style={v5Card}>
                <ProviderServiceLifecycleActions
                  providerId={providerId}
                  serviceId={id as string}
                  status={row.status}
                  onSuccess={(message) => toast.show(message)}
                  onError={() => toast.show(t("pro.common.saveFailed"), "error")}
                />
              </View>
            ) : null}
            {tutoring ? (
              <View style={v5Card}>
                <ChevronRow label={t("proHome.subjectsRow")} onPress={() => router.push("/pro-setup/subjects" as never)} />
              </View>
            ) : null}
            <View style={v5Card}>
              <ProviderServicePreparationNotesField
                categorySlug={slug}
                savedNotes={(row.preparation_notes as string | null) ?? null}
                draft={notes ?? String(row.preparation_notes ?? "")}
                onDraftChange={setNotes}
                savePending={saveNotes.isPending}
                onSave={() => {
                  if (!providerId || !id) return;
                  saveNotes.mutate(
                    { providerId, serviceId: id, notes: normalizePreparationNotes(notes ?? String(row.preparation_notes ?? "")) },
                    { onSuccess: () => { toast.show(t("pro.profile.preparationNotesSaved")); setNotes(null); }, onError: () => toast.show(t("pro.common.saveFailed"), "error") },
                  );
                }}
              />
            </View>
          </>
        )}
      </QueryState>
    </Page>
  );
}
